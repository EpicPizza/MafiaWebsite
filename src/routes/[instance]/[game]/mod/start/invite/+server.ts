import { sendCheckInvites } from '$lib/Discord/check.server.js';
import { getGameByID } from '$lib/Discord/game.server.js';
import { getGameState } from '$lib/Discord/instance.server.js';
import { isMod } from '$lib/Discord/mod.server.js';
import { getUsers } from '$lib/Discord/users.server.js';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';

const InviteRequest = z.object({
    target: z.enum(['all', 'secondary', 'tertiary']),
});

// Guard against duplicate concurrent sends per game.
const activeInvites = new Set<string>();

export async function POST({ params, locals, request }) {
    const instance = await locals.getInstance();
    if (instance == undefined) error(404);

    if (!locals.profile) error(401, "Not logged in.");
    if (await isMod(instance, locals.profile.uid) == false) error(403, "You're not mod!");

    const game = await getGameByID(instance, params.game).catch(() => undefined);
    if (game == undefined) error(404);

    const state = await getGameState(instance, game.id);
    if (state.started) error(400, "Game started!");

    const body = await request.json().catch(() => undefined);
    const parsed = InviteRequest.safeParse(body);
    if (!parsed.success) error(400, "Invalid invite target.");

    const lockKey = `${instance.id}:${game.id}`;
    if (activeInvites.has(lockKey)) error(409, "Invites are already being sent.");
    activeInvites.add(lockKey);

    try {
        const users = await getUsers(instance, game.signups, true, true);
        const userNames = new Map(users.map(user => [user.id, user.nickname]));
        const result = await sendCheckInvites(instance, game, parsed.data.target, userNames);

        return json(result);
    } finally {
        activeInvites.delete(lockKey);
    }
}
