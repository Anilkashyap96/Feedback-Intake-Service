import { Logger, Module } from '@nestjs/common';
import { AnthropicExtractor } from './anthropic.extractor';
import { FeedbackController } from './feedback.controller';
import { FeedbackRepository } from './feedback.repository';
import { FeedbackService } from './feedback.service';
import { FEEDBACK_EXTRACTOR, FeedbackExtractor } from './feedback.tokens';
import { MockExtractor } from './mock.extractor';

/**
 * AI_PROVIDER=anthropic + ANTHROPIC_API_KEY  -> real model (ANTHROPIC_MODEL, default claude-sonnet-5-5)
 * anything else (default)                    -> offline MockExtractor, no key needed
 */
export function extractorFactory(): FeedbackExtractor {
  if (process.env.AI_PROVIDER === 'anthropic') {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
      // Fail fast at startup rather than on the first user request.
      throw new Error('AI_PROVIDER=anthropic requires ANTHROPIC_API_KEY');
    }
    new Logger('FeedbackModule').log('Using Anthropic extractor');
    return new AnthropicExtractor(key, process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5');
  }
  new Logger('FeedbackModule').warn('Using MOCK extractor (set AI_PROVIDER=anthropic for a real model)');
  return new MockExtractor();
}

@Module({
  controllers: [FeedbackController],
  providers: [FeedbackService, FeedbackRepository, { provide: FEEDBACK_EXTRACTOR, useFactory: extractorFactory }],
})
export class FeedbackModule {}
