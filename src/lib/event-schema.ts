// Content Layer が各イベントを検証する zod のスキーマ。
// EventContent（types.ts）と同じ形でなければならず、下の satisfies が食い違いを型の検査で止める。
import { z } from "astro/zod";
import { ENTRY_STATUSES, type EventContent } from "./types";

const imageSchema = z.object({
  url: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  alt: z.string().optional(),
});

export const eventSchema = z.object({
  id: z.string(),
  vol: z.number(),
  title: z.string(),
  heldAt: z.string(),
  venue: z.string().optional(),
  venueNote: z.string().optional(),
  summary: z.string(),
  body: z.string().optional(),
  mainImage: imageSchema.optional(),
  flyer: imageSchema.optional(),
  gallery: z.array(imageSchema).optional(),
  status: z.array(z.enum(ENTRY_STATUSES)).optional(),
  entryFormUrl: z.string().optional(),
  slidesUrl: z.string().optional(),
  publishedAt: z.string().optional(),
  updatedAt: z.string().optional(),
}) satisfies z.ZodType<EventContent>;
