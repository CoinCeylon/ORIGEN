import type { FastifyInstance } from 'fastify';
import { RegisterProducerRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import { registerProducer, revokeProducer } from '../../application/register-producer';
import { z } from 'zod';
import { requireRole } from '../auth';

export async function credentialRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.post('/credentials', { preHandler: requireRole('gi_issuer') }, async (req, reply) => {
    const body = RegisterProducerRequest.parse(req.body);
    const result = await registerProducer(deps, req.user.partyId, body);
    return reply.code(201).send(result);
  });

  // Only this issuer's producers, and never secrets or salts.
  app.get('/credentials', { preHandler: requireRole('gi_issuer') }, async (req) => {
    const rows = await deps.store.listProducers(req.user.partyId);
    return rows.map((p) => ({
      producerCode: p.producerCode, product: p.product, districtId: p.districtId,
      landSizeAcres: p.landSizeAcres, capacityKg: p.capacityG / 1000, giEligible: p.giEligible,
      smallholder: p.smallholder, revoked: p.revoked, growerPhone: p.growerPhone, midnightTx: p.midnightTx,
    }));
  });

  app.post('/credentials/:code/revoke', { preHandler: requireRole('gi_issuer') }, async (req) => {
    const { code } = z.object({ code: z.string() }).parse(req.params);
    return revokeProducer(deps, req.user.partyId, code);
  });
}
