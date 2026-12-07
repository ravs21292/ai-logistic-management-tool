import mongoose, { Schema, type Document, type Model } from "mongoose";
import { UserRole, type UserRoleType } from "../types/roles.js";

export interface IKnowledgeChunk extends Document {
  sourceKey: string;
  sourceId: string;
  sourceType: "faq_seed" | "pdf" | "markdown" | "manual";
  /** Admin library section. Missing on chunks created before this field existed. */
  documentKind?: "privacy" | "terms" | "faq";
  audience: UserRoleType | "shared";
  title: string;
  text: string;
  chunkHash: string;
  chunkIndex: number;
  chunkTotal: number;
  embedding: number[];
  embeddingModel: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const knowledgeChunkSchema = new Schema<IKnowledgeChunk>(
  {
    sourceKey: { type: String, required: true, trim: true, index: true },
    sourceId: { type: String, required: true, trim: true, index: true },
    sourceType: { type: String, required: true, enum: ["faq_seed", "pdf", "markdown", "manual"], index: true },
    documentKind: { type: String, enum: ["privacy", "terms", "faq"], index: true },
    audience: { type: String, required: true, enum: [...Object.values(UserRole), "shared"], index: true },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    text: { type: String, required: true, trim: true, maxlength: 12_000 },
    chunkHash: { type: String, required: true, trim: true, index: true },
    chunkIndex: { type: Number, required: true, min: 1 },
    chunkTotal: { type: Number, required: true, min: 1 },
    embedding: [{ type: Number, required: true }],
    embeddingModel: { type: String, required: true, trim: true, maxlength: 120 },
    version: { type: Number, required: true, default: 1 },
  },
  { timestamps: true }
);

knowledgeChunkSchema.index({ sourceId: 1, version: 1 }, { unique: true });
knowledgeChunkSchema.index({ sourceKey: 1, updatedAt: -1 });
knowledgeChunkSchema.index({ sourceKey: 1, chunkHash: 1 });
knowledgeChunkSchema.index({ audience: 1, updatedAt: -1 });

export const KnowledgeChunk: Model<IKnowledgeChunk> = mongoose.model<IKnowledgeChunk>(
  "KnowledgeChunk",
  knowledgeChunkSchema
);
