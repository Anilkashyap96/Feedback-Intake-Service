import serverlessExpress from '@codegenie/serverless-express';
import { NestFactory } from '@nestjs/core';
import type { Handler } from 'aws-lambda';
import 'reflect-metadata';
import { AppModule } from './app.module';

/**
 * AWS Lambda entry point (used by the CDK stack in /infra; never deployed in this exercise).
 * The API key is read from Secrets Manager at cold start so it never appears in the template or env config.
 */
async function loadSecretIntoEnv() {
  const arn = process.env.ANTHROPIC_SECRET_ARN;
  if (!arn || process.env.ANTHROPIC_API_KEY) return;
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const res = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: arn }));
  if (res.SecretString) process.env.ANTHROPIC_API_KEY = res.SecretString;
}

let cached: Handler | undefined;

async function bootstrap(): Promise<Handler> {
  await loadSecretIntoEnv();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  await app.init();
  return serverlessExpress({ app: app.getHttpAdapter().getInstance() });
}

export const handler: Handler = async (event, context, callback) => {
  cached ??= await bootstrap();
  return cached(event, context, callback);
};
