import type { Types } from "mongoose";
import Ad, { IAd } from "../models/Ad";

const sampleUnshown = () => Ad.aggregate<{ _id: Types.ObjectId }>([{ $match: { shown: false } }, { $sample: { size: 1 } }, { $project: { _id: 1 } }]);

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

    async lastShownAt(): Promise<Date | null> {
        const last = await Ad.findOne({ shownAt: { $ne: null } }).sort({ shownAt: -1 }).select({ shownAt: 1 }).lean().exec();
        return last?.shownAt ?? null;
    }

    /** A random tip not shown this round, marked shown; a used-up round starts over. Null with no tips at all. */
    async claimNext(now: Date): Promise<IAd | null> {
        for (let attempt = 0; attempt < 3; attempt++) {
            let [pick] = await sampleUnshown();
            if (!pick) {
                if (!await Ad.exists({})) return null;
                await Ad.updateMany({}, { $set: { shown: false } }).exec();
                [pick] = await sampleUnshown();
                if (!pick) continue;
            }
            const claimed = await Ad.findOneAndUpdate({ _id: pick._id, shown: false }, { $set: { shown: true, shownAt: now } }, { returnDocument: "after" }).exec() as IAd | null;
            if (claimed) return claimed;
        }
        return null;
    }
}

export default new AdRepository();
