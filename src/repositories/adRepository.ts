import type { Types } from "mongoose";
import Ad, { IAd } from "../models/Ad";
import TipActivity from "../models/TipActivity";

type Topic = number | null; // null = General

const sampleUnshown = (topics?: Topic[]) => Ad.aggregate<{ _id: Types.ObjectId }>([
    { $match: { shown: false, ...(topics ? { topicId: { $in: topics } } : {}) } },
    { $sample: { size: 1 } },
    { $project: { _id: 1 } },
]);

class AdRepository {
    /** Null when the question is already saved. */
    async create(a: { question: string; answer: string; topicId: number | null; createdBy: string }, now: Date): Promise<IAd | null> {
        try {
            return await Ad.create({ ...a, createdAt: now, shown: false, shownAt: null });
        } catch (err) {
            if ((err as { code?: number }).code === 11000) return null;
            throw err;
        }
    }

    list(): Promise<IAd[]> {
        return Ad.find().sort({ createdAt: 1 }).exec();
    }

    findById(id: string): Promise<IAd | null> {
        return Ad.findById(id).exec();
    }

    async deleteById(id: string): Promise<boolean> {
        return (await Ad.deleteOne({ _id: id }).exec()).deletedCount === 1;
    }

    /** The latest tip sent, overall or (with `topic`) in that topic. */
    async lastShownAt(topic?: Topic): Promise<Date | null> {
        const last = await Ad.findOne({ shownAt: { $ne: null }, ...(topic !== undefined ? { topicId: topic } : {}) })
            .sort({ shownAt: -1 }).select({ shownAt: 1 }).lean().exec();
        return last?.shownAt ?? null;
    }

    /** The topics the next tip can come from: those of this round's unshown tips, or of all tips once the round is used up. */
    async topicsInPlay(): Promise<Topic[]> {
        const unshown = await Ad.distinct("topicId", { shown: false }).exec() as Topic[];
        return unshown.length ? unshown : await Ad.distinct("topicId").exec() as Topic[];
    }

    /**
     * A random tip not shown this round (from `topics` when given), marked shown. A round starts over only when
     * no tip at all is left in it. Null with no tips, or none left in `topics`.
     */
    async claimNext(now: Date, topics?: Topic[]): Promise<IAd | null> {
        for (let attempt = 0; attempt < 3; attempt++) {
            let [pick] = await sampleUnshown(topics);
            if (!pick) {
                if (await Ad.exists({ shown: false }) || !await Ad.exists({})) return null;
                await Ad.updateMany({}, { $set: { shown: false } }).exec();
                [pick] = await sampleUnshown(topics);
                if (!pick) continue;
            }
            const claimed = await Ad.findOneAndUpdate({ _id: pick._id, shown: false }, { $set: { shown: true, shownAt: now } }, { returnDocument: "after" }).exec() as IAd | null;
            if (claimed) return claimed;
        }
        return null;
    }

    /** A person wrote in this topic; keeps the latest time. */
    async noteActivity(chatId: number, topicId: Topic, at: Date): Promise<void> {
        await TipActivity.updateOne({ chatId, topicId }, { $max: { at } }, { upsert: true }).exec();
    }

    async activityAt(chatId: number, topicId: Topic): Promise<Date | null> {
        return (await TipActivity.findOne({ chatId, topicId }).lean().exec())?.at ?? null;
    }
}

export default new AdRepository();
