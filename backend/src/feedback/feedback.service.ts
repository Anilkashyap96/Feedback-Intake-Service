import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { extractWithGate } from './extraction.gate';
import { FeedbackRepository } from './feedback.repository';
import { FeedbackRecord, FeedbackRecordSchema } from './feedback.schema';
import { FEEDBACK_EXTRACTOR, FeedbackExtractor } from './feedback.tokens';

@Injectable()
export class FeedbackService {
  constructor(
    @Inject(FEEDBACK_EXTRACTOR) private readonly extractor: FeedbackExtractor,
    @Inject(FeedbackRepository) private readonly repo: FeedbackRepository,
  ) {}

  async submit(text: string): Promise<FeedbackRecord> {
    // The model supplies content only; the gate guarantees it conforms or throws.
    const timeoutMs = Number(process.env.EXTRACTOR_TIMEOUT_MS) || undefined;
    const content = await extractWithGate(this.extractor, text, { timeoutMs });

    // Everything else is owned by our code, never by the model.
    const record = FeedbackRecordSchema.parse({
      ...content,
      id: `fb_${randomUUID()}`,
      submittedAt: new Date().toISOString(),
      status: 'new',
      text,
    });

    this.repo.save(record);
    return record;
  }

  list(): FeedbackRecord[] {
    return this.repo.findAll();
  }

  get(id: string): FeedbackRecord | undefined {
    return this.repo.findById(id);
  }
}
