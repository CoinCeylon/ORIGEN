import type { FastifyInstance } from 'fastify';
import { ProposeDeliveryRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import { proposeDelivery, transferDeliveries } from '../../application/deliveries';
import { z } from 'zod';
import { requireRole } from '../auth';

export async function deliveryRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.post('/deliveries', { preHandler: requireRole('collector') }, async (req, reply) => {
    const body = ProposeDeliveryRequest.parse(req.body);
    return reply.code(201).send(await proposeDelivery(deps, req.user.partyId, body));
  });

  app.get('/deliveries', { preHandler: requireRole('collector') }, async (req) => {
    const rows = await deps.store.listDeliveries(req.user.partyId);
    return rows.map(({ deliverySecret: _secret, ...d }) => d);
  });

  app.post('/deliveries/transfer', { preHandler: requireRole('collector') }, async (req) => {
    const { deliveryIds, exporterId } = z.object({
      deliveryIds: z.array(z.string().uuid()).min(1), exporterId: z.string().min(1),
    }).parse(req.body);
    return transferDeliveries(deps, req.user.partyId, deliveryIds, exporterId);
  });
}
