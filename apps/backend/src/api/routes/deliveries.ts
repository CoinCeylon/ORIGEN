import type { FastifyInstance } from 'fastify';
import { ProposeDeliveryRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import { proposeDelivery } from '../../application/deliveries';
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
}
