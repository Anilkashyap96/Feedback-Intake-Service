import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { ExtractionInvalidError, ExtractorUnavailableError } from './extraction.gate';

/**
 * Maps gate failures to HTTP errors with stable codes.
 *   EXTRACTION_INVALID    -> 502 (model answered, contract violated)
 *   EXTRACTOR_UNAVAILABLE -> 503 (model unreachable / errored / timed out)
 * Model output and upstream error details are NOT leaked to the client.
 */
@Catch(ExtractionInvalidError, ExtractorUnavailableError)
export class ExtractionInvalidFilter implements ExceptionFilter {
  catch(error: ExtractionInvalidError | ExtractorUnavailableError, host: ArgumentsHost) {
    const status =
      error instanceof ExtractionInvalidError ? HttpStatus.BAD_GATEWAY : HttpStatus.SERVICE_UNAVAILABLE;
    host.switchToHttp().getResponse<Response>().status(status).json({
      code: error.code,
      message: error.message,
    });
  }
}
