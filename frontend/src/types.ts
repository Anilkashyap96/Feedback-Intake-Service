// Single source of truth: the dashboard imports the TYPE from the backend's Zod contract (type-only, no runtime coupling).
export type { FeedbackRecord } from '../../backend/src/feedback/feedback.schema';
