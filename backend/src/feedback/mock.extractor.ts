import { Injectable } from '@nestjs/common';
import { Extraction } from './feedback.schema';
import { FeedbackExtractor } from './feedback.tokens';

/**
 * MOCK extractor: a deterministic keyword heuristic, NOT an AI model.
 * It is the default so the project runs offline with no API key (stated in the README).
 */
@Injectable()
export class MockExtractor implements FeedbackExtractor {
  async extract(text: string): Promise<Extraction> {
    const t = text.toLowerCase();
    const has = (...words: string[]) => words.some((w) => t.includes(w));

    const category: Extraction['category'] = has('crash', 'bug', 'error', 'broken', 'fail', 'not working')
      ? 'bug'
      : has('please add', 'would love', 'feature', 'wish', 'could you add', 'support for')
        ? 'feature_request'
        : has('love', 'great', 'thank', 'awesome', 'excellent')
          ? 'praise'
          : 'other';

    const sentiment: Extraction['sentiment'] =
      category === 'bug' || has('hate', 'terrible', 'annoying', 'frustrat')
        ? 'negative'
        : category === 'praise'
          ? 'positive'
          : 'neutral';

    const severity: Extraction['severity'] =
      has('crash', 'data loss', 'cannot log in', "can't log in", 'every time') ? 'high' : category === 'bug' ? 'medium' : 'low';

    const firstSentence = text.trim().split(/(?<=[.!?])\s/)[0];
    const summary = firstSentence.length > 200 ? `${firstSentence.slice(0, 197)}...` : firstSentence;

    const suggestedAction = {
      bug: 'Investigate and reproduce the reported issue',
      feature_request: 'Add to the product backlog for review',
      praise: 'Share with the team and consider a thank-you reply',
      other: 'Review and route to the relevant team',
    }[category];

    return { category, sentiment, severity, summary, suggestedAction };
  }
}
