import { findExtension } from '$lib/Discord/extensions.js';
import { getGameByID } from '$lib/Discord/game.server.js';
import { getGameState } from '$lib/Discord/instance.server.js';
import { isMod } from '$lib/Discord/mod.server.js';
import { firebaseAdmin } from '$lib/Firebase/firebase.server.js';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';

const ExtensionRequest = z.object({
    action: z.enum(['enable', 'disable']),
    extension: z.string().min(1).max(100),
});

type TransactionResult =
    | { ok: true; extensions: string[] }
    | { ok: false; status: number; message: string };

export async function POST({ params, locals, request }) {
    const instance = await locals.getInstance();
    if (instance == undefined) error(404);

    if (!locals.profile) error(401, "Not logged in.");
    if (await isMod(instance, locals.profile.uid) == false) error(403, "You're not mod!");

    const game = await getGameByID(instance, params.game).catch(() => undefined);
    if (game == undefined) error(404);

    const state = await getGameState(instance, game.id);
    if (state.started) error(400, "Cannot enable or disable extensions if the game has already started.");

    const body = await request.json().catch(() => undefined);
    const parsed = ExtensionRequest.safeParse(body);
    if (!parsed.success) error(400, "Invalid extension request.");

    const { action, extension } = parsed.data;
    const db = firebaseAdmin.getFirestore();
    const ref = db.collection('instances').doc(instance.id).collection('games').doc(game.id);

    const result = await db.runTransaction<TransactionResult>(async t => {
        const doc = await t.get(ref);
        if (!doc.exists) {
            return { ok: false, status: 404, message: "Game not found in database." };
        }

        const rawExtensions = doc.data()?.extensions;
        const current: string[] = Array.isArray(rawExtensions) ? rawExtensions : [];

        if (action === 'enable') {
            const enabling = findExtension(extension);
            if (!enabling) {
                return { ok: false, status: 400, message: "Extension not found." };
            }

            if (current.some(name => name.toLowerCase() === enabling.name.toLowerCase())) {
                return { ok: true, extensions: current };
            }

            for (const hook of enabling.priority) {
                const conflict = current
                    .map(name => findExtension(name))
                    .find(info => info?.priority.includes(hook));

                if (conflict) {
                    return {
                        ok: false,
                        status: 400,
                        message: `Cannot be enabled with ${conflict.name} Extension since they both modify ${hook === 'onVote' ? 'vote' : 'votes'} command.`,
                    };
                }
            }

            const next = [...current, enabling.name];
            t.update(ref, { extensions: next });
            return { ok: true, extensions: next };
        }

        const targetLower = extension.toLowerCase();
        const next = current.filter(name => name.toLowerCase() !== targetLower);
        if (next.length !== current.length) {
            t.update(ref, { extensions: next });
        }
        return { ok: true, extensions: next };
    });

    if (!result.ok) {
        error(result.status, result.message);
    }

    return json({ extensions: result.extensions });
}
