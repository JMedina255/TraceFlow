import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, Inject, SetMetadata } from '@nestjs/common';
import { AuthService } from '../../modules/auth/auth.service.js';

const readOnlySessionKey = Symbol('readOnlySession');
export const ReadOnlySession = () => SetMetadata(readOnlySessionKey, true);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const sessionToken = request.cookies?.tf_session || request.headers['x-session-token'];

    if (!sessionToken) {
      throw new UnauthorizedException('No se proporcionó una sesión activa válida.');
    }

    const readOnly = Reflect.getMetadata(readOnlySessionKey, context.getHandler()) === true;
    const user = readOnly
      ? await this.authService.validateSessionToken(sessionToken, { readOnly })
      : await this.authService.validateSessionToken(sessionToken);
    if (!user) {
      throw new UnauthorizedException('La sesión ha expirado, fue revocada o es inválida.');
    }

    request.user = user;
    return true;
  }
}
