import assert from "assert";
import mongoose from "mongoose";
import Ad from "../models/Ad";
import TipActivity from "../models/TipActivity";
import adRepository from "../repositories/adRepository";
import { buildAdMessage, isDue, isQuiet, parseAdExport, parseAdText } from "../services/adsCore";

let failed = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
    try {
        await fn();
    } catch (err) {
        failed++;
        console.error(`[FAIL] ${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
}

const EXPORT = [
    "[12/12/2026 21:16] Man With No Name: Q1?",
    "A1 line",
    "[12/12/2026 21:18] Man With No Name: Q2?",
    "0.20g: light",
    "0.28g: heavy",
    "[12/12/2026 21:18] Man With No Name: Q3?",
    "A3",
].join("\n");

async function pure(): Promise<void> {
    await check("the Telegram copy prefix is stripped", () => {
        assert.deepStrictEqual(parseAdText("[12/12/2026 21:16] Man With No Name: Q?\nA1\nA2"), { question: "Q?", answer: "A1\nA2" });
        assert.deepStrictEqual(parseAdText("  Q?  \n\n A  "), { question: "Q?", answer: "A" });
    });
    await check("a single line is refused", () => {
        assert.strictEqual(parseAdText("Q only"), null);
        assert.strictEqual(parseAdText("Q\n   "), null);
        assert.strictEqual(parseAdText(""), null);
    });
    await check("an export splits at each prefix", () => {
        const items = parseAdExport(EXPORT);
        assert.strictEqual(items.length, 3);
        assert.deepStrictEqual(items[1], { question: "Q2?", answer: "0.20g: light\n0.28g: heavy" });
    });
    await check("quiet hours across midnight, Israel time (UTC+2 in December)", () => {
        const r = "22:30-08:00";
        assert.strictEqual(isQuiet(new Date("2026-12-12T20:29:00Z"), r), false); // 22:29
        assert.strictEqual(isQuiet(new Date("2026-12-12T20:30:00Z"), r), true);  // 22:30
        assert.strictEqual(isQuiet(new Date("2026-12-13T05:59:00Z"), r), true);  // 07:59
        assert.strictEqual(isQuiet(new Date("2026-12-13T06:00:00Z"), r), false); // 08:00
        assert.strictEqual(isQuiet(new Date("2026-12-12T20:30:00Z"), ""), false);
        assert.strictEqual(isQuiet(new Date("2026-12-12T20:30:00Z"), undefined), false);
        assert.strictEqual(isQuiet(new Date("2026-12-12T10:00:00Z"), "12:00-13:00"), true); // same-day range
    });
    await check("due after the interval, never when off", () => {
        const now = new Date("2026-12-12T12:00:00Z");
        const ago = (min: number) => new Date(now.getTime() - min * 60_000);
        assert.strictEqual(isDue(null, 1, now), true);
        assert.strictEqual(isDue(ago(29), 0.5, now), false);
        assert.strictEqual(isDue(ago(30), 0.5, now), true);
        assert.strictEqual(isDue(null, null, now), false);
        assert.strictEqual(isDue(null, 0, now), false);
        assert.strictEqual(isDue(null, undefined, now), false);
    });
    await check("the tip layout (preview 1א)", () => {
        const msg = buildAdMessage({ question: "Q?", answer: "intro\n18:1 (x): y" }, "bot", "badge", " · footer");
        const blocks = msg.blocks ?? [];
        const json = JSON.stringify(blocks);
        assert.strictEqual(blocks[0].type, "buttons");
        assert.ok(json.includes('"style":"danger"') && json.includes('"url":"https://t.me/bot?start=faq"'), "red badge to the FAQ");
        assert.ok(blocks.some(b => b.type === "heading" && JSON.stringify(b).includes("Q?")), "question heading");
        assert.ok(json.includes('"type":"marked"'), "label highlighted");
        const long = JSON.stringify(buildAdMessage({ question: "Q", answer: "Open Bolt (common in most HPA engines like PolarStar Jack): rest" }, "bot", "b", "f").blocks);
        assert.ok(long.includes('{"type":"marked","text":{"type":"bold","text":"Open Bolt"}}," (common in most HPA engines like PolarStar Jack): rest"'),
            "a long label highlights the words before its parenthesis, the rest plain");
        const prose = JSON.stringify(buildAdMessage({ question: "Q", answer: "a long sentence that only later says something: like this" }, "bot", "b", "f").blocks);
        assert.ok(!prose.includes('"marked"'), "a long label without a parenthesis is plain");
        assert.ok(json.includes('"hashtag":"טיפ"'), "hashtag footer");
        assert.strictEqual(msg.is_rtl, undefined, "no Hebrew: left-to-right");
        const he = buildAdMessage({ question: "מהו Joule Creep?", answer: "Joule Creep הוא מצב" }, "bot", "badge", " · footer");
        assert.strictEqual(he.is_rtl, true, "a Hebrew tip is right-to-left even when a line opens in English");
        // Android ignores is_rtl: the heading and every answer paragraph open with a right-to-left mark
        const heBlocks = JSON.stringify(he.blocks);
        assert.strictEqual(heBlocks.split("\u200F").length - 1, 3, "RLM on heading, paragraph, footer");
        assert.ok(!json.includes("\u200F"), "no RLM in a tip without Hebrew");
    });
}

async function db(): Promise<void> {
    const now = new Date("2026-12-12T12:00:00Z");
    const later = (min: number) => new Date(now.getTime() + min * 60_000);
    const make = (q: string) => adRepository.create({ question: q, answer: "a", topicId: null, createdBy: "check" }, now);

    await check("every tip once before any repeats", async () => {
        await Ad.deleteMany({});
        await make("A"); await make("B"); await make("C");
        const ids = new Set<string>();
        for (let i = 0; i < 3; i++) ids.add(String((await adRepository.claimNext(later(i)))!._id));
        assert.strictEqual(ids.size, 3);
        const fourth = await adRepository.claimNext(later(3));
        assert.ok(fourth && ids.has(String(fourth._id)));
        assert.strictEqual(await Ad.countDocuments({ shown: true }), 1);
        assert.deepStrictEqual(await adRepository.lastShownAt(), later(3));
    });
    await check("a duplicate question is refused", async () => {
        assert.strictEqual(await make("A"), null);
    });
    await check("deleting the last unshown tip starts a new round", async () => {
        await Ad.deleteMany({});
        await make("A"); await make("B");
        const first = (await adRepository.claimNext(now))!;
        const other = (await Ad.findOne({ _id: { $ne: first._id } }))!;
        assert.ok(await adRepository.deleteById(String(other._id)));
        assert.strictEqual(String((await adRepository.claimNext(later(1)))?._id), String(first._id));
    });
    await check("claims only from the given topics; the round restarts only when nothing is left in it", async () => {
        await Ad.deleteMany({});
        await adRepository.create({ question: "G", answer: "a", topicId: null, createdBy: "check" }, now);
        await adRepository.create({ question: "T", answer: "a", topicId: 73, createdBy: "check" }, now);
        assert.deepStrictEqual((await adRepository.topicsInPlay()).sort(), [73, null].sort());
        assert.strictEqual((await adRepository.claimNext(now, [73]))?.question, "T");
        assert.strictEqual(await adRepository.claimNext(later(1), [73]), null, "G is still unshown: no early restart");
        assert.deepStrictEqual(await adRepository.topicsInPlay(), [null]);
        assert.deepStrictEqual(await adRepository.lastShownAt(73), now);
        assert.strictEqual(await adRepository.lastShownAt(null), null);
    });
    await check("topic activity keeps the latest time", async () => {
        await adRepository.noteActivity(-1, null, later(5));
        await adRepository.noteActivity(-1, null, later(2));
        assert.deepStrictEqual(await adRepository.activityAt(-1, null), later(5));
        assert.strictEqual(await adRepository.activityAt(-1, 73), null);
    });
    await check("no tips: nothing to claim", async () => {
        await Ad.deleteMany({});
        assert.strictEqual(await adRepository.claimNext(now), null);
        assert.strictEqual(await adRepository.lastShownAt(), null);
    });
}

async function main(): Promise<void> {
    await pure();
    if (process.env.MONGO_URI) {
        await mongoose.connect(process.env.MONGO_URI);
        assert.ok(/test/i.test(mongoose.connection.name), `refusing to run on database "${mongoose.connection.name}"`);
        await Ad.init();
        await TipActivity.init();
        await TipActivity.deleteMany({});
        try { await db(); } finally { await mongoose.disconnect(); }
    } else {
        console.log("[SKIP] check-ads database part: set MONGO_URI to run it.");
    }
    if (failed) {
        console.error(`[FAIL] check-ads: ${failed} failed`);
        process.exit(1);
    }
    console.log("[OK] check-ads");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
