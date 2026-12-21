import type { FeedbackRecord } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  EXTRACTION_INVALID: 'The AI returned an unusable answer, so nothing was saved. Please try again.',
  EXTRACTOR_UNAVAILABLE: 'The AI service is unavailable right now. Please try again shortly.',
  INVALID_INPUT: 'Please enter between 1 and 2000 characters of feedback.',
};

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  throw new ApiError(FRIENDLY[body.code ?? ''] ?? body.message ?? `Request failed (${res.status})`, body.code);
}

export const listFeedback = () => fetch('/feedback').then((r) => handle<FeedbackRecord[]>(r));

export const submitFeedback = (text: string) =>
  fetch('/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }).then((r) => handle<FeedbackRecord>(r));
