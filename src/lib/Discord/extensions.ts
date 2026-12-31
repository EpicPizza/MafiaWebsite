export type ExtensionPriorityHook = 'onVote' | 'onVotes';

export interface ExtensionInfo {
    name: string;
    emoji: string;
    description: string;
    priority: ExtensionPriorityHook[];
}

export const AVAILABLE_EXTENSIONS: ExtensionInfo[] = [
    { name: 'Chats', emoji: '💬', description: 'Creates chats in dms between players.', priority: [] },
    { name: 'Daykill', emoji: '🔫', description: 'Adds day kill functionality to Mafia Bot.', priority: [] },
    { name: 'Mafia Stats', emoji: '📊', description: 'Tracks mafia stats throughout the game.', priority: [] },
    { name: 'Mayors', emoji: '🗳️', description: 'Includes mayors and similar roles in games.', priority: ['onVote', 'onVotes'] },
    { name: 'Spectator Stats', emoji: '📊', description: 'Tracks spectator stats throughout the game.', priority: [] },
    { name: 'Threads', emoji: '💬', description: 'Creates threads in dms between players.', priority: [] },
    { name: 'Upick', emoji: '🖋️', description: 'Used to open dm channels early in upick games.', priority: [] },
    { name: 'Wills', emoji: '🪦', description: "Set a will for when you're hammered.", priority: [] },
];

export function findExtension(name: string): ExtensionInfo | undefined {
    const lower = name.toLowerCase();
    return AVAILABLE_EXTENSIONS.find(ext => ext.name.toLowerCase() === lower);
}
