// The dashboard's own view of the API response. Deliberately NOT imported from the backend, so the two packages
// share no source code. Trade-off: if the backend contract changes, update this by hand (see DECISIONS.md).
export type Category = 'bug' | 'feature_request' | 'praise' | 'other';
export type Sentiment = 'positive' | 'neutral' | 'negative';
export type Severity = 'low' | 'medium' | 'high';
export type Status = 'new' | 'triaged' | 'resolved';

export interface FeedbackRecord {
  id: string;
  submittedAt: string; // ISO 8601
  category: Category;
  sentiment: Sentiment;
  severity: Severity;
  summary: string;
  suggestedAction: string;
  status: Status;
  text: string;
}
