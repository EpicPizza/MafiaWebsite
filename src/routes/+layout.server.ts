import { getFirestoreDatabaseId } from '$lib/Firebase/firebase.server';

export async function load({ locals }) {
    return {
        token: locals.token,
        profile: locals.profile,
        database: getFirestoreDatabaseId(),
    }
}