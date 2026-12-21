#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FeedbackIntakeStack } from '../lib/feedback-intake-stack';

const app = new cdk.App();

// Environment-agnostic on purpose: this exercise is synthesised, never deployed.
// For a real deploy, pin { env: { account, region } } per stage (dev / staging / prod).
new FeedbackIntakeStack(app, 'FeedbackIntake', {
  description: 'Feedback Intake Service: API (Lambda + HTTP API), dashboard (S3 + CloudFront), table, secret',
});
