export type StartPayload = { kind: "c" | "l" | "k" | "s" | "f"; id: string } | { kind: "faq"; id: "1" | "" };

// /start c_<captureId>, l_<listingId>, k_<memberId> (catch-up), s_<captureId> or f_<postId> (fix a rejected post); anything else is not ours.
export function parseStartPayload(args: string): StartPayload | null {
    if (args.trim() === "faq_1") return { kind: "faq", id: "1" }; // the meeting-point button on a group post
    if (args.trim() === FAQ_PAYLOAD) return { kind: "faq", id: "" }; // a tip's badge: the FAQ menu itself
    const m = /^([clksf])_([0-9a-f]{24})$/.exec(args.trim());
    return m ? { kind: m[1] as "c" | "l" | "k" | "s" | "f", id: m[2] } : null;
}

/** /start faq: a tip's badge opens the FAQ menu, as /faq does. */
export const FAQ_PAYLOAD = "faq";

/** /start myposts: the "Don't ask again" note's button opens /myposts. */
export const MYPOSTS_PAYLOAD = "myposts";

export const deepLink = (botUsername: string, payload: string): string => `https://t.me/${botUsername}?start=${payload}`;

// Same shapes as ShadowAdminService.linkTo: public @username, else the /c/ form.
export function groupMessageLink(chat: { id: number; username?: string }, messageId: number): string {
    return chat.username
        ? `https://t.me/${chat.username}/${messageId}`
        : `https://t.me/c/${String(Math.abs(chat.id)).replace(/^100/, "")}/${messageId}`;
}
