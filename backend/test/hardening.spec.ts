import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { extractorFactory } from '../src/feedback/feedback.module';
import { MockExtractor } from '../src/feedback/mock.extractor';
import { FEEDBACK_EXTRACTOR } from '../src/feedback/feedback.tokens';

/** Hardening phase: error paths added after the first green run. Not in the Gherkin plan; documented in HARDENING.md. */

let app: INestApplication;

async function boot(extractFn: jest.Mock) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(FEEDBACK_EXTRACTOR)
    .useValue({ extract: extractFn })
    .compile();
  app = moduleRef.createNestApplication();
  await app.init();
}

afterEach(async () => {
  delete process.env.EXTRACTOR_TIMEOUT_MS;
  await app?.close();
});

describe('Hardening: extractor failures are distinct from contract violations', () => {
  it('Hardening: extractor throws -> 503 EXTRACTOR_UNAVAILABLE, nothing stored, upstream detail not leaked', async () => {
    const extract = jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED secret-internal-host:443'));
    await boot(extract);

    const res = await request(app.getHttpServer()).post('/feedback').send({ text: 'Checkout is slow' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('EXTRACTOR_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('secret-internal-host');
    expect(extract).toHaveBeenCalledTimes(1); // transport failures are not retried
    expect((await request(app.getHttpServer()).get('/feedback')).body).toEqual([]);
  });

  it('Hardening: a hanging extractor times out -> 503 EXTRACTOR_UNAVAILABLE', async () => {
    process.env.EXTRACTOR_TIMEOUT_MS = '50';
    await boot(jest.fn().mockImplementation(() => new Promise(() => undefined)));

    const res = await request(app.getHttpServer()).post('/feedback').send({ text: 'Checkout is slow' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('EXTRACTOR_UNAVAILABLE');
  });
});

describe('Hardening: provider selection', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('Hardening: defaults to the offline mock extractor', () => {
    delete process.env.AI_PROVIDER;
    expect(extractorFactory()).toBeInstanceOf(MockExtractor);
  });

  it('Hardening: AI_PROVIDER=anthropic without a key fails fast at startup', () => {
    process.env.AI_PROVIDER = 'anthropic';
    delete process.env.ANTHROPIC_API_KEY;
    expect(() => extractorFactory()).toThrow(/ANTHROPIC_API_KEY/);
  });
});
