import { FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '@styleai/shared-types';
import { AuthService } from '../services/auth';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: {
      id: string;
      email: string;
      role: UserRole;
    };
  }
}

export function createAuthHooks(authService: AuthService) {
  const requireAuth = async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Missing or invalid authorization header' },
      });
    }
    const token = header.slice('Bearer '.length).trim();
    try {
      const payload = authService.verifyAccessToken(token);
      request.authUser = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
      };
    } catch {
      return reply.status(401).send({
        error: { code: 'TOKEN_INVALID', message: 'Access token is invalid or expired' },
      });
    }
  };

  const requireRole = (allowed: UserRole[]) => {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      await requireAuth(request, reply);
      if (reply.sent) return;
      if (!request.authUser || !allowed.includes(request.authUser.role)) {
        return reply.status(403).send({
          error: { code: 'FORBIDDEN', message: 'Insufficient permissions for this resource' },
        });
      }
    };
  };

  return { requireAuth, requireRole };
}
