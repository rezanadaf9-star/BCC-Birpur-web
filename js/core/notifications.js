import * as FB from './firebase-client.js';
import { getMe } from './auth.js';
/** Notifications are addressed with an "audience" list: ['all'] or ['class_10']. Unread = newer than my last-seen time. */
export const audienceFor = me => ['all', `class_${me.student?.class_no}`, `user_${me.id}`];
/** Number of unread notifications for the signed-in student (one cheap count query, cached for a minute). */
export async function unreadCount() {
    const me = await getMe();
    if (!me || me.role !== 'student') return 0;
    const k = `bcc:${me.id}:unread`;
    try {
        const h = JSON.parse(sessionStorage.getItem(k) || 'null');
        if (h && Date.now() - h.t < 60_000) return h.v;
    } catch {}
    try {
        const { unread: v } = await FB.call('studentPortalCounts', { kind: 'unread' });
        sessionStorage.setItem(k, JSON.stringify({ t: Date.now(), v }));
        return v;
    } catch {
        return 0;
    }
}
export const markAllSeen = async () => {
    sessionStorage.removeItem(`bcc:${(await getMe()).id}:unread`);
    return FB.call('markNotificationsSeen');
};
