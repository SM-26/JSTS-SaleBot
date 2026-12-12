import { createSession } from "node-telegram-bot-api";
import type { Api, Bot, Context, Middleware } from "node-telegram-bot-api";
import type { Message, CallbackQuery } from "node-telegram-bot-api/types";
import * as fs from "fs";
import * as path from "path";
import postRepository from "../repositories/postRepository";
import userRepository from "../repositories/userRepository";
import draftRepository from "../repositories/draftRepository";
import { MongoSessionStore, SESSION_TTL_SECONDS } from "../repositories/sessionStore";
import { BotConfig, UserSession, Post, User, LocaleService } from "../types";
import { InputService } from "../services/inputService";
import { WizardService } from "../services/wizardService";
import { PostService } from "../services/postService";
import { ModerationService } from "../services/moderationService";
import { PublishService } from "../services/publishService";
import { UserService } from "../services/userService";
import { MyPostsService } from "../services/myPostsService";
import { AdminService } from "../services/adminService";
import { PendingService } from "../services/pendingService";
import { PaymentService } from "../services/paymentService";
import { FaqService } from "../services/faqService";
import { CaptureService, isCaptureOn } from "../services/captureService";
import { ShadowAdminService } from "../services/shadowAdminService";
import { TakeDownService } from "../services/takeDownService";
import { CaptureNoteService } from "../services/captureNoteService";
import { CatchupService } from "../services/catchupService";
import { AlertService } from "../services/alertService";
import { BuyerNoteService } from "../services/buyerNoteService";
import { SavedSearchService } from "../services/savedSearchService";
import { GroupListingService } from "../services/groupListingService";
import { LifecycleService } from "../services/lifecycleService";
import { StaleCheckService } from "../services/staleCheckService";
import type { SweeperJob } from "../services/sweeper";
import { MYPOSTS_PAYLOAD, parseStartPayload } from "../services/deepLinks";
import { BroadcastUsersService } from "../services/broadcastUsersService";
import { buildHelpMessage, buildBroadcastReportMessage } from "../services/richMessages";
import { localeService } from "../services/localeService";
import { configureTiers, sellerLayout } from "../services/trustService";
import { AuthLevel } from "../types";
import memberRepository from "../repositories/memberRepository";
import captureRepository from "../repositories/captureRepository";
import { classify } from "../services/classifier";
import { routeCallback, CallbackAction } from "./callbackRoutes";
import { command, parseCommand, ParsedCommand } from "./commands";
import { ensureUserMiddleware, sessionKey, staleButtonCatchAll } from "./middleware";
import { TEST_CASES } from "../tests/testCases"; // Comment out to disable tests
import { AdsService } from "../services/adsService";

const configPath = path.join(__dirname, "../../config.json");
const config: BotConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));

export class BotController {
    private api: Api;
    readonly config: BotConfig;
    // Per chat+user, persisted in Mongo: the donation flag and the reject-prompt mirror.
    private session = createSession<UserSession>({
        store: new MongoSessionStore(),
        ttlSeconds: SESSION_TTL_SECONDS,
        getSessionKey: sessionKey,
    });

    private inputService: InputService;
    private wizardService: WizardService;
    private postService: PostService;
    private moderationService: ModerationService;
    private publishService: PublishService;
    private botUsername = "";
    readonly ads: AdsService;
    private userService: UserService;
    private myPostsService: MyPostsService;
    private adminService: AdminService;
    private pendingService: PendingService;
    private paymentService: PaymentService;
    private faqService: FaqService;
    private broadcastUsersService: BroadcastUsersService;
    private captureService: CaptureService;
    private shadowAdminService: ShadowAdminService;
    private takeDownService: TakeDownService;
    readonly lifecycle: LifecycleService;
    private staleCheck: StaleCheckService;
    readonly groupListings: GroupListingService;
    readonly captureNotes: CaptureNoteService;
    readonly catchupService: CatchupService;
    readonly buyerNotes: BuyerNoteService;
    readonly alerts: AlertService;
    private savedSearches: SavedSearchService;

    constructor(api: Api) {
        this.api = api;
        this.config = config;
        configureTiers(this.config);

        this.inputService = new InputService(api, this.config);
        this.postService = new PostService(api, this.config, () => this.botUsername);
        this.lifecycle = new LifecycleService(api, this.config, this.postService, () => this.botUsername);
        this.staleCheck = new StaleCheckService(api, this.config);
        this.publishService = new PublishService(api, this.config, this.postService);
        this.moderationService = new ModerationService(api, this.config, this.postService, this.publishService, () => this.botUsername);
        this.groupListings = new GroupListingService(api, this.config, () => this.botUsername, this.lifecycle);
        this.captureNotes = new CaptureNoteService(api, this.config, this.groupListings, () => this.botUsername);
        this.catchupService = new CatchupService(api, this.config, this.groupListings, () => this.botUsername);
        this.buyerNotes = new BuyerNoteService(api, this.config, this.groupListings, () => this.botUsername);
        this.alerts = new AlertService(api, this.config, this.groupListings, () => this.botUsername);
        this.savedSearches = new SavedSearchService(api, this.config);
        this.wizardService = new WizardService(api, this.config, this.inputService, this.postService, this.publishService, this.groupListings, () => this.botUsername);
        this.userService = new UserService();
        this.myPostsService = new MyPostsService(api, this.config, this.postService, this.groupListings, this.lifecycle);
        this.takeDownService = new TakeDownService(api, this.config, (listing) => this.groupListings.syncNote(listing));
        this.adminService = new AdminService(api, this.config);
        this.pendingService = new PendingService(api, this.config, this.postService);
        this.paymentService = new PaymentService(api, this.config);
        this.faqService = new FaqService(api, this.config);
        this.ads = new AdsService(api, this.config, () => this.botUsername);
        this.broadcastUsersService = new BroadcastUsersService(api);
        this.captureService = new CaptureService(this.config);
        this.shadowAdminService = new ShadowAdminService(api, this.config);
    }

    async syncSoldPosts(): Promise<void> {
        try {
            const soldPosts: Post[] = await postRepository.getSold();
            let synced = 0; //
            for (const post of soldPosts) {
                const user: User | null = await userRepository.findByUserId(post.userId);
                const layout = await sellerLayout(post.userId, this.config.lang, "syncSoldPosts", post.layoutTier);
                const richMessage = this.postService.formatPostRichMessage({
                    title: post.title,
                    description: post.description,
                    descriptionEntities: post.descriptionEntities,
                    price: post.price,
                    location: post.location,
                    meetup: post.meetup,
                    media: post.media,
                    userId: Number(post.userId),
                    username: user?.userName || undefined,
                    firstName: user?.firstName || "User",
                }, { sold: true, tier: layout.tier, stats: layout.stats });
                const success = await this.postService.markSoldInGroup(post.approvedMessageId!, richMessage);
                if (success) {
                    synced++;
                } else {
                    console.warn(`[WARN - syncSoldPosts] Failed to sync sold status for post ${post._id}. Clearing approvedMessageId.`);
                    await postRepository.setApprovedMessageId(String(post._id), null);
                }
            }
            console.log(`Synced ${synced}/${soldPosts.length} sold post(s) in approved group.`);
        } catch (err) {
            console.error("[ERROR - syncSoldPosts]", (err as Error).message);
        }
    }

    // Startup sweep: drafts abandoned past the (live) timeOut. Expiry is also
    // checked on every touch, so this only keeps the collection tidy.
    async deleteExpiredDrafts(): Promise<void> {
        try {
            const removed = await draftRepository.deleteExpired(this.config.timeOut);
            console.log(`Deleted ${removed} expired draft(s).`);
        } catch (err) {
            console.error("[ERROR - deleteExpiredDrafts]", (err as Error).message);
        }
    }

    async HandleStart(msg: Message, args = "", ctx?: Context): Promise<void> {
        // Deep links from capture notes; slice 6 adds k_ here.
        const payload = parseStartPayload(args);
        if (payload?.kind === "c") { await this.wizardService.startFromCapture(msg, payload.id); return; }
        if (payload?.kind === "f") { await this.wizardService.startFromRejected(msg, payload.id); return; }
        if (payload?.kind === "faq" && this.config.enableFaq !== false) {
            // "faq" (a tip's badge) opens the menu itself, as /faq does; faq_1 opens that node
            await (payload.id ? this.faqService.showNode(msg, payload.id) : this.faqService.handleFaq(msg));
            return;
        }
        if (payload?.kind === "l") { await this.myPostsService.showListingCard(msg, payload.id); return; }
        if (payload?.kind === "k" && await this.catchupService.handleStart(msg, payload.id, new Date())) return;
        if (payload?.kind === "s" && this.config.buyerMatches === "on") {
            await this.savedSearches.handleStartLink(msg, payload.id, ctx && this.session.find(ctx)?.data);
            return;
        }
        const user = await userRepository.findByUserId(String(msg.from!.id));
        const locale = localeService.resolveUserLocale(user);
        this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'greeting') });
    }

    async showHelp(msg: Message): Promise<void> {
        const user: User | null = await userRepository.findByUserId(String(msg.from!.id));
        console.debug(`[DEBUG - showHelp] Resolving locale for user: ${msg.from!.id}`);
        const locale = localeService.resolveUserLocale(user);
        const t = (key: string) => localeService.t(locale, key);

        const authLevel = user?.authLevel ?? AuthLevel.USER;
        const rich_message = buildHelpMessage(t, authLevel, this.config);

        await this.api.sendRichMessage({ chat_id: msg.chat.id, rich_message, message_thread_id: msg.message_thread_id });
    }

    async handleActiveUsers(msg: Message): Promise<void> {
        console.debug('[DEBUG - handleActiveUsers] Admin command triggered', { adminId: msg.from?.id });
        try {
            const user: User | null = await userRepository.findByUserId(String(msg.from!.id));
            const authLevel = user?.authLevel ?? AuthLevel.USER;
            if (authLevel < AuthLevel.ADMIN) {
                console.warn('[WARN - handleActiveUsers] Unauthorized access attempt detected', { userId: msg.from?.id });
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }

            const locale = localeService.resolveUserLocale(user);

            const activeIds = await draftRepository.findActiveUserIds(this.config.timeOut);

            const activeUsers: string[] = [];
            const usersFromDb = await userRepository.findManyByIds(activeIds);
            for (const activeUser of usersFromDb) {
                const username = activeUser.userName ? `@${activeUser.userName}` : 'N/A';
                const firstName = activeUser.firstName || 'N/A';
                const lastName = activeUser.lastName || '';
                const fullName = `${firstName} ${lastName}`.trim();
                activeUsers.push(`• <code>${activeUser.userId}</code> | ${username} | ${fullName}`);
            }

            if (activeUsers.length === 0) {
                console.info('[INFO - handleActiveUsers] Command executed, but no active users found.');
                await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'adminActiveUsersEmpty') });
                return;
            }

            console.info(`[INFO - handleActiveUsers] Reporting ${activeUsers.length} active user(s) to admin ${msg.from?.id}`);
            const text = `${localeService.t(locale, 'adminActiveUsersTitle')}\n\n${activeUsers.join('\n')}`;
            await this.api.sendMessage({ chat_id: msg.chat.id, text, parse_mode: "HTML" });
        } catch (err) {
            console.error('[CRITICAL - handleActiveUsers] System failed to generate active users list', (err as Error).message);
            this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'generalError') });
        }
    }

    async handleBroadcastUsers(msg: Message, args: string): Promise<void> {
        const adminId = String(msg.from!.id);
        const user: User | null = await userRepository.findByUserId(adminId);
        const locale = localeService.resolveUserLocale(user);

        const isAuthorized = await this.userService.hasAuthLevel(adminId, AuthLevel.ADMIN);
        if (!isAuthorized) {
            console.warn('[WARN - handleBroadcastUsers] Unauthorized access attempt detected', { userId: msg.from?.id });
            this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        let htmlMessage: string | undefined;
        if (msg.reply_to_message) {
            if (!msg.reply_to_message.text) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'broadcastUsersTextOnly') });
                return;
            }
            htmlMessage = msg.reply_to_message.text;
        } else if (args.trim()) {
            htmlMessage = args.trim();
        }

        if (!htmlMessage) {
            this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'broadcastUsersUsage') });
            return;
        }

        const activeIds = await draftRepository.findActiveUserIds(this.config.timeOut);

        const audience = await this.broadcastUsersService.resolveAudience(activeIds, adminId);
        if (audience.length === 0) {
            console.info('[INFO - handleBroadcastUsers] No recipients found', { adminId });
            this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'broadcastUsersNoRecipients') });
            return;
        }

        const report = await this.broadcastUsersService.sendToMany(audience, htmlMessage);
        console.info('[INFO - handleBroadcastUsers] Broadcast complete', { adminId, total: report.total, sent: report.sent, failed: report.failures.length });
        if (report.failures.length > 0) {
            console.log('[INFO - handleBroadcastUsers] Failures:', report.failures);
        }

        const usersFromDb = report.failures.length > 0
            ? await userRepository.findManyByIds(report.failures.map(f => f.userId))
            : [];
        const mentionById = new Map(usersFromDb.map(u => [u.userId, u.userName ? `@${u.userName}` : 'N/A']));
        const rich_message = buildBroadcastReportMessage((key, params) => localeService.t(locale, key, params), report, mentionById);

        await this.api.sendRichMessage({ chat_id: msg.chat.id, rich_message, message_thread_id: msg.message_thread_id });
    }

    async handleLang(msg: Message): Promise<void> {
        const userIdentifier = msg.from?.username || msg.from?.id || 'unknown';
        console.info('[INFO - handleLang]', { user: userIdentifier });
        const user: User | null = await userRepository.findByUserId(String(msg.from!.id));
        const currentLocale = localeService.resolveUserLocale(user);
        const availableLocales = localeService.availableLocales;

        const buttons = availableLocales.map(lang => ({
            text: lang.toUpperCase(),
            callback_data: `lang_${lang}`
        }));

        const text = localeService.t(currentLocale, 'langMenu', { lang: currentLocale.toUpperCase() });

        await this.api.sendMessage({ chat_id: msg.chat.id, text, message_thread_id: msg.message_thread_id,
            reply_markup: { inline_keyboard: [buttons] } });
    }

    async handleDonate(msg: Message): Promise<void> {
        if (this.config.donationsEnabled === false) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'donationDisabled') });
            return;
        }

        const user: User | null = await userRepository.findByUserId(String(msg.from!.id));
        const locale = localeService.resolveUserLocale(user);
        const text = `${localeService.t(locale, 'donateTitle')}\n${localeService.t(locale, 'donateChooseAmount')}`;

        const buttons = [
            [
                { text: "⭐ 50", callback_data: "donate_50" },
                { text: "⭐ 150", callback_data: "donate_150" },
                { text: localeService.t(locale, 'donateOther'), callback_data: "donate_other" }
            ]
        ];

        await this.api.sendMessage({ chat_id: msg.chat.id, text, parse_mode: "HTML",
            message_thread_id: msg.message_thread_id,
            reply_markup: { inline_keyboard: buttons } });
    }

    private async dispatchCallback(ctx: Context, query: CallbackQuery, route: { action: CallbackAction; arg: string }): Promise<void> {
        if (route.action === "test") {
            const key = route.arg;
            if (!query.message) return;
            this.api.answerCallbackQuery({ callback_query_id: query.id });
            this.api.editMessageReplyMarkup({
                chat_id: query.message.chat.id,
                message_id: query.message.message_id,
                reply_markup: { inline_keyboard: [] },
            }).catch((err: Error) => console.warn("[WARN - botController.testMenu] editMessageReplyMarkup failed:", err.message));
            const fakeMsg = { ...query.message, from: query.from } as Message;

            // Test runs are long and never touch the session: detach them.
            this.detach("/test", (async () => {
                if (key === "all") {
                    for (const tc of Object.values(TEST_CASES)) {
                        await tc.run(this.api, this.config, localeService, this.postService, this.userService, this.paymentService, this.inputService, fakeMsg);
                    }
                } else {
                    const tc = TEST_CASES[key];
                    if (!tc) return;
                    await tc.run(this.api, this.config, localeService as LocaleService, this.postService, this.userService, this.paymentService, this.inputService, fakeMsg);
                }
            })());
            return;
        }

        if (route.action === "faq") {
            await this.faqService.handleCallback(query);
            return;
        }

        if (route.action === "approve" || route.action === "reject") {
            await this.moderationService.handleCallback(ctx, query);
            return;
        }

        if (route.action === "clearRejected") {
            await this.myPostsService.handleClearStatus(query, "rejected");
            return;
        }

        if (route.action === "clearSold") {
            await this.myPostsService.handleClearStatus(query, "sold");
            return;
        }

        if (route.action === "sold") {
            await this.myPostsService.handleSoldCallback(query);
            return;
        }

        if (route.action === "bump") {
            await this.myPostsService.handleBumpCallback(query);
            return;
        }

        if (route.action === "lowerPrice") {
            await this.myPostsService.handlePriceChangeCallback(query, ctx.getSession<UserSession>().data);
            return;
        }

        if (route.action === "rejectReason") {
            await this.moderationService.handleReasonCallback(ctx, query, route.arg);
            return;
        }

        if (route.action === "takeDown") {
            await this.takeDownService.handleCallback(query, route.arg);
            return;
        }

        if (route.action === "takeDownDelete") {
            await this.takeDownService.handleDeleteCallback(query, route.arg);
            return;
        }

        if (route.action === "capture") {
            // set_ask / set_never are the /myposts settings row; the capture parser rejects them.
            if (route.arg.startsWith("set_")) await this.myPostsService.handleAskToggle(query, route.arg);
            else await this.captureNotes.handleCallback(query, route.arg);
            return;
        }

        if (route.action === "catchup") {
            await this.catchupService.handleCallback(query, route.arg);
            return;
        }

        if (route.action === "listing") {
            await this.groupListings.handleListingCallback(query, route.arg);
            return;
        }

        if (route.action === "alerts") {
            await this.savedSearches.handleCallback(query, route.arg);
            return;
        }

        if (route.action === "lifecycle") {
            await this.lifecycle.handleCallback(query, route.arg);
            return;
        }

        if (route.action === "stalecheck") {
            await this.staleCheck.handleCallback(ctx, query, route.arg);
            return;
        }

        if (route.action === "ads") {
            await this.ads.handleCallback(query, route.arg, this.session.find(ctx)?.data);
            return;
        }

        if (route.action === "label") {
            await this.shadowAdminService.handleLabelCallback(query, route.arg);
            return;
        }

        if (route.action === "lang") {
            const lang = route.arg;
            await userRepository.updateUser(String(query.from.id), { preferredLocale: lang });
            this.api.answerCallbackQuery({ callback_query_id: query.id });
            // One pick per menu: drop the buttons so the menu can't keep switching (#97).
            if (query.message) {
                this.api.editMessageReplyMarkup({ chat_id: query.message.chat.id, message_id: query.message.message_id, reply_markup: { inline_keyboard: [] } })
                    .catch((err: Error) => console.warn("[WARN - botController.lang] editMessageReplyMarkup failed:", err.message));
            }
            // Confirm in the language the user just picked.
            this.api.sendMessage({ chat_id: query.message!.chat.id, text: localeService.t(lang, 'langUpdated', { lang: lang.toUpperCase() }) });
            return;
        }

        // --- Donation Callbacks ---
        if (route.action === "donate") {
            const action = route.arg;
            const chatId = query.message?.chat.id;
            if (!chatId) return;

            // Clear buttons
            this.api.editMessageReplyMarkup({
                chat_id: chatId,
                message_id: query.message?.message_id,
                reply_markup: { inline_keyboard: [] },
            }).catch((err: Error) => console.warn("[WARN - botController.donate] editMessageReplyMarkup failed:", err.message));
            this.api.answerCallbackQuery({ callback_query_id: query.id });

            if (action === "other") {
                const session = this.session.find(ctx);
                if (session) session.data.awaitingDonation = true;
                this.api.sendMessage({ chat_id: chatId, text: localeService.t(this.config.lang, 'donateEnterAmount') });
            } else {
                const amount = parseInt(action, 10);
                if (!isNaN(amount)) {
                    await this.paymentService.sendDonationInvoice(chatId, amount);
                }
            }
        }
    }

    /**
     * Only for genuinely long jobs that never touch the session (broadcast
     * loops, /test runs): a handler that calls expectReply must finish inside
     * the middleware chain, because the session is saved when the chain returns.
     */
    private detach(name: string, task: Promise<unknown>): void {
        task.catch((err) => console.error(`[ERROR - ${name}]`, err));
    }

    private captureOn(): boolean {
        return isCaptureOn(this.config);
    }

    lifecycleJobs(): SweeperJob[] {
        return [...this.lifecycle.jobs(), { name: "ads", everyMs: 60_000, run: () => this.ads.tick(new Date()) }];
    }

    registerRoutes(bot: Bot, botUsername: string): void {
        this.botUsername = botUsername;
        const isPrivate = (msg: Message) => msg.chat.type === "private";
        const cmd = (
            names: string | string[],
            handler: (msg: Message, args: string, ctx: Context) => unknown,
            { detached = false }: { detached?: boolean } = {}
        ): Middleware<Context> =>
            command(names, () => botUsername, async (ctx) => {
                const { name, args } = ctx.state.command as ParsedCommand;
                const run = async () => handler(ctx.message!, args, ctx);
                if (detached) this.detach(`/${name}`, run());
                else await run();
            });

        bot.use(ensureUserMiddleware(from => this.userService.ensureUser(from)));
        bot.use(this.session);

        // Global message handler for payments, reject-reason replies, group replies and the custom donation amount
        bot.use(async (ctx, next) => {
            const msg = ctx.message;
            if (!msg) return next();

            // 0. A person wrote in a sales-group topic: tips wait for that before the next one there (never blocks)
            await this.ads.noteActivity(msg).catch((err: Error) => console.error("[ERROR - ads.noteActivity]", err.message));

            // 1. Handle Successful Payment
            if (msg.successful_payment) {
                await this.paymentService.handleSuccessfulPayment(msg);
                return;
            }

            // 2. A moderator's reply to a reject-reason prompt (or a nudge to use Reply)
            if (await this.moderationService.handleRejectReply(ctx)) return;

            // 3. Handle Replies in the Approved Group (Buyer to Seller communication)
            // (in a real forum topic Telegram adds the topic's root message as reply_to_message: not a reply to a post;
            // outside one, message_thread_id is the reply-thread root = the replied-to post, so that IS a reply)
            if (msg.chat.id === this.config.approvedGroupId && msg.reply_to_message
                && !(msg.is_topic_message && msg.reply_to_message.message_id === msg.message_thread_id)) {
                await this.postService.handlePublicReply(msg);
                return;
            }

            // 4. Handle Custom Donation Amount
            const session = this.session.find(ctx);
            if (msg.from && session?.data.awaitingDonation && msg.text) {
                // Ignore commands so we don't block /cancel or /start
                if (msg.text.startsWith("/")) {
                    delete session.data.awaitingDonation;
                    return next();
                }
                // Try to parse amount
                const amount = parseInt(msg.text, 10);
                if (!isNaN(amount) && amount > 0) {
                    delete session.data.awaitingDonation; // Reset state
                    await this.paymentService.sendDonationInvoice(msg.chat.id, amount);
                } else {
                    await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'donateInvalidAmount') });
                }
                return;
            }

            // 5. Record sale-topic messages into capture windows (silent; never stops the chain)
            if (this.captureService.isSaleTopicMessage(msg)) {
                // one sale post must not get a capture note and a catch-up note: hold the offer while a window is open
                // or this message will open one (a sale-like text, or media alone); the sweeper delivers it once the window settles (releaseHeld)
                let holdOffer = false;
                if (this.captureOn()) {
                    const heldAt = new Date(); // before the capture row, so its lastAt is later
                    const text = msg.text ?? msg.caption ?? "";
                    holdOffer = await captureRepository.hasOpen(msg.chat.id, String(msg.from!.id)).catch(() => false)
                        || !text || classify(text, Boolean(msg.photo || msg.video)).tier !== "none";
                    await this.captureService.handleGroupMessage(msg);
                    if (holdOffer && this.config.captureMode === "optin") await memberRepository.holdCatchup(String(msg.from!.id), heldAt).catch(() => undefined);
                }
                // after capture, so a blocked or failed capture never stops the offer; the mode check lives in the service
                if (!holdOffer) await this.catchupService.onSaleTopicMessage(String(msg.from!.id), new Date());
            }

            return next();
        });

        bot.on("edited_message", async (ctx, next) => {
            const msg = ctx.editedMessage;
            if (msg && this.captureOn() && this.captureService.isSaleTopicMessage(msg)) {
                await this.captureService.handleEdit(msg);
            }
            // Existing group listings are kept in step in every captureMode.
            if (msg && msg.chat.id === this.config.approvedGroupId) await this.groupListings.handleEdit(msg);
            return next();
        });

        bot.use(cmd("start", (msg, args, ctx) => {
            if (!isPrivate(msg)) return;
            // The "Fix and resend" button on a reject notice deep-links here.
            if (args === "sell") return this.wizardService.handleSell(msg);
            if (args === MYPOSTS_PAYLOAD) return this.myPostsService.showPosts(msg);
            return this.HandleStart(msg, args, ctx);
        }));
        bot.use(cmd("newpost", (msg) => {
            if (!isPrivate(msg)) return;
            return this.wizardService.handleNewPost(msg);
        }));
        bot.use(cmd("cancel", async (msg, _args, ctx) => {
            if (isPrivate(msg)) {
                if (await this.myPostsService.cancelPriceCut(msg, ctx.getSession<UserSession>().data)) return;
                if (this.ads.cancel(ctx.getSession<UserSession>().data)) {
                    const locale = localeService.resolveUserLocale(await userRepository.findByUserId(String(msg.from!.id)));
                    await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, "adCancelled") });
                    return;
                }
                return this.wizardService.cancel(msg);
            }
            const forgotten = await this.moderationService.forgetPendingRejects(ctx);
            const locale = localeService.resolveUserLocale(await userRepository.findByUserId(String(msg.from!.id)));
            await this.api.sendMessage({
                chat_id: msg.chat.id,
                text: localeService.t(locale, forgotten > 0 ? 'cancelDone' : 'cancelNothing'),
                ...(msg.message_thread_id && Number(msg.message_thread_id) !== 1 ? { message_thread_id: msg.message_thread_id } : {}),
            });
        }));
        bot.use(cmd("myposts", (msg) => {
            if (!isPrivate(msg)) return;
            return this.myPostsService.showPosts(msg);
        }));
        bot.use(cmd("alerts", (msg, args, ctx) => {
            if (!isPrivate(msg)) return;
            return this.savedSearches.handleAlerts(msg, args, this.session.find(ctx)?.data);
        }));
        bot.use(cmd("help", (msg) => {
            if (!isPrivate(msg)) return;
            return this.showHelp(msg);
        }));
        bot.use(cmd("lang", (msg) => {
            if (!isPrivate(msg)) return;
            return this.handleLang(msg);
        }));
        if (this.config.enableFaq !== false) {
            bot.use(cmd("faq", (msg) => {
                if (!isPrivate(msg)) return;
                return this.faqService.handleFaq(msg);
            }));
        }
        bot.use(cmd("config", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleConfig(msg, args);
        }));
        bot.use(cmd("activeusers", (msg) => {
            if (!isPrivate(msg)) return;
            return this.handleActiveUsers(msg);
        }));
        bot.use(cmd("pending", async (msg) => {
            const isAuthorized = await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.MOD);
            if (!isAuthorized) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            return this.pendingService.handlePending(msg);
        }));
        bot.use(cmd("clearpending", async (msg) => {
            if (!isPrivate(msg)) return;
            const isAuthorized = await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.MOD);
            if (!isAuthorized) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            return this.pendingService.handleClearPending(msg);
        }));
        bot.use(cmd("label", async (msg, args) => {
            if (!isPrivate(msg)) return;
            if (!await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.ADMIN)) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            return this.shadowAdminService.handleLabel(msg, args);
        }));
        const catchupAdmin = async (msg: Message): Promise<boolean> => {
            if (await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.ADMIN)) return true;
            this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
            return false;
        };
        bot.use(cmd("catchup", async (msg, args) => {
            if (!isPrivate(msg) || !await catchupAdmin(msg)) return;
            return this.catchupService.handleCommand(msg, args);
        }));
        // The export file itself: a document with the caption `/catchup import`.
        bot.use(async (ctx, next) => {
            const msg = ctx.message;
            const parsed = msg?.document && msg.caption ? parseCommand(msg.caption, botUsername) : null;
            if (!msg || parsed?.name !== "catchup" || parsed.args.toLowerCase() !== "import" || !isPrivate(msg)) return next();
            if (await catchupAdmin(msg)) await this.catchupService.handleImportDocument(msg);
        });
        bot.use(cmd("stalecheck", async (msg, args, ctx) => {
            if (!isPrivate(msg)) return;
            if (!await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.ADMIN)) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            return this.staleCheck.handleCommand(ctx, msg, args);
        }));
        bot.use(cmd("newtip", (msg, _args, ctx) => {
            if (!isPrivate(msg)) return;
            return this.ads.handleNewTip(msg, ctx.getSession<UserSession>().data);
        }));
        bot.use(cmd("listtips", (msg) => {
            if (!isPrivate(msg)) return;
            return this.ads.handleListTips(msg);
        }));
        bot.use(cmd("stats", async (msg) => {
            if (!isPrivate(msg)) return;
            if (!await this.userService.hasAuthLevel(String(msg.from!.id), AuthLevel.MOD)) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            return this.shadowAdminService.handleStats(msg);
        }));
        bot.use(cmd("broadcast", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleBroadcast(msg, args);
        }));
        // The sending loop is long and never touches the session.
        bot.use(cmd("broadcastusers", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.handleBroadcastUsers(msg, args);
        }, { detached: true }));
        bot.use(cmd("promote", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handlePromote(msg, args);
        }));
        bot.use(cmd("demote", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleDemote(msg, args);
        }));
        bot.use(cmd("verify", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleVerify(msg, args, true);
        }));
        bot.use(cmd("unverify", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleVerify(msg, args, false);
        }));
        bot.use(cmd("auth", (msg, args) => {
            if (!isPrivate(msg)) return;
            return this.adminService.handleAuth(msg, args);
        }));
        bot.use(cmd("test", async (msg) => {
            if (!isPrivate(msg)) return;
            const user: User | null = await userRepository.findByUserId(String(msg.from!.id));
            const authLevel = user?.authLevel ?? AuthLevel.USER;
            if (authLevel < AuthLevel.ADMIN) {
                this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(this.config.lang, 'notAdmin') });
                return;
            }
            const buttons = Object.entries(TEST_CASES).map(([key, tc]) => ([
                { text: tc.label, callback_data: `test_${key}` },
            ]));
            buttons.push([{ text: "🚀 Run All", callback_data: "test_all" }]);
            this.api.sendMessage({
                chat_id: msg.chat.id,
                text: "Select a test case:",
                message_thread_id: msg.message_thread_id,
                reply_markup: { inline_keyboard: buttons },
            });
        }));
        bot.use(cmd("donate", (msg) => {
            if (!isPrivate(msg)) return;
            return this.handleDonate(msg);
        }));

        // After the commands: the answer to a saved search's one-reply fix, else the user's wizard step.
        bot.use(async (ctx, next) => {
            const msg = ctx.message;
            if (msg && isPrivate(msg) && await this.myPostsService.handlePriceReply(msg, this.session.find(ctx)?.data)) return;
            if (msg && isPrivate(msg) && await this.savedSearches.handleFixReply(msg, this.session.find(ctx)?.data)) return;
            if (msg && isPrivate(msg) && await this.ads.handleText(msg, this.session.find(ctx)?.data)) return;
            return next();
        });
        bot.use(async (ctx, next) => {
            const msg = ctx.message;
            if (msg && isPrivate(msg) && await this.wizardService.handleMessage(msg)) return;
            return next();
        });

        // --- Payment Events ---
        bot.on("pre_checkout_query", async (ctx) => {
            if ("pre_checkout_query" in ctx.update) {
                await this.paymentService.handlePreCheckout(ctx.update.pre_checkout_query);
            }
        });

        bot.on("callback_query", async (ctx, next) => {
            const query = ctx.callbackQuery!;
            // Wizard and Skip buttons are validated against persisted state, not routed by prefix.
            if (await this.wizardService.handleCallback(query)) return;
            if (await this.moderationService.handleSkip(ctx)) return;
            const route = query.data ? routeCallback(query.data) : null;
            if (!route) return next();
            await this.dispatchCallback(ctx, query, route);
        });

        // Last: wizard/prompt buttons nobody handled belong to a flow that is gone.
        bot.use(staleButtonCatchAll(async (ctx) => {
            const user: User | null = ctx.from ? await userRepository.findByUserId(String(ctx.from.id)) : null;
            return localeService.t(localeService.resolveUserLocale(user), "staleButton");
        }));
    }
}
