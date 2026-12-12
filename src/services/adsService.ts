import type { Api } from "node-telegram-bot-api";
import type { CallbackQuery, InlineKeyboardButton, Message } from "node-telegram-bot-api/types";
import adRepository from "../repositories/adRepository";
import userRepository from "../repositories/userRepository";
import { AuthLevel } from "../types";
import type { BotConfig, UserSession } from "../types";
import { buildAdMessage, isDue, isQuiet, parseAdText } from "./adsCore";
import { localeService } from "./localeService";

const FLOW_MAX_AGE_MS = 3600 * 1000;
const QUIET_TOPIC_RETRY_MS = 3600 * 1000;
const LIST_PAGE = 10;

type Flow = NonNullable<UserSession["pendingAd"]>;

/** Recurring tips: the /newTip wizard, /listTips and the sweeper tick that posts them. */
export class AdsService {
    // ponytail: in memory; a restart only brings the next "anyone wrote?" check forward
    private skippedAt: number | null = null;

    constructor(private api: Api, private config: BotConfig, private botUsername: () => string) {}

    private async localeOf(userId: number): Promise<string> {
        return localeService.resolveUserLocale(await userRepository.findByUserId(String(userId)));
    }

    private async isMod(userId: number): Promise<boolean> {
        return userRepository.hasAuthLevel(String(userId), AuthLevel.MOD);
    }

    private live(session: UserSession | undefined, step: Flow["step"]): Flow | null {
        const flow = session?.pendingAd;
        return flow && flow.step === step && Date.now() - flow.at < FLOW_MAX_AGE_MS ? flow : null;
    }

    private topicLabel(topicId: number | null, locale: string): string {
        if (topicId === null) return localeService.t(locale, "adTopicGeneral");
        return this.config.adTopics?.[String(topicId)] ?? `#${topicId}`;
    }

    private tip(ad: { question: string; answer: string }) {
        const t = (key: string) => localeService.t(this.config.lang, key);
        return buildAdMessage(ad, this.botUsername(), t("adBadge"), t("adFooter"));
    }

    async handleNewTip(msg: Message, session: UserSession): Promise<void> {
        const locale = await this.localeOf(msg.from!.id);
        if (!await this.isMod(msg.from!.id)) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "notAdmin") });
            return;
        }
        session.pendingAd = { step: "text", at: Date.now() };
        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "adAskText") });
    }

    /** The pasted tip at the text step; false when no /newTip flow is waiting for text. */
    async handleText(msg: Message, session: UserSession | undefined): Promise<boolean> {
        const flow = this.live(session, "text");
        if (!flow || !msg.text || msg.text.startsWith("/")) return false;
        const locale = await this.localeOf(msg.from!.id);
        const parsed = parseAdText(msg.text);
        if (!parsed) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "adBadText") });
            return true;
        }
        Object.assign(flow, parsed, { step: "topic", at: Date.now() });
        const topics: InlineKeyboardButton[][] = Object.entries(this.config.adTopics ?? {})
            .map(([id, label]) => [{ text: label, callback_data: `ad_t_${Number(id)}` }]);
        topics.push([{ text: localeService.t(locale, "adTopicGeneral"), callback_data: "ad_t_0" }]);
        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "adPickTopic"), reply_markup: { inline_keyboard: topics } });
        return true;
    }

    /** ad_t_<topicId> | ad_s | ad_x | ad_d_<adId> */
    async handleCallback(query: CallbackQuery, arg: string, session: UserSession | undefined): Promise<void> {
        const chatId = query.message?.chat.id;
        const locale = await this.localeOf(query.from.id);
        const toast = (key: string) => this.api.answerCallbackQuery({ callback_query_id: query.id, text: localeService.t(locale, key) });
        const dropButtons = () => query.message && this.api.editMessageReplyMarkup({ chat_id: query.message.chat.id, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } })
            .catch((err: Error) => console.warn("[WARN - ads] editMessageReplyMarkup failed:", err.message));
        if (!chatId || !await this.isMod(query.from.id)) { await toast("notAdmin"); return; }

        if (arg.startsWith("d_")) {
            const ok = await adRepository.deleteById(arg.slice(2)).catch(() => false);
            await toast(ok ? "adDeleted" : "staleButton");
            // drop the pressed row from that list message
            const rows = (query.message && "reply_markup" in query.message ? query.message.reply_markup?.inline_keyboard : undefined) ?? [];
            const left = rows.map(r => r.filter(b => "callback_data" in b && b.callback_data !== `ad_${arg}`)).filter(r => r.length);
            if (query.message) await this.api.editMessageReplyMarkup({ chat_id: chatId, message_id: query.message.message_id, reply_markup: { inline_keyboard: left } })
                .catch((err: Error) => console.warn("[WARN - ads] editMessageReplyMarkup failed:", err.message));
            return;
        }

        if (arg === "x") {
            const had = Boolean(session?.pendingAd);
            if (session) delete session.pendingAd;
            await toast(had ? "adCancelled" : "staleButton");
            await dropButtons();
            return;
        }

        if (arg.startsWith("t_")) {
            const flow = this.live(session, "topic");
            const id = Number(arg.slice(2));
            if (!flow || !Number.isInteger(id)) { await toast("staleButton"); return; }
            Object.assign(flow, { topicId: id === 0 ? null : id, step: "confirm", at: Date.now() });
            await this.api.answerCallbackQuery({ callback_query_id: query.id });
            await dropButtons();
            await this.api.sendMessage({ chat_id: chatId, text: localeService.t(locale, "adPreview", { topic: this.topicLabel(flow.topicId ?? null, locale) }) });
            await this.api.sendRichMessage({
                chat_id: chatId,
                rich_message: this.tip({ question: flow.question!, answer: flow.answer! }),
                reply_markup: { inline_keyboard: [[
                    { text: localeService.t(locale, "adSaveButton"), callback_data: "ad_s" },
                    { text: localeService.t(locale, "adCancelButton"), callback_data: "ad_x" },
                ]] },
            });
            return;
        }

        if (arg === "s") {
            const flow = this.live(session, "confirm");
            if (!flow) { await toast("staleButton"); return; }
            delete session!.pendingAd;
            const saved = await adRepository.create({ question: flow.question!, answer: flow.answer!, topicId: flow.topicId ?? null, createdBy: String(query.from.id) }, new Date());
            await this.api.answerCallbackQuery({ callback_query_id: query.id });
            await dropButtons();
            await this.api.sendMessage({ chat_id: chatId, text: localeService.t(locale, saved ? "adSaved" : "adDuplicate") });
            return;
        }

        await toast("staleButton");
    }

    cancel(session: UserSession | undefined): boolean {
        if (!session?.pendingAd) return false;
        delete session.pendingAd;
        return true;
    }

    async handleListTips(msg: Message): Promise<void> {
        const locale = await this.localeOf(msg.from!.id);
        if (!await this.isMod(msg.from!.id)) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "notAdmin") });
            return;
        }
        const ads = await adRepository.list();
        if (!ads.length) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "adListEmpty") });
            return;
        }
        for (let start = 0; start < ads.length; start += LIST_PAGE) {
            const page = ads.slice(start, start + LIST_PAGE);
            const lines = page.map((ad, i) => `${start + i + 1}. [${this.topicLabel(ad.topicId, locale)}] ${ad.question}`);
            const title = start === 0 ? `${localeService.t(locale, "adListTitle", { count: ads.length })}\n\n` : "";
            const buttons = page.map((ad, i) => ({ text: `🗑 ${start + i + 1}`, callback_data: `ad_d_${String(ad._id)}` }));
            const rows: InlineKeyboardButton[][] = [];
            for (let i = 0; i < buttons.length; i += 5) rows.push(buttons.slice(i, i + 5));
            await this.api.sendMessage({ chat_id: msg.chat.id, text: title + lines.join("\n"), reply_markup: { inline_keyboard: rows } });
        }
    }

    /** A person's message in the sales group: that topic has been active (only recorded while tips are on). */
    async noteActivity(msg: Message): Promise<void> {
        if (msg.chat.id !== this.config.approvedGroupId || !msg.from || msg.from.is_bot) return;
        if (!this.config.adIntervalHours || this.config.adIntervalHours <= 0) return;
        const topic = msg.is_topic_message && msg.message_thread_id && msg.message_thread_id !== 1 ? msg.message_thread_id : null;
        await adRepository.noteActivity(msg.chat.id, topic, new Date(msg.date * 1000));
    }

    /**
     * Sweeper: one silent tip when due, outside the quiet hours, in a topic where a person wrote since its last
     * tip (a topic that never had one always qualifies). No such topic: check again an hour later.
     */
    async tick(now: Date): Promise<void> {
        if (isQuiet(now, this.config.adQuietHours)) return;
        if (!isDue(await adRepository.lastShownAt(), this.config.adIntervalHours, now)) return;
        if (this.skippedAt !== null && now.getTime() - this.skippedAt < QUIET_TOPIC_RETRY_MS) return;
        const active: (number | null)[] = [];
        for (const topic of await adRepository.topicsInPlay()) {
            const last = await adRepository.lastShownAt(topic);
            const wrote = await adRepository.activityAt(this.config.approvedGroupId, topic);
            if (!last || (wrote && wrote > last)) active.push(topic);
        }
        if (!active.length) {
            this.skippedAt = now.getTime();
            return;
        }
        this.skippedAt = null;
        const ad = await adRepository.claimNext(now, active);
        if (!ad) return;
        try {
            await this.api.sendRichMessage({
                chat_id: this.config.approvedGroupId,
                rich_message: this.tip(ad),
                disable_notification: true,
                ...(ad.topicId && ad.topicId !== 1 ? { message_thread_id: ad.topicId } : {}),
            });
        } catch (err) {
            // stays claimed: one bad tip (say, a deleted topic) never blocks the rest
            console.error("[ERROR - ads] tip not sent:", String(ad._id), (err as Error).message);
        }
    }
}
