import "dotenv/config";
import { readFileSync } from "fs";
import mongoose from "mongoose";
import Ad from "../src/models/Ad";
import adRepository from "../src/repositories/adRepository";
import { parseAdExport } from "../src/services/adsCore";

// One-off: load tips from a pasted Telegram copy ("[date time] Name: question\nanswer...") into `ads`.
const TEST_BOT_ID = "9299714864";
const usage = "usage: pnpm run import-ads -- <file> <topicId> [--prod]   (topicId 1 = General)";
const args = process.argv.slice(2).filter(a => a !== "--");
const prod = args.includes("--prod");
const [file, topicArg] = args.filter(a => !a.startsWith("--"));
const topic = Number(topicArg);
if (!file || !Number.isInteger(topic) || topic < 1) {
    console.error(usage);
    process.exit(1);
}
if (!prod && !process.env.BOT_TOKEN?.startsWith(`${TEST_BOT_ID}:`)) {
    console.error("BOT_TOKEN is not the test bot's: refusing. Pass --prod to import into the production database on purpose.");
    process.exit(1);
}
if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set.");
    process.exit(1);
}

async function main(): Promise<void> {
    const tips = parseAdExport(readFileSync(file, "utf-8"));
    await mongoose.connect(process.env.MONGO_URI!);
    await Ad.init();
    let added = 0;
    for (const tip of tips) {
        if (await adRepository.create({ ...tip, topicId: topic === 1 ? null : topic, createdBy: "import" }, new Date())) added++;
    }
    console.log(`${tips.length} tips read: added ${added}, skipped ${tips.length - added} (already there).`);
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error("[ERROR - importAds]", err);
    process.exit(1);
});
