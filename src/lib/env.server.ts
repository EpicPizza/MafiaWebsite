import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';

export function isLocalRequest(url?: URL): boolean {
    if (dev || env.DEV === 'TRUE') return true;
    if (!url) return false;
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

export function getSessionCookieOptions(url?: URL) {
    const local = isLocalRequest(url);
    return {
        domain: local ? undefined : 'frcmafia.com',
        secure: !local,
        path: '/',
    };
}
