import mongoose, { Schema, Document } from "mongoose";

// When a person last wrote in a topic of the sales group (collection `tip_activity`), so a tip
// is only posted in a topic that saw a message since its last tip. topicId null = General.
export interface ITipActivity extends Document {
    chatId: number;
    topicId: number | null;
    at: Date;
}

const tipActivitySchema = new Schema<ITipActivity>({
    chatId: { type: Number, required: true },
    topicId: { type: Number, default: null },
    at: { type: Date, required: true },
}, { collection: "tip_activity", timestamps: false });

tipActivitySchema.index({ chatId: 1, topicId: 1 }, { unique: true });

export default mongoose.model<ITipActivity>("TipActivity", tipActivitySchema);
