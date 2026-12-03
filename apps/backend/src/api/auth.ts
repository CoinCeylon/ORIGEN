import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@cop/shared';

/** What every demo token carries. partyId = which organisation the user acts for. */
export type DemoUser = { role: Role; partyId: string };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: DemoUser;
    user: DemoUser;
  }
}

/** Route guard: `preHandler: requireRole('collector')`. Buyer routes simply don't use it. */
export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Log in via /demo/login' });
    }
    if (!roles.includes(req.user.role)) {
      return reply.code(403).send({ error: 'FORBIDDEN', message: `Requires role: ${roles.join(' or ')}` });
    }
  };
}
