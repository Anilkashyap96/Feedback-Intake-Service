import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { ExtractionInvalidError } from './extraction.gate';

/** Maps a gate failure to 502. Model output / validation details are NOT leaked to the client. */
@Catch(ExtractionInvalidError)
export class ExtractionInvalidFilter implements ExceptionFilter {
  catch(error: ExtractionInvalidError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(HttpStatus.BAD_GATEWAY).json({
      code: error.code,
      message: error.message,
    });
  }
}
