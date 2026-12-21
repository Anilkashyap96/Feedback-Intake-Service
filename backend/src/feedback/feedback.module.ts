import { Module } from '@nestjs/common';
import { FeedbackController } from './feedback.controller';
import { FeedbackRepository } from './feedback.repository';
import { FeedbackService } from './feedback.service';
import { FEEDBACK_EXTRACTOR } from './feedback.tokens';
import { MockExtractor } from './mock.extractor';

@Module({
  controllers: [FeedbackController],
  providers: [
    FeedbackService,
    FeedbackRepository,
    // Default to the offline mock. A real provider will be selected here by env var.
    { provide: FEEDBACK_EXTRACTOR, useClass: MockExtractor },
  ],
})
export class FeedbackModule {}
