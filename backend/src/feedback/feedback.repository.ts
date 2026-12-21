import { Injectable } from '@nestjs/common';
import { FeedbackRecord } from './feedback.schema';

/** In-memory store (brief: in-memory is expected). Newest first on list. */
@Injectable()
export class FeedbackRepository {
  private readonly records = new Map<string, FeedbackRecord>();

  save(record: FeedbackRecord): void {
    this.records.set(record.id, record);
  }

  findAll(): FeedbackRecord[] {
    return [...this.records.values()].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  findById(id: string): FeedbackRecord | undefined {
    return this.records.get(id);
  }
}
