import mongoose, { Schema, Document } from "mongoose";

// A recurring tip (collection `ads`): posted in its topic in a shuffled round; `shown` marks this round.
export interface IAd extends Document {
    question: string;
    answer: string;
    topicId: number | null; // null = General
    createdBy: string;
    createdAt: Date;
    shown: boolean;
    shownAt: Date | null;
}

const adSchema = new Schema<IAd>({
    question: { type: String, required: true },
    answer: { type: String, required: true },
    topicId: { type: Number, default: null },
    createdBy: { type: String, required: true },
    createdAt: { type: Date, required: true },
    shown: { type: Boolean, default: false },
    shownAt: { type: Date, default: null },
}, { collection: "ads", timestamps: false });

adSchema.index({ question: 1 }, { unique: true });

export default mongoose.model<IAd>("Ad", adSchema);
