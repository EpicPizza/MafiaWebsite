<script lang=ts>
    import Line from '$lib/Builders/Line.svelte';
    import { getContext } from 'svelte';
    import User from '../../../../User.svelte';
    import type { Client } from '$lib/Firebase/firebase.svelte.js';
    import type { CheckInviteTarget, SendCheckInvitesResult } from '$lib/Discord/check.server.js';
    import { AVAILABLE_EXTENSIONS, findExtension } from '$lib/Discord/extensions.js';
    import Icon from '@iconify/svelte';
    import { goto, invalidateAll } from '$app/navigation';
    import { page } from '$app/state';

    const { data } = $props();

    const client = getContext("client") as Client;

    let loaded = $derived(data.loaded);
    let statuses = $derived(data.serverStatuses);
    let extensions = $derived(data.extensions);

    let clicked = $state(false);
    let sendingTarget = $state<CheckInviteTarget | null>(null);
    let sentTargets = $state<{ all: boolean; secondary: boolean; tertiary: boolean }>({ all: false, secondary: false, tertiary: false });
    let inviteResult = $state<SendCheckInvitesResult | null>(null);
    let inviteError = $state<string | null>(null);
    let copiedKey = $state<string | null>(null);
    let showAddExtensions = $state(false);
    let pendingExtension = $state<string | null>(null);
    let extensionError = $state<string | null>(null);

    let totalPlayers = $derived(data.game.signups.length);
    let disabledExtensions = $derived(
        AVAILABLE_EXTENSIONS.filter(ext => !extensions.some(enabled => enabled.toLowerCase() === ext.name.toLowerCase()))
    );
    let unconfirmedCount = $derived(data.game.signups.filter(signup => !data.game.confirmations.includes(signup)).length);
    let statusMap = $derived(new Map(statuses.map(status => [status.id, status])));
    let missingDeadCount = $derived(data.game.signups.filter(id => !(statusMap.get(id)?.inDead ?? false)).length);
    let missingMafiaCount = $derived(data.game.signups.filter(id => !(statusMap.get(id)?.inMafia ?? false)).length);
    let allInServers = $derived(missingDeadCount === 0 && missingMafiaCount === 0);
    let serverMissingParts = $derived.by(() => {
        const parts: string[] = [];
        if (missingDeadCount > 0) parts.push(`${missingDeadCount} of ${totalPlayers} missing Dead Chat`);
        if (missingMafiaCount > 0) parts.push(`${missingMafiaCount} of ${totalPlayers} missing Mafia Server`);
        return parts;
    });
    let showInviteButtons = $derived(
        missingDeadCount > 0 || missingMafiaCount > 0 || sentTargets.all || sentTargets.secondary || sentTargets.tertiary
    );

    function refresh() {
        loaded = false;
        sentTargets = { all: false, secondary: false, tertiary: false };
        inviteResult = null;
        inviteError = null;
        extensionError = null;
        invalidateAll();
    }

    async function toggleExtension(action: 'enable' | 'disable', name: string) {
        if (pendingExtension !== null) return;

        pendingExtension = name;
        extensionError = null;

        try {
            const response = await fetch(page.url.pathname.replace(/\/$/, '') + '/extensions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, extension: name }),
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => undefined) as { message?: string } | undefined;
                extensionError = payload?.message ?? `Failed to update extensions (HTTP ${response.status}).`;
                return;
            }

            const result = await response.json() as { extensions: string[] };
            extensions = result.extensions;
        } catch (err) {
            extensionError = err instanceof Error ? err.message : 'Failed to update extensions.';
        } finally {
            pendingExtension = null;
        }
    }

    async function sendInvites(target: CheckInviteTarget) {
        if (sendingTarget !== null) return;

        sendingTarget = target;
        inviteError = null;

        try {
            const response = await fetch(page.url.pathname.replace(/\/$/, '') + '/invite', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target }),
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => undefined) as { message?: string } | undefined;
                inviteError = payload?.message ?? `Failed to send invites (HTTP ${response.status}).`;
                return;
            }

            const result = await response.json() as SendCheckInvitesResult;
            statuses = result.statuses;
            inviteResult = result;

            if (target === 'all') {
                sentTargets = { all: true, secondary: true, tertiary: true };
            } else if (target === 'secondary') {
                sentTargets = { ...sentTargets, secondary: true, all: true };
            } else {
                sentTargets = { ...sentTargets, tertiary: true, all: true };
            }
        } catch (err) {
            inviteError = err instanceof Error ? err.message : 'Failed to send invites.';
        } finally {
            sendingTarget = null;
        }
    }

    function formatInviteSummary(result: SendCheckInvitesResult): string {
        const targetName = result.target === 'all'
            ? 'server'
            : result.target === 'secondary'
                ? 'Dead Chat'
                : 'Mafia server';

        if (result.sentTo.length === 0 && result.failedDMs.length === 0) {
            return result.target === 'all'
                ? 'Everyone is already in Dead Chat and the Mafia server.'
                : `Everyone is already in ${result.target === 'secondary' ? 'Dead Chat' : 'the Mafia server'}.`;
        }

        const list = result.sentTo.length > 0
            ? `: ${result.sentTo.map(entry => result.target === 'all' ? `${entry.name} (${entry.labels.join(', ')})` : entry.name).join(', ')}`
            : '';

        return `Sent ${targetName} invites to ${result.sentTo.length} player${result.sentTo.length === 1 ? '' : 's'}${list}.`;
    }

    async function copyLink(key: string, link: string) {
        try {
            await navigator.clipboard.writeText(link);
            copiedKey = key;
            setTimeout(() => {
                if (copiedKey === key) copiedKey = null;
            }, 3000);
        } catch {
            // Clipboard API unavailable; leave link visible for manual copy.
        }
    }
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && showAddExtensions) showAddExtensions = false; }} />

{#if client.user}
    <div class="h-[calc(100dvh-4rem)] md:h-[calc(100dvh-2rem)] flex flex-col justify-around items-center">
        <div class="max-h-[calc(100dvh-10rem)] md:max-h-full max-w-[calc(100vw-2rem)] overflow-auto w-[40rem] bg-white dark:bg-zinc-800 border border-border-light dark:border-border-dark p-6 sm:p-8 rounded-2xl relative">
            <h1 class="text-xl font-bold">Start {data.game.name} Mafia</h1>
            <button onclick={refresh} aria-label="Refresh" class="absolute right-6 sm:right-8 top-5 sm:top-7 w-8 h-8 bg-black/10 dark:bg-white/10 transition-all {loaded ? "opacity-100" : "opacity-50"} rounded-md flex items-center justify-around">
                <Icon width=1.3rem icon=material-symbols:refresh></Icon>
            </button>

            <Line class="mb-4 mt-2"></Line>
        
            {#if unconfirmedCount > 0}
                <div class="border-2 rounded-t-lg rounded-b-sm mb-0.5 border-red-500 bg-red-500/20 p-4 flex items-center gap-2">
                    <Icon width=1.3rem icon=material-symbols:cancel></Icon>
                    <p>Confirmations Incomplete</p>
                </div>
            {:else}
                <div class="border-2 rounded-t-lg rounded-b-sm mb-0.5 border-green-500 bg-green-500/20 p-4 flex items-center gap-2">
                    <Icon width=1.3rem icon=material-symbols:verified></Icon>
                    <p>Confirmations Complete</p>
                </div>
            {/if}

            {#if totalPlayers === 0}
                <div class="border-2 rounded-t-sm rounded-b-lg border-green-500 bg-green-500/20 p-4 flex items-center gap-2">
                    <Icon width=1.3rem icon=material-symbols:verified></Icon>
                    <p>No players signed up.</p>
                </div>
            {:else if allInServers}
                <div class="border-2 rounded-t-sm rounded-b-lg border-green-500 bg-green-500/20 p-4 flex items-center gap-2">
                    <Icon width=1.3rem icon=material-symbols:verified></Icon>
                    <p>All {totalPlayers} player{totalPlayers === 1 ? '' : 's'} in Dead Chat and Mafia Server</p>
                </div>
            {:else}
                <div class="border-2 rounded-t-sm rounded-b-lg border-yellow-500 bg-yellow-500/20 p-4 flex items-center gap-2">
                    <Icon class="shrink-0" width=1.3rem icon=material-symbols:warning-rounded></Icon>
                    <div>
                        <p>Server Check Incomplete</p>
                        <p class="text-xs opacity-80">{serverMissingParts.join(' • ')}</p>
                    </div>
                </div>
            {/if}

            <div class="flex items-center opacity-75 mt-5 mb-2 px-3 text-xs sm:text-base">
                <div class="w-2/5 flex items-center">Player</div>
                <div class="w-1/5 flex items-center justify-center">
                    <span class="inline sm:hidden">Conf</span>
                    <span class="hidden sm:inline">Confirmed</span>
                </div>
                <div class="w-1/5 flex items-center justify-center">
                    <span class="inline sm:hidden">Dead</span>
                    <span class="hidden sm:inline">Dead Chat</span>
                </div>
                <div class="w-1/5 flex items-center justify-center">Mafia</div>
            </div>

            {#each data.game.signups as signup, i}
                {@const user = data.users.find(user => user.id == signup)}
                {@const status = statusMap.get(signup)}
                {@const confirmed = data.game.confirmations.includes(signup)}
                {@const inDead = status?.inDead ?? false}
                {@const inMafia = status?.inMafia ?? false}

                <div class="flex items-center text-sm sm:text-base bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 {i == 0 ? 'rounded-t-lg' : 'rounded-t-sm'} {i == data.game.signups.length - 1 ? 'rounded-b-lg' : 'rounded-b-sm'}">
                    <div class="w-2/5 min-w-0 pr-2 font-bold">
                        {#if user}
                            <div style="color: {user.color};" class="flex items-center gap-1.5 min-w-0">
                                <img src="{user.pfp}" alt="{user.nickname}'s profile" class="w-5 h-5 rounded-full shrink-0">

                                <p class="text-black dark:text-inherit truncate" class:role-gradient={user.gradient} style:--role-gradient={user.gradient}>{user.nickname}</p>
                            </div>
                        {:else}
                            <span class="block truncate">{signup}</span>
                        {/if}
                    </div>

                    <div class="w-1/5 flex justify-center" title={confirmed ? 'Confirmed' : 'Not confirmed'}>
                        <div class="relative z-0">
                            {#if confirmed}
                                <Icon class="text-green-600 dark:text-green-600" width="1.5rem" icon=material-symbols:verified></Icon>
                            {:else}
                                <Icon class="text-red-600 dark:text-red-600" width="1.5rem" icon=material-symbols:cancel></Icon>
                            {/if}
                            <div class="w-4 h-4 bg-white rounded-full absolute -z-10 left-1/2 top-1/2 -translate-y-1/2 -translate-x-1/2"></div>
                        </div>
                    </div>

                    <div class="w-1/5 flex justify-center" title={inDead ? 'In Dead Chat' : 'Missing from Dead Chat'}>
                        <div class="relative z-0">
                            {#if inDead}
                                <Icon class="text-green-600 dark:text-green-600" width="1.5rem" icon=material-symbols:verified></Icon>
                            {:else}
                                <Icon class="text-red-600 dark:text-red-600" width="1.5rem" icon=material-symbols:cancel></Icon>
                            {/if}
                            <div class="w-4 h-4 bg-white rounded-full absolute -z-10 left-1/2 top-1/2 -translate-y-1/2 -translate-x-1/2"></div>
                        </div>
                    </div>

                    <div class="w-1/5 flex justify-center" title={inMafia ? 'In Mafia Server' : 'Missing from Mafia Server'}>
                        <div class="relative z-0">
                            {#if inMafia}
                                <Icon class="text-green-600 dark:text-green-600" width="1.5rem" icon=material-symbols:verified></Icon>
                            {:else}
                                <Icon class="text-red-600 dark:text-red-600" width="1.5rem" icon=material-symbols:cancel></Icon>
                            {/if}
                            <div class="w-4 h-4 bg-white rounded-full absolute -z-10 left-1/2 top-1/2 -translate-y-1/2 -translate-x-1/2"></div>
                        </div>
                    </div>
                </div>
            {:else}
                <p class="flex justify-between bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 rounded-lg opacity-50">
                    No players yet.
                </p>
            {/each}

            {#if showInviteButtons}
                <div class="mt-3 flex flex-col gap-0.5">
                    {#if missingDeadCount > 0 && missingMafiaCount > 0}
                        <button
                            onclick={() => sendInvites('all')}
                            disabled={sendingTarget !== null || sentTargets.all}
                            class="w-full h-10 rounded-t-lg rounded-b-sm border-2 border-blue-400 bg-blue-200 dark:bg-blue-900/60 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                        >
                            {#if sendingTarget === 'all'}
                                Sending Invites...
                            {:else if sentTargets.secondary && sentTargets.tertiary}
                                Invites Sent
                            {:else}
                                Send All Invites
                            {/if}
                        </button>
                        <div class="grid grid-cols-2 gap-0.5">
                            <button
                                onclick={() => sendInvites('secondary')}
                                disabled={sendingTarget !== null || sentTargets.secondary}
                                class="h-10 rounded-tl-sm rounded-tr-sm rounded-bl-lg rounded-br-sm border border-border-light dark:border-border-dark bg-black/10 dark:bg-white/10 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                            >
                                {#if sendingTarget === 'secondary'}
                                    Sending Invites...
                                {:else if sentTargets.secondary}
                                    Dead Chat Invites Sent
                                {:else}
                                    Send Dead Chat Invites
                                {/if}
                            </button>
                            <button
                                onclick={() => sendInvites('tertiary')}
                                disabled={sendingTarget !== null || sentTargets.tertiary}
                                class="h-10 rounded-tl-sm rounded-tr-sm rounded-bl-sm rounded-br-lg border border-border-light dark:border-border-dark bg-black/10 dark:bg-white/10 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                            >
                                {#if sendingTarget === 'tertiary'}
                                    Sending Invites...
                                {:else if sentTargets.tertiary}
                                    Mafia Invites Sent
                                {:else}
                                    Send Mafia Invites
                                {/if}
                            </button>
                        </div>
                    {:else if missingDeadCount > 0 || sentTargets.secondary}
                        <button
                            onclick={() => sendInvites('secondary')}
                            disabled={sendingTarget !== null || sentTargets.secondary}
                            class="w-full h-10 rounded-lg border-2 border-blue-400 bg-blue-200 dark:bg-blue-900/60 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                        >
                            {#if sendingTarget === 'secondary'}
                                Sending Invites...
                            {:else if sentTargets.secondary}
                                Dead Chat Invites Sent
                            {:else}
                                Send Dead Chat Invites
                            {/if}
                        </button>
                    {:else if missingMafiaCount > 0 || sentTargets.tertiary}
                        <button
                            onclick={() => sendInvites('tertiary')}
                            disabled={sendingTarget !== null || sentTargets.tertiary}
                            class="w-full h-10 rounded-lg border-2 border-blue-400 bg-blue-200 dark:bg-blue-900/60 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                        >
                            {#if sendingTarget === 'tertiary'}
                                Sending Invites...
                            {:else if sentTargets.tertiary}
                                Mafia Invites Sent
                            {:else}
                                Send Mafia Invites
                            {/if}
                        </button>
                    {/if}
                </div>
            {/if}

            {#if inviteError}
                <div class="mt-3 border-2 rounded-lg border-red-500 bg-red-500/20 p-3 flex items-center gap-2 text-sm">
                    <Icon class="shrink-0" width=1.2rem icon=material-symbols:cancel></Icon>
                    <p>{inviteError}</p>
                </div>
            {/if}

            {#if inviteResult}
                <div class="mt-3 rounded-lg bg-black/10 dark:bg-zinc-900/75 p-3 text-sm">
                    <p>{formatInviteSummary(inviteResult)}</p>

                    {#if inviteResult.failedDMs.length > 0}
                        <div class="mt-3 border border-yellow-500 bg-yellow-500/15 rounded-md p-3 space-y-2">
                            <p class="font-semibold text-xs">Couldn't DM these players — send them these links manually:</p>
                            {#each inviteResult.failedDMs as failed}
                                <div class="space-y-1">
                                    <p class="font-bold text-xs">{failed.name}</p>
                                    {#each failed.links as entry}
                                        {@const key = `${failed.id}-${entry.server}`}
                                        <div class="flex items-center justify-between gap-2 bg-black/10 dark:bg-black/30 rounded-md px-2 py-1 text-xs">
                                            <div class="min-w-0 truncate">
                                                <span class="font-semibold">{entry.label}:</span>
                                                <span class="ml-1 opacity-80">{entry.link}</span>
                                            </div>
                                            <button
                                                onclick={() => copyLink(key, entry.link)}
                                                aria-label="Copy {entry.label} invite for {failed.name}"
                                                class="shrink-0 p-1 rounded-sm bg-white/60 dark:bg-zinc-800 border border-border-light dark:border-border-dark flex items-center"
                                            >
                                                {#if copiedKey === key}
                                                    <Icon width=0.95rem icon=material-symbols:check></Icon>
                                                {:else}
                                                    <Icon width=0.95rem icon=material-symbols:content-copy></Icon>
                                                {/if}
                                            </button>
                                        </div>
                                    {/each}
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/if}

            <div class="flex items-center justify-between mt-5 mb-2">
                <p class="opacity-75">Extensions</p>
                {#if disabledExtensions.length > 0}
                    <button
                        onclick={() => { showAddExtensions = true; extensionError = null; }}
                        class="px-2.5 py-1 rounded-md bg-zinc-200/60 dark:bg-zinc-900 hover:bg-zinc-300/70 dark:hover:bg-zinc-700/70 border border-border-light dark:border-border-dark text-xs font-semibold flex items-center gap-1 transition-all"
                    >
                        <Icon width="0.95rem" icon="material-symbols:add"></Icon>
                        Add
                    </button>
                {/if}
            </div>

            {#each extensions as extension, i}
                {@const info = findExtension(extension)}
                <div class="flex items-center justify-between gap-2 bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 {i == 0 ? 'rounded-t-lg' : 'rounded-t-sm'} {i == extensions.length - 1 ? 'rounded-b-lg' : 'rounded-b-sm'}">
                    <div class="min-w-0 flex-1">
                        <p class="font-semibold text-sm sm:text-base truncate">
                            {info ? `${info.emoji} ` : ''}{extension} Extension
                        </p>
                        {#if info?.description}
                            <p class="text-xs opacity-60 truncate">{info.description}</p>
                        {/if}
                    </div>
                    <button
                        onclick={() => toggleExtension('disable', extension)}
                        disabled={pendingExtension !== null}
                        aria-label="Remove {extension} Extension"
                        class="shrink-0 w-7 h-7 rounded-md bg-black/10 dark:bg-white/10 hover:bg-red-500/20 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-all"
                    >
                        {#if pendingExtension === extension}
                            <div class="w-3.5 h-3.5 rounded-full border-2 animate-spin border-t-black border-l-black dark:border-t-white dark:border-l-white border-r-transparent border-b-transparent"></div>
                        {:else}
                            <Icon width="1rem" icon="material-symbols:close"></Icon>
                        {/if}
                    </button>
                </div>
            {:else}
                <p class="bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 rounded-lg opacity-50 text-sm">
                    No extensions enabled.
                </p>
            {/each}

            {#if extensionError && !showAddExtensions}
                <div class="mt-3 border-2 rounded-lg border-red-500 bg-red-500/20 p-3 flex items-center gap-2 text-sm">
                    <Icon class="shrink-0" width=1.2rem icon=material-symbols:cancel></Icon>
                    <p>{extensionError}</p>
                </div>
            {/if}

            <button onclick={() => { clicked = true; goto(page.url.pathname + "/confirm"); }} disabled={unconfirmedCount > 0 || clicked} class="w-full disabled:opacity-25 h-12 mt-8 flex items-center justify-around font-bold rounded-lg border-2 disabled:cursor-not-allowed bg-orange-200 dark:bg-orange-800 border-orange-400 transition-all">
                {#if clicked == false}
                    Start
                {:else}
                    <div class="w-[18.5px] h-[18.5px] rounded-full border-2 bg-none animate-spin border-t-black border-l-black dark:border-t-white dark:border-l-white border-r-transparent border-b-transparent"></div>
                {/if}
            </button>
        </div>
    </div>

    {#if showAddExtensions}
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Close modal"
                onclick={() => { showAddExtensions = false; }}
                class="fixed inset-0 bg-black/50 backdrop-blur-[2px] cursor-default"
            ></button>

            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-extensions-title"
                class="relative z-10 w-[34rem] max-w-full max-h-[calc(100dvh-4rem)] flex flex-col bg-white dark:bg-zinc-800 border border-border-light dark:border-border-dark p-6 sm:p-8 rounded-2xl shadow-xl"
            >
                <div class="flex items-center justify-between gap-2">
                    <h2 id="add-extensions-title" class="text-lg font-bold">Add Extensions</h2>
                    <button
                        type="button"
                        aria-label="Close"
                        onclick={() => { showAddExtensions = false; }}
                        class="w-8 h-8 rounded-md bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 flex items-center justify-center transition-all"
                    >
                        <Icon width="1.15rem" icon="material-symbols:close"></Icon>
                    </button>
                </div>

                <Line class="mb-4 mt-2"></Line>

                <div class="overflow-auto">
                    {#each disabledExtensions as ext, i}
                        <div class="flex items-center justify-between gap-3 bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 {i == 0 ? 'rounded-t-lg' : 'rounded-t-sm'} {i == disabledExtensions.length - 1 ? 'rounded-b-lg' : 'rounded-b-sm'}">
                            <div class="min-w-0 flex-1">
                                <p class="font-semibold text-sm sm:text-base">{ext.emoji} {ext.name} Extension</p>
                                <p class="text-xs opacity-60">{ext.description}</p>
                            </div>
                            <button
                                onclick={() => toggleExtension('enable', ext.name)}
                                disabled={pendingExtension !== null}
                                class="shrink-0 px-2.5 py-1 rounded-md bg-black/10 dark:bg-white/10 hover:bg-green-500/20 hover:text-green-700 dark:hover:text-green-400 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center gap-1 transition-all"
                            >
                                {#if pendingExtension === ext.name}
                                    <div class="w-3.5 h-3.5 rounded-full border-2 animate-spin border-t-black border-l-black dark:border-t-white dark:border-l-white border-r-transparent border-b-transparent"></div>
                                {:else}
                                    <Icon width="0.95rem" icon="material-symbols:add"></Icon>
                                    Add
                                {/if}
                            </button>
                        </div>
                    {:else}
                        <p class="bg-zinc-200/60 dark:bg-zinc-900 px-3 py-2.5 mb-0.5 rounded-lg opacity-50 text-sm">
                            All extensions are enabled.
                        </p>
                    {/each}

                    {#if extensionError}
                        <div class="mt-3 border-2 rounded-lg border-red-500 bg-red-500/20 p-3 flex items-center gap-2 text-sm">
                            <Icon class="shrink-0" width=1.2rem icon=material-symbols:cancel></Icon>
                            <p>{extensionError}</p>
                        </div>
                    {/if}
                </div>

                <button
                    type="button"
                    onclick={() => { showAddExtensions = false; }}
                    class="mt-4 w-full h-10 rounded-lg bg-zinc-200/60 dark:bg-zinc-900 hover:bg-zinc-300/70 dark:hover:bg-zinc-700/70 border border-border-light dark:border-border-dark font-semibold text-sm transition-all"
                >
                    Done
                </button>
            </div>
        </div>
    {/if}

    <div class="fixed bottom-4 left-4">
        <User {client} user={client.user} size=large></User>
    </div>
{/if}