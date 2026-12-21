import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FEEDBACK_EXTRACTOR } from '../src/feedback/feedback.tokens';

/**
 * PLAN.md — "Scenario 2: The model returns content that violates the contract"
 * Written FIRST (test-first). It must fail until the validation gate exists.
 */

const validContent = {
  category: 'bug',
  sentiment: 'negative',
  severity: 'high',
  summary: 'Checkout fails',
  suggestedAction: 'Investigate checkout error',
};

const badOutputs: Array<[string, unknown]> = [
  ['an unknown category "complaint"', { ...validContent, category: 'complaint' }],
  ['a missing "severity" field', { ...validContent, severity: undefined }],
  ['an extra field "status" set to "resolved"', { ...validContent, status: 'resolved' }],
  ['a non-JSON string', 'Sure! Here is your summary: it is a bug.'],
];

describe('Scenario 2: model returns content that violates the contract', () => {
  let app: INestApplication;
  let extract: jest.Mock;

  async function bootWith(extractFn: jest.Mock) {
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

  it.each(badOutputs)(
    'Scenario 2: %s on every attempt -> 502 EXTRACTION_INVALID and nothing stored',
    async (_label, badOutput) => {
      extract = jest.fn().mockResolvedValue(badOutput);
      await bootWith(extract);

      const res = await request(app.getHttpServer())
        .post('/feedback')
        .send({ text: 'Something is wrong with checkout' });

      expect(res.status).toBe(502);
      expect(res.body.code).toBe('EXTRACTION_INVALID');

      const list = await request(app.getHttpServer()).get('/feedback');
      expect(list.status).toBe(200);
      expect(list.body).toEqual([]);
    },
  );

  it('Scenario 2: the gate retries exactly once before giving up', async () => {
    extract = jest.fn().mockResolvedValue({ ...validContent, category: 'complaint' });
    await bootWith(extract);

    await request(app.getHttpServer())
      .post('/feedback')
      .send({ text: 'Something is wrong with checkout' });

    expect(extract).toHaveBeenCalledTimes(2);
  });
});
