import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, UseFilters } from '@nestjs/common';
import { ExtractionInvalidFilter } from './extraction-invalid.filter';
import { FeedbackService } from './feedback.service';
import { CreateFeedbackInput, CreateFeedbackInputSchema, FeedbackRecord } from './feedback.schema';
import { ZodValidationPipe } from './zod-validation.pipe';

@Controller('feedback')
@UseFilters(ExtractionInvalidFilter)
export class FeedbackController {
  constructor(private readonly service: FeedbackService) {}

  @Post()
  @HttpCode(201)
  submit(@Body(new ZodValidationPipe(CreateFeedbackInputSchema)) body: CreateFeedbackInput): Promise<FeedbackRecord> {
    return this.service.submit(body.text);
  }

  @Get()
  list(): FeedbackRecord[] {
    return this.service.list();
  }

  @Get(':id')
  get(@Param('id') id: string): FeedbackRecord {
    const record = this.service.get(id);
    if (!record) throw new NotFoundException({ code: 'NOT_FOUND', message: `Feedback ${id} not found` });
    return record;
  }
}
