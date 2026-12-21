import { z } from 'zod';

export const CategorySchema = z.enum(['bug', 'feature_request', 'praise', 'other']);
export const SentimentSchema = z.enum(['positive', 'neutral', 'negative']);
export const SeveritySchema = z.enum(['low', 'medium', 'high']);
export const StatusSchema = z.enum(['new', 'triaged', 'resolved']);

export const MAX_TEXT_LENGTH = 2000;

/** Boundary 1: what a client may send. */
export const CreateFeedbackInputSchema = z
  .object({
    text: z.string().trim().min(1, 'text must not be empty').max(MAX_TEXT_LENGTH),
  })
  .strict();

/**
 * Boundary 2: what the MODEL may produce. Content fields only, strict (unknown keys rejected),
 * so a model can never set id / status / submittedAt.
 */
export const ExtractionSchema = z
  .object({
    category: CategorySchema,
    sentiment: SentimentSchema,
    severity: SeveritySchema,
    summary: z.string().trim().min(1).max(200),
    suggestedAction: z.string().trim().min(1).max(300),
  })
  .strict();

/** Boundary 3: the stored/returned record. Everything outside the model's fields is owned by our code. */
export const FeedbackRecordSchema = ExtractionSchema.extend({
  id: z.string().regex(/^fb_/),
  submittedAt: z.iso.datetime(),
  status: StatusSchema,
  text: z.string().min(1).max(MAX_TEXT_LENGTH),
}).strict();

export type CreateFeedbackInput = z.infer<typeof CreateFeedbackInputSchema>;
export type Extraction = z.infer<typeof ExtractionSchema>;
export type FeedbackRecord = z.infer<typeof FeedbackRecordSchema>;
