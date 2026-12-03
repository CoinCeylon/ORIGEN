import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Role } from '@cop/shared';
import { requireRole } from '../auth';

const LoginBody = z.object({ role: Role, partyId: z.string().min(1) });

/** Demo role switcher (design §9.2). No passwords — hackathon only. */
export async function demoRoutes(app: FastifyInstance) {
  app.post('/demo/login', async (req) => {
    const user = LoginBody.parse(req.body);
    const token = app.jwt.sign(user, { expiresIn: '12h' });
    return { token, user };
  });

  app.get('/demo/me', { preHandler: requireRole('gi_issuer', 'cert_issuer', 'collector', 'exporter', 'admin') }, async (req) => req.user);
}
