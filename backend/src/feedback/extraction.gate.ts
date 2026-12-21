import { Extraction, ExtractionSchema } from './feedback.schema';
import { FeedbackExtractor } from './feedback.tokens';

/** The model answered, but not with something that satisfies the contract (even after one retry). */
export class ExtractionInvalidError extends Error {
  readonly code = 'EXTRACTION_INVALID';
  constructor(public readonly details: string) {
    super('The AI model returned content that does not satisfy the contract');
  }
}

/** The model could not be reached, errored, or timed out. Distinct from "answered wrongly". */
export class ExtractorUnavailableError extends Error {
  readonly code = 'EXTRACTOR_UNAVAILABLE';
  constructor(public readonly details: string) {
    super('The AI model is currently unavailable');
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
export const DEFAULT_TIMEOUT_MS = 20_000;

async function callWithTimeout(extractor: FeedbackExtractor, text: string, previousError: string | undefined, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([extractor.extract(text, previousError), timeout]);
  } catch (err) {
    throw new ExtractorUnavailableError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The invalid-model-output gate (PLAN.md section 3).
 * Validate -> retry once, feeding the validation error back -> otherwise throw. No coercion, no defaults.
 * Transport failures / timeouts are NOT retried here and surface as ExtractorUnavailableError.
 */
export async function extractWithGate(
  extractor: FeedbackExtractor,
  text: string,
  options: { timeoutMs?: number } = {},
): Promise<Extraction> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let previousError: string | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const raw = await callWithTimeout(extractor, text, previousError, timeoutMs);
    const result = validate(raw);
    if (result.ok) return result.value;
    previousError = result.error;
  }
  throw new ExtractionInvalidError(previousError ?? 'unknown');
}
