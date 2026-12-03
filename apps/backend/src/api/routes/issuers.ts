import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateIssuerRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import { createIssuer, setIssuerStatus } from '../../application/issuers';
import { requireRole } from '../auth';

export async function issuerRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.post('/issuers', { preHandler: requireRole('admin') }, async (req, reply) =>
    reply.code(201).send(await createIssuer(deps, CreateIssuerRequest.parse(req.body))));

  app.post('/issuers/:id/status', { preHandler: requireRole('admin') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { status } = z.object({ status: z.enum(['active', 'suspended']) }).parse(req.body);
    return setIssuerStatus(deps, id, status);
  });
}
