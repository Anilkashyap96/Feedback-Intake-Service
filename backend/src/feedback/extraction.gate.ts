import { Extraction, ExtractionSchema } from './feedback.schema';
import { FeedbackExtractor } from './feedback.tokens';

export class ExtractionInvalidError extends Error {
  readonly code = 'EXTRACTION_INVALID';
  constructor(public readonly details: string) {
    super('The AI model returned content that does not satisfy the contract');
  }
}

/** Treat model output as untrusted: a string is parsed as JSON first, anything else goes straight to Zod. */
function validate(raw: unknown): { ok: true; value: Extraction } | { ok: false; error: string } {
  let candidate = raw;
  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Response was not valid JSON' };
    }
  }
  const parsed = ExtractionSchema.safeParse(candidate);
  if (parsed.success) return { ok: true, value: parsed.data };
  const error = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
  return { ok: false, error };
}

export const MAX_ATTEMPTS = 2; // first try + one retry

/**
 * The invalid-model-output gate (PLAN.md section 3).
 * Validate -> retry once, feeding the validation error back -> otherwise throw. No coercion, no defaults.
 */
export async function extractWithGate(extractor: FeedbackExtractor, text: string): Promise<Extraction> {
  let previousError: string | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const raw = await extractor.extract(text, previousError);
    const result = validate(raw);
    if (result.ok) return result.value;
    previousError = result.error;
  }
  throw new ExtractionInvalidError(previousError ?? 'unknown');
}
