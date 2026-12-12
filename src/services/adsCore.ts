import { RichMessageBuilder } from "node-telegram-bot-api";
import type { InputRichMessage, RichText } from "node-telegram-bot-api/types";
import { deepLink, FAQ_PAYLOAD } from "./deepLinks";

export interface AdText { question: string; answer: string }

// Telegram's "copy" of several messages puts "[12/12/2026 21:16] Name: " before each one.
const COPY_PREFIX = /^\[[^\]\n]+\]\s+[^:\n]+:\s*/;

/** First line is the question, the rest the answer; null if either is empty. */
export function parseAdText(text: string): AdText | null {
    const lines = text.replace(COPY_PREFIX, "").trim().split("\n");
    const question = lines[0].trim();
    const answer = lines.slice(1).join("\n").trim();
    return question && answer ? { question, answer } : null;
}

/** A pasted copy of many tips: a new tip starts at every copy prefix. */
export function parseAdExport(text: string): AdText[] {
    return text.split(/\r?\n(?=\[[^\]\n]+\]\s+[^:\n]+:)/)
        .map(parseAdText)
        .filter((a): a is AdText => a !== null);
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Inside the "HH:MM-HH:MM" range [start, end) in `tz`; the range may cross midnight. Empty or malformed: never quiet. */
export function isQuiet(now: Date, range: string | undefined, tz = "Asia/Jerusalem"): boolean {
    const m = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(range ?? "");
    if (!m) return false;
    const local = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(now);
    const t = minutes(local), start = minutes(m[1]), end = minutes(m[2]);
    return start <= end ? t >= start && t < end : t >= start || t < end;
}

/** Off when `hours` is unset or <= 0; otherwise due once `hours` have passed since the last tip (or none went out yet). */
export function isDue(lastShownAt: Date | null, hours: number | null | undefined, now: Date): boolean {
    if (!hours || hours <= 0) return false;
    return !lastShownAt || now.getTime() - lastShownAt.getTime() >= hours * 3600_000;
}

const MAX_LABEL = 40;

// "18:1 (x): rest" -> the label bold and highlighted. A longer label with a parenthesis
// ("Open Bolt (common in ... Inferno): rest") highlights only the words before it; the rest stays plain
// (owner's pick; a bold run right after the highlight made Telegram Android drop the highlighted words).
function answerLine(line: string): RichText {
    const i = line.indexOf(": ");
    if (i <= 0) return line;
    if (i <= MAX_LABEL) return [{ type: "marked", text: { type: "bold", text: line.slice(0, i + 1) } }, line.slice(i + 1)];
    const p = line.indexOf(" (");
    if (p <= 0 || p > MAX_LABEL || p > i) return line;
    return [{ type: "marked", text: { type: "bold", text: line.slice(0, p) } }, line.slice(p)];
}

const RLM = "\u200F";

/**
 * The posted tip: red badge (opens the FAQ), question heading, answer quote, #טיפ footer.
 * A tip with any Hebrew is right-to-left: Telegram takes each paragraph's direction from its first letter, so
 * an answer opening with "Joule Creep" came out left-to-right. `is_rtl` fixes Desktop only; Android needs a
 * right-to-left mark opening the heading and every paragraph (as the FAQ widget does).
 */
export function buildAdMessage(ad: AdText, botUsername: string, badge: string, footer: string): InputRichMessage {
    const rtl = /[\u0590-\u05FF]/.test(ad.question + ad.answer);
    const lead = (t: RichText): RichText => rtl ? [RLM, t] : t;
    return new RichMessageBuilder()
        .buttons([{ text: badge, style: "danger", url: deepLink(botUsername, FAQ_PAYLOAD) }])
        .heading(lead(ad.question), 2)
        .blockquote(b => ad.answer.split("\n").filter(l => l.trim()).forEach(l => b.paragraph(lead(answerLine(l)))))
        .footer(lead(["📌 ", { type: "hashtag", text: "#טיפ", hashtag: "טיפ" }, footer]))
        .build(rtl ? { is_rtl: true } : undefined);
}
