import assert from "assert";
import * as fs from "fs";
import * as path from "path";
import type { Api } from "node-telegram-bot-api";
import { AuthLevel } from "../types";
import type { BotConfig, MediaItem } from "../types";
import type { BroadcastReport } from "../services/broadcastUsersService";
import { PostService } from "../services/postService";
import type { PostData } from "../services/postService";
import { localeService } from "../services/localeService";
import { buildHelpMessage, buildBroadcastReportMessage, entitiesToRichText } from "../services/richMessages";
import { buildFaqWidget, markRtl } from "../services/faqWidget";
import { deflateSync } from "zlib";

// Rich messages are built with RichMessageBuilder, but their wire JSON must stay
// byte-identical to what the hand-built versions produced: posts already in Telegram
// and new ones have to look the same. The GOLDEN functions below are a verbatim COPY
// of those hand-built versions (loose objects, one cast at the boundary); every output
// of the builder-based code is compared to them across a matrix. Do not "modernise"
// the golden copies: they are the reference.

const configPath = path.join(process.cwd(), "config.json");
const baseConfig: BotConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));

type Opts = { sold?: boolean; showCta?: boolean; previewLabel?: string; link?: { label: string; url: string } };

function goldenPost(config: BotConfig, data: PostData, opts: Opts = {}): unknown {
    const lang = config.lang;
    const formatUserMentionRich = (userId: number, username?: string, firstName?: string): unknown =>
        username
            ? `@${username}`
            : { type: "text_mention", text: firstName || "User", user: { id: userId, is_bot: false, first_name: firstName || "User" } };

    const bold = (text: unknown) => ({ type: "bold", text });
    const para = (text: unknown) => ({ type: "paragraph", text });
    const item = (text: unknown) => ({ blocks: [para(text)] });

    const titleText = opts.sold ? { type: "strikethrough", text: data.title } : data.title;

    const blocks: unknown[] = [
        ...(opts.previewLabel ? [para(opts.previewLabel)] : []),
        { type: "heading", text: titleText, size: 2 },
        { type: "blockquote", blocks: [para(data.description)] },
        { type: "divider" },
        {
            type: "list",
            items: [
                item(["💰 ", bold(data.price)]),
                item(`📍 ${data.location}`),
                item(["👤 ", formatUserMentionRich(data.userId, data.username, data.firstName)]),
            ],
        },
    ];

    const mediaBlocks = data.media.map((m) =>
        m.type === "video"
            ? { type: "video", video: { type: "video", media: m.fileId } }
            : { type: "photo", photo: { type: "photo", media: m.fileId } }
    );

    if (mediaBlocks.length === 1) {
        blocks.push(mediaBlocks[0]);
    } else if (mediaBlocks.length > 1) {
        const layout = config.mediaLayout ?? "slideshow";
        blocks.push({ type: layout, blocks: mediaBlocks });
    }

    if (opts.link) {
        blocks.push({ type: "footer", text: { type: "url", text: opts.link.label, url: opts.link.url } });
    }

    const footer = opts.sold
        ? localeService.t(lang, "soldTag")
        : opts.showCta ? localeService.t(lang, "contactSellerCta") : null;
    if (footer) {
        blocks.push({ type: "footer", text: footer });
    }

    return { blocks };
}

function goldenHelp(t: (key: string) => string, authLevel: AuthLevel, config: { enableFaq?: boolean; donationsEnabled?: boolean; buyerMatches?: string }): unknown {
    const heading = (key: string, size: number) => ({ type: "heading", text: t(key).replace(/<\/?b>/g, ""), size });
    const cmd = (key: string) => {
        const line = t(key);
        const i = line.indexOf(" - ");
        const text = i === -1 ? line : [{ type: "bold", text: line.slice(0, i) }, line.slice(i)];
        return { blocks: [{ type: "paragraph", text }] };
    };

    const generalCmds = ["helpStart", "helpNewPost", "helpCancel", "helpMyPosts", "helpLang", "helpHelp"];
    if (config.enableFaq !== false) generalCmds.push("helpFaq");
    if (config.donationsEnabled !== false) generalCmds.push("helpDonate");
    if (config.buyerMatches === "on") generalCmds.push("helpAlerts");

    const blocks: unknown[] = [
        heading("helpTitle", 2),
        { type: "list", items: generalCmds.map(cmd) },
    ];

    if (authLevel >= AuthLevel.MOD) {
        blocks.push(
            { type: "divider" },
            heading("helpModSection", 3),
            { type: "list", items: ["helpPending", "helpClearPending", "helpAuth", "helpStats", "helpVerify", "helpUnverify", "helpNewTip", "helpListTips"].map(cmd) },
        );
    }

    if (authLevel >= AuthLevel.ADMIN) {
        blocks.push(
            { type: "divider" },
            heading("helpAdminSection", 3),
            { type: "list", items: ["helpConfig", "helpActiveUsers", "helpPromote", "helpDemote", "helpBroadcastTopic", "helpBroadcastUsers", "helpTest", "helpLabel", "helpStalecheck", "helpCatchup"].map(cmd) },
        );
    }

    return { blocks };
}

function goldenReport(
    t: (key: string, params?: Record<string, string | number | boolean>) => string,
    report: BroadcastReport,
    mentionById: Map<string, string>
): unknown {
    const blocks: unknown[] = [
        { type: "heading", text: t("broadcastUsersReportTitle"), size: 2 },
        { type: "paragraph", text: t("broadcastUsersReport", { sent: report.sent, failed: report.failures.length, total: report.total }) },
    ];

    if (report.failures.length > 0) {
        const limit = 30; // truncateFailures' default
        const shown = report.failures.slice(0, limit);
        const remainder = Math.max(0, report.failures.length - limit);
        blocks.push(
            { type: "divider" },
            {
                type: "list",
                items: shown.map(f => ({
                    blocks: [{ type: "paragraph", text: `• ${mentionById.get(f.userId) ?? "N/A"} (${f.userId}) — ${f.reason}` }],
                })),
            },
        );

        if (remainder > 0) {
            blocks.push({ type: "paragraph", text: t("broadcastUsersMore", { n: remainder }) });
        }
    }

    return { blocks };
}

// deepStrictEqual ignores key order; the wire string must match too.
function assertSame(actual: unknown, expected: unknown, label: string): void {
    assert.deepStrictEqual(actual, expected, `${label}: structure differs`);
    assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected), `${label}: JSON differs`);
}

const photo = (n: number): MediaItem => ({ fileId: `photo-${n}`, type: "photo" });
const video = (n: number): MediaItem => ({ fileId: `video-${n}`, type: "video" });

function checkPosts(): number {
    const mediaMatrix: Record<string, MediaItem[]> = {
        "0 photos": [],
        "1 photo": [photo(1)],
        "3 photos": [photo(1), photo(2), photo(3)],
        "1 video": [video(1)],
        "1 video + 2 photos": [video(1), photo(1), photo(2)],
    };
    const linkOpts = [undefined, { label: "Review", url: "https://t.me/c/123/456" }];
    const users: { username?: string; firstName: string }[] = [
        { username: "seller_name", firstName: "Sam" },
        { firstName: "Sam" },
        { firstName: "" },
    ];

    let cases = 0;
    for (const [mediaName, media] of Object.entries(mediaMatrix)) {
        for (const mediaLayout of ["slideshow", "collage"] as const) {
            const config: BotConfig = { ...baseConfig, mediaLayout };
            const service = new PostService({} as unknown as Api, config);
            for (const sold of [false, true]) {
                for (const showCta of [false, true]) {
                    for (const previewLabel of [undefined, "Preview"]) {
                        for (const link of linkOpts) {
                            for (const user of users) {
                                const data: PostData = {
                                    title: "Item <b>&</b>",
                                    description: "Line 1\nLine 2",
                                    price: "100 ₪",
                                    location: "Tel Aviv",
                                    media,
                                    userId: 42,
                                    ...user,
                                };
                                const opts: Opts = { sold, showCta, previewLabel, link };
                                assertSame(
                                    service.formatPostRichMessage(data, opts),
                                    goldenPost(config, data, opts),
                                    `post [${mediaName}, ${mediaLayout}, ${JSON.stringify(opts)}, ${JSON.stringify(user)}]`
                                );
                                cases++;
                            }
                        }
                    }
                }
            }
        }
    }

    // No opts at all, and an unset mediaLayout (the old code defaulted it to slideshow).
    const noLayout: BotConfig = { ...baseConfig };
    delete noLayout.mediaLayout;
    const service = new PostService({} as unknown as Api, noLayout);
    const data: PostData = { title: "T", description: "D", price: "1", location: "L", media: [photo(1), video(2)], userId: 1, firstName: "A" };
    assertSame(service.formatPostRichMessage(data), goldenPost(noLayout, data), "post [defaults]");
    return cases + 1;
}

function checkHelp(): number {
    let cases = 0;
    const flags = [undefined, true, false];
    for (const lang of localeService.availableLocales) {
        const t = (key: string) => localeService.t(lang, key);
        for (const level of [AuthLevel.USER, AuthLevel.MOD, AuthLevel.ADMIN]) {
            for (const enableFaq of flags) {
                for (const donationsEnabled of flags) {
                    for (const buyerMatches of [undefined, "shadow", "on"]) {
                        const cfg = { enableFaq, donationsEnabled, buyerMatches };
                        assertSame(buildHelpMessage(t, level, cfg), goldenHelp(t, level, cfg), `help [${lang}, level ${level}, ${JSON.stringify(cfg)}]`);
                        cases++;
                    }
                }
            }
        }
    }

    // Synthetic strings: <b> tags in titles are stripped, a line without " - " stays a bare string.
    const fake = (key: string) => {
        if (key === "helpTitle" || key.endsWith("Section")) return `<b>${key}</b>`;
        return key.length % 2 ? `/${key} - text` : "no dash here";
    };
    for (const level of [AuthLevel.USER, AuthLevel.MOD, AuthLevel.ADMIN]) {
        assertSame(buildHelpMessage(fake, level, {}), goldenHelp(fake, level, {}), `help [synthetic, level ${level}]`);
        cases++;
    }
    return cases;
}

function checkReport(): number {
    const failure = (n: number) => ({ userId: String(1000 + n), reason: n % 2 ? "blocked the bot" : "hasn't started the bot" });
    const reports: Record<string, BroadcastReport> = {
        "no failures": { total: 5, sent: 5, failures: [] },
        "two failures": { total: 5, sent: 3, failures: [failure(0), failure(1)] },
        "exactly the limit": { total: 40, sent: 10, failures: Array.from({ length: 30 }, (_, i) => failure(i)) },
        "over the limit": { total: 80, sent: 10, failures: Array.from({ length: 45 }, (_, i) => failure(i)) },
    };
    const mentions = new Map([["1000", "@first"], ["1001", "N/A"], ["1002", "@third"]]);

    let cases = 0;
    for (const lang of localeService.availableLocales) {
        const t = (key: string, params?: Record<string, string | number | boolean>) => localeService.t(lang, key, params);
        for (const [name, report] of Object.entries(reports)) {
            assertSame(buildBroadcastReportMessage(t, report, mentions), goldenReport(t, report, mentions), `report [${lang}, ${name}]`);
            cases++;
        }
    }
    return cases;
}

// entitiesToRichText: expected RichText written by hand. Offsets are UTF-16 code units
// (an emoji is 2, a Hebrew letter 1).
function checkEntities(): number {
    const e = (type: string, offset: number, length: number, extra: Record<string, unknown> = {}) => ({ type, offset, length, ...extra });
    const user = { id: 5, is_bot: false, first_name: "Dana" };
    const cases: [string, string, ReturnType<typeof e>[] | undefined, unknown][] = [
        ["no entities", "plain text", undefined, "plain text"],
        ["empty entities", "plain text", [], "plain text"],
        ["only plain-mapped types", "a @b #c https://x.test", [e("mention", 2, 2), e("hashtag", 5, 2), e("url", 8, 14), e("blockquote", 0, 4)], "a @b #c https://x.test"],
        ["spoiler", "ab secret cd", [e("spoiler", 3, 6)], ["ab ", { type: "spoiler", text: "secret" }, " cd"]],
        ["bold at the start", "bold rest", [e("bold", 0, 4)], [{ type: "bold", text: "bold" }, " rest"]],
        ["whole text", "abc", [e("italic", 0, 3)], [{ type: "italic", text: "abc" }]],
        ["pre becomes code", "x = 1", [e("pre", 0, 5, { language: "ts" })], [{ type: "code", text: "x = 1" }]],
        ["text_link", "see the shop", [e("text_link", 4, 8, { url: "https://x.test" })], ["see ", { type: "url", text: "the shop", url: "https://x.test" }]],
        ["text_link without url is plain", "see the shop", [e("text_link", 4, 8)], "see the shop"],
        ["text_mention", "hi Dana", [e("text_mention", 3, 4, { user })], ["hi ", { type: "text_mention", text: "Dana", user }]],
        ["custom_emoji is a leaf", "x\u{1F525}y", [e("custom_emoji", 1, 2, { custom_emoji_id: "999" })], ["x", { type: "custom_emoji", custom_emoji_id: "999", alternative_text: "\u{1F525}" }, "y"]],
        ["bold nested in a link", "see the shop now", [e("text_link", 4, 8, { url: "https://x.test" }), e("bold", 8, 4)],
            ["see ", { type: "url", text: ["the ", { type: "bold", text: "shop" }], url: "https://x.test" }, " now"]],
        ["nesting does not depend on input order", "see the shop now", [e("bold", 8, 4), e("text_link", 4, 8, { url: "https://x.test" })],
            ["see ", { type: "url", text: ["the ", { type: "bold", text: "shop" }], url: "https://x.test" }, " now"]],
        ["same range: first entity is the outer one", "abc", [e("bold", 0, 3), e("italic", 0, 3)], [{ type: "bold", text: { type: "italic", text: "abc" } }]],
        ["Hebrew after an emoji", "\u{1F600} שלום עולם", [e("bold", 3, 4), e("italic", 8, 4)],
            ["\u{1F600} ", { type: "bold", text: "שלום" }, " ", { type: "italic", text: "עולם" }]],
        ["adjacent pair", "ab", [e("bold", 0, 1), e("italic", 1, 1)], [{ type: "bold", text: "a" }, { type: "italic", text: "b" }]],
        ["overlapping pair is split at the boundary", "0123456789", [e("bold", 0, 5), e("italic", 3, 5)],
            [{ type: "bold", text: ["012", { type: "italic", text: "34" }] }, { type: "italic", text: "567" }, "89"]],
        ["contained then trailing overlap", "0123456789", [e("bold", 0, 10), e("italic", 2, 3), e("spoiler", 4, 4)],
            [{ type: "bold", text: ["01", { type: "italic", text: ["23", { type: "spoiler", text: "4" }] }, { type: "spoiler", text: "567" }, "89"] }]],
        ["out-of-range and empty entities are ignored", "abc", [e("bold", 2, 5), e("bold", -1, 2), e("bold", 1, 0)], "abc"],
        ["a cut inside an emoji is ignored", "a\u{1F600}b", [e("bold", 2, 1), e("italic", 0, 2)], "a\u{1F600}b"],
    ];

    for (const [name, text, entities, expected] of cases) {
        assertSame(entitiesToRichText(text, entities), expected, `entities [${name}]`);
    }

    // In a post: the description paragraph inside the blockquote carries the RichText;
    // everything else is the unchanged golden output.
    const service = new PostService({} as unknown as Api, { ...baseConfig });
    const data: PostData = { title: "T", description: "ab secret cd", descriptionEntities: [e("spoiler", 3, 6)], price: "1", location: "L", media: [], userId: 1, firstName: "A" };
    const golden = goldenPost(baseConfig, { ...data, descriptionEntities: undefined }) as { blocks: { type: string; blocks?: { type: string; text: unknown }[] }[] };
    golden.blocks.find(b => b.type === "blockquote")!.blocks![0].text = ["ab ", { type: "spoiler", text: "secret" }, " cd"];
    assertSame(service.formatPostRichMessage(data), golden, "post with a spoiler description");
    return cases.length + 1;
}

function goldenPostWithTrust(config: BotConfig, data: PostData, opts: Opts, trustLine: string): unknown {
    const golden = goldenPost(config, data, opts) as { blocks: { type: string; items?: unknown[] }[] };
    const list = golden.blocks.find(b => b.type === "list")!;
    list.items!.splice(3, 0, { blocks: [{ type: "paragraph", text: trustLine }] });
    return golden;
}

function checkPostsWithTrust(): number {
    const trustLine = "🤝 3 sales · in the market since November 2026";
    const service = new PostService({} as unknown as Api, baseConfig);
    let cases = 0;
    for (const media of [[], [photo(1)], [photo(1), photo(2), photo(3)]]) {
        for (const user of [{ username: "seller_name", firstName: "Sam" }, { firstName: "Sam" }]) {
            const data: PostData = { title: "T", description: "D", price: "1", location: "L", media, userId: 42, ...user };
            const opts: Opts = { sold: false, showCta: true };
            assertSame(service.formatPostRichMessage(data, { ...opts, trustLine }), goldenPostWithTrust(baseConfig, data, opts, trustLine), `post+trust [${media.length}, ${JSON.stringify(user)}]`);
            assertSame(service.formatPostRichMessage(data, { ...opts, trustLine: undefined }), goldenPost(baseConfig, data, opts), "post [trustLine undefined]");
            cases += 2;
        }
    }
    return cases;
}

// Meeting point, empty location and empty description (new behaviour; the matrix above has none of them).
function checkMeetup(): number {
    const service = new PostService({} as unknown as Api, { ...baseConfig, lang: "en" });
    const place = localeService.t("en", "meetupPlace");
    const base: PostData = { title: "T", description: "D", price: "1", location: "L", media: [], userId: 1, firstName: "A" };
    const items = (d: PostData) => {
        const msg = service.formatPostRichMessage(d) as unknown as { blocks: { type: string; items?: { blocks: { text: unknown }[] }[] }[] };
        return msg.blocks.find(b => b.type === "list")!.items!.map(i => i.blocks[0].text);
    };
    const pins = (d: PostData) => items(d).filter(x => typeof x === "string" && x.startsWith("📍"));
    assert.deepStrictEqual(pins({ ...base, meetup: true, location: "Haifa" }), [`📍 Haifa · ${place}`]);
    assert.deepStrictEqual(pins({ ...base, meetup: true, location: "בית דגן" }), ["📍 בית דגן"]);
    assert.deepStrictEqual(pins({ ...base, meetup: true, location: "" }), [`📍 ${place}`]);
    assert.deepStrictEqual(pins({ ...base, meetup: true, location: place }), [`📍 ${place}`]);
    assert.deepStrictEqual(pins({ ...base, location: "" }), []);
    assert.deepStrictEqual(pins({ ...base, meetup: false, location: "Haifa" }), ["📍 Haifa"]);
    const bare = service.formatPostRichMessage({ ...base, description: "" }) as unknown as { blocks: { type: string }[] };
    assert.ok(!bare.blocks.some(b => b.type === "blockquote"), "no blockquote without a description");
    assert.ok(bare.blocks.some(b => b.type === "heading") && bare.blocks.some(b => b.type === "list"));
    // with a bot name the meeting point's words are the link; nothing else in the line is
    const linked = new PostService({} as unknown as Api, { ...baseConfig, lang: "en" }, () => "bot");
    const url = "https://t.me/bot?start=faq_1";
    const line = (d: PostData) => (linked.formatPostRichMessage(d) as unknown as { blocks: { type: string; items?: { blocks: { text: unknown }[] }[] }[] }).blocks.find(b => b.type === "list")!.items![1].blocks[0].text;
    assert.deepStrictEqual(line({ ...base, meetup: true, location: "Haifa" }), ["📍 Haifa · ", { type: "url", text: place, url }]);
    assert.deepStrictEqual(line({ ...base, meetup: true, location: "בית דגן" }), ["📍 ", { type: "url", text: "בית דגן", url }]);
    assert.deepStrictEqual(line({ ...base, meetup: true, location: "" }), ["📍 ", { type: "url", text: place, url }]);
    assert.strictEqual(line({ ...base, location: "Haifa" }), "📍 Haifa");
    return 11;
}

// Tier layouts (V, G4, X2): goldens live in tierLayouts.golden.json. Regenerate with UPDATE_GOLDEN=1 and review the diff.
function checkTierLayouts(): number {
    const goldenPath = path.join(__dirname, "tierLayouts.golden.json");
    const service = new PostService({} as unknown as Api, { ...baseConfig, lang: "he" }, () => "bot");
    const data: PostData = {
        title: "Hello Kitty 1911 GBB", description: "מצב מצוין, ירה כמה מחסניות בלבד.\nכולל 2 מחסניות.", price: "1,200 ₪",
        location: "מרכז", meetup: true, media: [photo(1), photo(2), photo(3)], userId: 7, username: "SM_26", firstName: "SM",
    };
    const stats = { sold: 12, since: "נובמבר 2026" };
    const built: Record<string, unknown> = {};
    for (const tier of ["top", "verified", "both"] as const) {
        for (const sold of [false, true]) built[`${tier}${sold ? "-sold" : ""}`] = service.formatPostRichMessage(data, { tier, stats, sold });
        built[`${tier}-nouser`] = service.formatPostRichMessage({ ...data, username: undefined }, { tier, stats });
        built[`${tier}-cut`] = service.formatPostRichMessage({ ...data, previousPrice: "1,400 ₪" }, { tier, stats });
    }
    if (process.env.UPDATE_GOLDEN) fs.writeFileSync(goldenPath, JSON.stringify(built, null, 2) + "\n");
    const golden = JSON.parse(fs.readFileSync(goldenPath, "utf-8")) as Record<string, unknown>;
    assert.deepStrictEqual(Object.keys(golden).sort(), Object.keys(built).sort(), "tier golden keys");
    for (const [name, msg] of Object.entries(built)) assert.strictEqual(JSON.stringify(msg), JSON.stringify(golden[name]), `tier layout [${name}]`);

    type B = { type: string; text?: unknown; buttons?: unknown[] };
    const blocks = (m: unknown) => (m as { blocks: B[] }).blocks;
    for (const [name, msg] of Object.entries(built)) {
        const s = JSON.stringify(msg);
        if (name.endsWith("-cut")) { // a price cut: old price struck through, an arrow, the new price
            assert.ok(s.includes("strikethrough") && s.includes("1,400 ₪") && s.includes(" → ") && s.includes("1,200 ₪"), `${name}: 1,400 ₪ → 1,200 ₪`);
            continue;
        }
        assert.ok(!s.includes("נקודת מפגש"), `${name}: no meeting-point wording`);
        assert.ok(blocks(msg).some(b => b.type === "slideshow"), `${name}: slideshow of all photos`);
        assert.ok(blocks(msg).some(b => b.type === "details"), `${name}: foldable description`);
        assert.ok(!blocks(msg).some(b => b.type === "blockquote"), `${name}: no quote`);
        assert.ok(s.includes("start=faq_1"), `${name}: location words link to the FAQ`);
        assert.strictEqual(s.includes("https://t.me/SM_26"), !name.includes("sold") && !name.includes("nouser") && !name.startsWith("top"), `${name}: contact button only when open, with a username, not on top`);
        assert.strictEqual(s.includes("strikethrough"), name.includes("sold"), `${name}: struck through only when sold`);
        assert.strictEqual(s.includes("🔴"), name.includes("sold"), `${name}: sold line`);
    }
    assert.ok(JSON.stringify(built.both).includes("⭐"), "both has the banner");
    assert.ok(!JSON.stringify(built.verified).includes("⭐"), "verified has no banner");
    assert.ok(JSON.stringify(built.both).includes("12") && JSON.stringify(built.both).includes("נובמבר 2026"), "both shows seller stats");
    // regular layout and sold cards ignore previousPrice
    assert.strictEqual(JSON.stringify(service.formatPostRichMessage({ ...data, previousPrice: "1,400 ₪" })), JSON.stringify(service.formatPostRichMessage(data)), "regular layout ignores previousPrice");
    assert.ok(!JSON.stringify(service.formatPostRichMessage({ ...data, previousPrice: "1,400 ₪" }, { tier: "both", stats, sold: true })).includes("1,400 ₪"), "a sold card does not show the old price");
    // a plain regular call is still the old layout
    assert.strictEqual(JSON.stringify(service.formatPostRichMessage(data, { tier: "regular" })), JSON.stringify(service.formatPostRichMessage(data)), "tier regular = today's layout");
    return Object.keys(built).length;
}

// The /faq widget: every locale fits Telegram's limits, the topic picks the open tab, RTL brackets are marked.
function checkFaqWidget(): number {
    const locales = ["en", "he", "ru"];
    for (const l of locales) {
        const html = buildFaqWidget(localeService.getFaqs(l), localeService.t(l, "helpFaq"), l === "he");
        assert.ok(Buffer.byteLength(html, "utf8") <= 32768, `${l}: widget HTML over 32768 bytes`);
        const z = deflateSync(Buffer.from(html, "utf8"), { level: 9 }).length;
        assert.ok(z <= 4096, `${l}: widget is ${z} bytes compressed, over Telegram's 4096`);
        assert.ok(html.includes(`<button data-i="0" class="on">`), `${l}: first topic open by default`);
        assert.ok(html.includes(`>Waze ↗</a>`) && html.includes(`>Google Maps ↗</a>`), `${l}: meeting-point map links`);
    }
    const second = buildFaqWidget(localeService.getFaqs("en"), "FAQ", false, "2.1");
    assert.ok(second.includes(`<button data-i="1" class="on">`) && !second.includes(`<button data-i="0" class="on">`), "openTopic opens its top-level tab");
    assert.strictEqual(markRtl("a (b) [c]"), "a \u200F(\u200Fb\u200F)\u200F \u200F[\u200Fc\u200F]\u200F");
    assert.strictEqual(markRtl("\u05D2\u05D9\u05DC 13. \u05E2\u05D3 18: \u05DE\u05D7\u05D9\u05E8 1,400 \u05D0\u05D5 14.5, \u05E1\u05D5\u05E3 500."), "\u05D2\u05D9\u05DC 13.\u200F \u05E2\u05D3 18:\u200F \u05DE\u05D7\u05D9\u05E8 1,400 \u05D0\u05D5 14.5,\u200F \u05E1\u05D5\u05E3 500.\u200F",
        "punctuation after a number is marked, decimals and thousands are not");
    const he = buildFaqWidget(localeService.getFaqs("he"), "x", true);
    const age = localeService.getFaqs("he")["1.1.1"];
    assert.ok(age.includes("(") && age.includes("13.") && he.includes(markRtl(age)), "he: the answer text is drawn with its right-to-left marks");
    assert.ok(!buildFaqWidget({ "1": "a (b)" }, "x", false).includes("\u200F"), "ltr text is left alone");
    assert.ok(he.includes(`data-n="052-555-6635">\uD83D\uDCCB 052-555-6635</button><a class="l" href="https://wa.me/972525556635">WhatsApp \u2197</a>`), "he: a mobile number gets copy + WhatsApp");
    const land = buildFaqWidget({ "1": "a", "1.1": "b", "1.1.1": "call 03-123-4567 or +972 52 721 1716, age 13 or 18" }, "x", false);
    assert.ok(land.includes(`data-n="03-123-4567">`) && !land.includes("wa.me/97231234567"), "a landline gets copy only");
    assert.ok(land.includes(`href="https://wa.me/972527211716"`) && !land.includes(`data-n="13"`), "+972 mobile gets WhatsApp; short numbers are left alone");
    assert.ok(buildFaqWidget({ "1": "<b>&\"" }, "x", false).includes("&lt;b&gt;&amp;&quot;"), "text is escaped");
    return locales.length;
}

function run() {
    console.log("[INFO] Checking rich message wire JSON against the hand-built reference...");
    const posts = checkPosts();
    const trusted = checkPostsWithTrust();
    const help = checkHelp();
    const reports = checkReport();
    const entities = checkEntities();
    const meetup = checkMeetup();
    console.log(`[SUCCESS] FAQ widget fits and opens the right topic in ${checkFaqWidget()} locales.`);
    console.log(`[SUCCESS] ${checkTierLayouts()} tier layout goldens.`);
    console.log(`[SUCCESS] ${meetup} meetup / empty-field cases.`);
    console.log(`[SUCCESS] Rich messages identical to the reference (${posts} post, ${trusted} trust-line, ${help} help, ${reports} report cases; ${entities} entity cases).`);
}

run();
