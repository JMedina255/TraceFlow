import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response, Request } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Error interno del servidor.';
    let errorType = 'InternalServerError';
    const extraFields: Record<string, unknown> = {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        errorType = exception.name;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        if (typeof body.message === 'string' && body.message.trim()) {
          message = body.message;
        } else if (Array.isArray(body.message) && body.message.length > 0) {
          message = body.message.map((item) => String(item)).join('; ');
        } else if (typeof body.code === 'string') {
          message = status === HttpStatus.PRECONDITION_FAILED
            ? `Precondición no satisfecha (${body.code}).`
            : exception.message || message;
        }
        errorType = (typeof body.error === 'string' && body.error) || exception.name || errorType;
        const allowlistedKeys = [
          'code',
          'reasons',
          'impediments',
          'checks',
          'summary',
          'operationalState',
          'historicalCertification',
          'missingEvents',
          'missingPermissions',
          'deliverables',
          'branch',
          'missingBaseBranch',
          'missingResponsibilities',
        ];
        for (const key of allowlistedKeys) {
          if (body[key] !== undefined) {
            extraFields[key] = body[key];
          }
        }
      }
    } else if (exception instanceof Error) {
      // Registrar internamente sin exponer SQL o secretos al cliente
      this.logger.error(`Excepción no controlada en ${request.url}: ${exception.message}`, exception.stack);
      message = 'Ha ocurrido un error en el procesamiento de la solicitud.';
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      message,
      error: errorType,
      ...extraFields,
    });
  }
}
