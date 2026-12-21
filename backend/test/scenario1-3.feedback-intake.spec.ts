import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FeedbackRecordSchema, MAX_TEXT_LENGTH } from '../src/feedback/feedback.schema';
import { FEEDBACK_EXTRACTOR } from '../src/feedback/feedback.tokens';

/** PLAN.md — Scenario 1 (happy path), Scenario 2b (retry recovers), Scenario 3 (input boundary). */

const validContent = {
  category: 'bug',
  sentiment: 'negative',
  severity: 'high',
  summary: 'Login fails on mobile app',
  suggestedAction: 'Investigate login crash',
};

let app: INestApplication;
let extract: jest.Mock;

async function boot(extractFn: jest.Mock) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(FEEDBACK_EXTRACTOR)
    .useValue({ extract: extractFn })
    .compile();
  app = moduleRef.createNestApplication();
  await app.init();
}

afterEach(async () => {
  await app?.close();
});

describe('Scenario 1: a valid submission produces a conforming record', () => {
  it('Scenario 1: returns 201 with a record that satisfies the FeedbackRecord schema', async () => {
    extract = jest.fn().mockResolvedValue(validContent);
    await boot(extract);
    const text = 'The app crashes every time I try to log in on my phone';

    const res = await request(app.getHttpServer()).post('/feedback').send({ text });

    expect(res.status).toBe(201);
    expect(FeedbackRecordSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.id).toMatch(/^fb_/);
    expect(Number.isNaN(Date.parse(res.body.submittedAt))).toBe(false);
    expect(res.body.status).toBe('new');
    expect(res.body.text).toBe(text);
    expect(res.body).toMatchObject(validContent);
  });

  it('Scenario 1: the record can be fetched by id and appears in the list', async () => {
    extract = jest.fn().mockResolvedValue(validContent);
    await boot(extract);

    const created = await request(app.getHttpServer()).post('/feedback').send({ text: 'Login crashes' });
    const one = await request(app.getHttpServer()).get(`/feedback/${created.body.id}`);
    const list = await request(app.getHttpServer()).get('/feedback');

    expect(one.status).toBe(200);
    expect(one.body).toEqual(created.body);
    expect(list.body).toEqual([created.body]);
  });

  it('Scenario 1: unknown id returns 404', async () => {
    extract = jest.fn();
    await boot(extract);
    const res = await request(app.getHttpServer()).get('/feedback/fb_missing');
    expect(res.status).toBe(404);
  });
});

describe('Scenario 2b: the model recovers on retry', () => {
  it('Scenario 2b: invalid first attempt, valid second -> 201 and exactly 2 calls', async () => {
    extract = jest
      .fn()
      .mockResolvedValueOnce({ ...validContent, category: 'complaint' })
      .mockResolvedValueOnce({ ...validContent, category: 'feature_request' });
    await boot(extract);

    const res = await request(app.getHttpServer()).post('/feedback').send({ text: 'Please add dark mode' });

    expect(res.status).toBe(201);
    expect(res.body.category).toBe('feature_request');
    expect(extract).toHaveBeenCalledTimes(2);
    // The retry is told why the first answer was rejected.
    expect(extract.mock.calls[1][1]).toContain('category');
  });
});

describe('Scenario 3: invalid input is rejected before reaching the model', () => {
  const badInputs: Array<[string, unknown]> = [
    ['empty text', { text: '' }],
    ['whitespace-only text', { text: '   \n\t ' }],
    [`text over ${MAX_TEXT_LENGTH} characters`, { text: 'a'.repeat(MAX_TEXT_LENGTH + 1) }],
    ['a body with no text field', {}],
    ['a non-string text field', { text: 42 }],
    ['an unexpected extra field', { text: 'hello', status: 'resolved' }],
  ];

  it.each(badInputs)('Scenario 3: %s -> 400 and the extractor is not called', async (_label, body) => {
    extract = jest.fn().mockResolvedValue(validContent);
    await boot(extract);

    const res = await request(app.getHttpServer()).post('/feedback').send(body as object);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_INPUT');
    expect(extract).not.toHaveBeenCalled();
  });
});
