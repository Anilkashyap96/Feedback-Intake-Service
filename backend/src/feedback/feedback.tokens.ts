/**
 * DI token for the AI extractor. The extractor is the ONLY place that talks to a model.
 * Tests override this provider; local dev defaults to a mock.
 */
export const FEEDBACK_EXTRACTOR = Symbol('FEEDBACK_EXTRACTOR');

/**
 * One call to a model. Returns UNTRUSTED output (could be anything, including a non-JSON string).
 * `previousError` is set on the retry so the model can see why its last answer was rejected.
 */
export interface FeedbackExtractor {
  extract(text: string, previousError?: string): Promise<unknown>;
}
