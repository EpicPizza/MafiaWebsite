import { env } from "$env/dynamic/private";
import { firebaseAdmin } from "$lib/Firebase/firebase.server";
import type { Game } from "./game.server";
import type { Instance } from "./instance.server";

export type GameServer = 'secondary' | 'tertiary';
export type CheckInviteTarget = 'all' | GameServer;

export interface PlayerServerStatus {
    id: string;
    inDead: boolean;
    inMafia: boolean;
}

export interface SentInviteEntry {
    id: string;
    name: string;
    servers: GameServer[];
    labels: string[];
}

export interface FailedInviteEntry {
    id: string;
    name: string;
    links: { server: GameServer; label: string; link: string }[];
}

export interface SendCheckInvitesResult {
    target: CheckInviteTarget;
    sentTo: SentInviteEntry[];
    failedDMs: FailedInviteEntry[];
    statuses: PlayerServerStatus[];
}

export function serverLabel(server: GameServer): string {
    return server === 'secondary' ? 'Dead Chat' : 'Mafia Server';
}

async function discordFetch(path: string, init?: RequestInit): Promise<Response> {
    const url = 'https://discord.com/api/v10' + path;
    const headers: HeadersInit = {
        Authorization: 'Bot ' + env.TOKEN,
        ...(init?.headers ?? {}),
    };

    for (let attempt = 0; attempt <= 3; attempt++) {
        const res = await fetch(url, { ...init, headers });
        if (res.status !== 429 || attempt === 3) {
            return res;
        }

        const body = await res.json().catch(() => undefined) as { retry_after?: number } | undefined;
        const retryAfter = typeof body?.retry_after === 'number' ? body.retry_after : 1;
        await new Promise(resolve => setTimeout(resolve, Math.ceil(retryAfter * 1000) + 50));
    }

    return fetch(url, { ...init, headers });
}

async function fetchGuildMemberIds(guildId: string): Promise<Set<string> | null> {
    const ids = new Set<string>();
    let after: string | undefined = undefined;

    for (let page = 0; page < 25; page++) {
        const query = after
            ? `/guilds/${guildId}/members?limit=1000&after=${after}`
            : `/guilds/${guildId}/members?limit=1000`;
        const res = await discordFetch(query);

        if (!res.ok) {
            return page === 0 ? null : ids;
        }

        const members = await res.json().catch(() => null) as { user?: { id?: string } }[] | null;
        if (!Array.isArray(members)) {
            return page === 0 ? null : ids;
        }

        for (const member of members) {
            if (member.user?.id) {
                ids.add(member.user.id);
            }
        }

        if (members.length < 1000) {
            break;
        }

        const lastId = members[members.length - 1]?.user?.id;
        if (!lastId) break;
        after = lastId;
    }

    return ids;
}

async function isMemberInGuild(guildId: string, userId: string): Promise<boolean> {
    const res = await discordFetch(`/guilds/${guildId}/members/${userId}`);
    return res.ok;
}

export async function getServerStatuses(instance: Instance, playerIds: string[]): Promise<PlayerServerStatus[]> {
    if (playerIds.length === 0) return [];

    const deadGuildId = instance.setup.secondary.guild.id;
    const mafiaGuildId = instance.setup.tertiary.guild.id;

    const [deadIds, mafiaIds] = await Promise.all([
        fetchGuildMemberIds(deadGuildId),
        fetchGuildMemberIds(mafiaGuildId),
    ]);

    return Promise.all(playerIds.map(async id => {
        const [inDead, inMafia] = await Promise.all([
            deadIds !== null ? deadIds.has(id) : isMemberInGuild(deadGuildId, id),
            mafiaIds !== null ? mafiaIds.has(id) : isMemberInGuild(mafiaGuildId, id),
        ]);

        return { id, inDead, inMafia };
    }));
}

async function ensureServerEntry(
    options: { id: string; server: GameServer; gameId: string },
    instance: Instance,
): Promise<boolean> {
    const queued = firebaseAdmin.getFirestore()
        .collection('instances').doc(instance.id)
        .collection('roles');

    const existing = await queued
        .where('id', '==', options.id)
        .where('server', '==', options.server)
        .where('game', '==', options.gameId)
        .get();

    if (!existing.empty) return false;

    await queued.add({
        id: options.id,
        server: options.server,
        roles: {},
        game: options.gameId,
    });

    return true;
}

async function createServerInvite(server: GameServer, game: Game): Promise<string> {
    const channelId = server === 'secondary' ? game.channels.spec : game.channels.mafia;
    if (!channelId) {
        throw new Error(`Missing ${serverLabel(server)} channel for game.`);
    }

    const res = await discordFetch(`/channels/${channelId}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unique: true }),
    });

    if (!res.ok) {
        throw new Error(`Failed to create ${serverLabel(server)} invite (HTTP ${res.status}).`);
    }

    const data = await res.json() as { code?: string };
    if (!data.code) {
        throw new Error(`Failed to create ${serverLabel(server)} invite.`);
    }

    return 'https://discord.com/invite/' + data.code;
}

async function sendDirectMessage(userId: string, content: string): Promise<boolean> {
    try {
        const channelRes = await discordFetch('/users/@me/channels', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipient_id: userId }),
        });

        if (!channelRes.ok) return false;

        const channelData = await channelRes.json() as { id?: string };
        if (!channelData.id) return false;

        const messageRes = await discordFetch(`/channels/${channelData.id}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
        });

        return messageRes.ok;
    } catch {
        return false;
    }
}

export async function sendCheckInvites(
    instance: Instance,
    game: Game,
    target: CheckInviteTarget,
    userNames: Map<string, string>,
): Promise<SendCheckInvitesResult> {
    const servers: GameServer[] = target === 'all' ? ['secondary', 'tertiary'] : [target];
    const statuses = await getServerStatuses(instance, game.signups);
    const statusMap = new Map(statuses.map(status => [status.id, status]));

    const sentTo: SentInviteEntry[] = [];
    const failedDMs: FailedInviteEntry[] = [];

    for (const id of game.signups) {
        const status = statusMap.get(id);
        const links: { server: GameServer; label: string; link: string }[] = [];

        for (const server of servers) {
            const isMissing = server === 'secondary' ? !status?.inDead : !status?.inMafia;
            if (!isMissing) continue;

            await ensureServerEntry({ id, server, gameId: game.id }, instance);
            const link = await createServerInvite(server, game);
            links.push({ server, label: serverLabel(server), link });
        }

        if (links.length === 0) continue;

        let content: string;
        if (links.length === 2) {
            const deadLink = links.find(entry => entry.server === 'secondary')!.link;
            const mafiaLink = links.find(entry => entry.server === 'tertiary')!.link;
            content = `Join the Dead Chat and Mafia servers to play in **${game.name}**!\nDead Chat: ${deadLink}\nMafia Server: ${mafiaLink}`;
        } else if (links[0].server === 'secondary') {
            content = `Join the Dead Chat server to play in **${game.name}**! Here's a server invite:\n${links[0].link}`;
        } else {
            content = `Join the Mafia server to play in **${game.name}**! Here's a server invite:\n${links[0].link}`;
        }

        const sent = await sendDirectMessage(id, content);
        const name = userNames.get(id) ?? id;

        if (sent) {
            sentTo.push({
                id,
                name,
                servers: links.map(entry => entry.server),
                labels: links.map(entry => entry.label),
            });
        } else {
            failedDMs.push({ id, name, links });
        }
    }

    return { target, sentTo, failedDMs, statuses };
}
