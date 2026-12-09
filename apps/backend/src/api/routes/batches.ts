import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BatchRequest, VerifyResult } from '@cop/shared';
import type { Config } from '../../config';
import type { Deps } from '../../application/deps';
import { createBatchDraft, getBatch, submitBatch } from '../../application/batches';
import { verifyBatch } from '../../application/verify-batch';
import { requireRole } from '../auth';

export async function batchRoutes(app: FastifyInstance, { deps, config }: { deps: Deps; config: Config }) {
  app.get('/exporter/deliveries', { preHandler: requireRole('exporter') }, async (req) =>
    (await deps.store.availableDeliveries(req.user.partyId)).map((d) => ({
      deliveryId: d.id, deliveryCode: d.deliveryCode, grams: d.grams, date: d.deliveryDate, status: d.status,
    })));

  app.post('/batches', { preHandler: requireRole('exporter') }, async (req, reply) =>
    reply.code(201).send(await createBatchDraft(deps, req.user.partyId, BatchRequest.parse(req.body))));

  app.post('/batches/:id/submit', { preHandler: requireRole('exporter') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    return submitBatch(deps, req.user.partyId, id);
  });

  app.get('/batches/:id', { preHandler: requireRole('exporter') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    return getBatch(deps, req.user.partyId, id, config.WEB_ORIGIN);
  });

  app.get(
    '/verify/:batchId',
    {
      config: { rateLimit: { max: config.RATE_LIMIT_VERIFY ?? 60, timeWindow: '1 minute' } },    },
    async (req) => {
      const { batchId } = z.object({ batchId: z.string().max(64) }).parse(req.params);
      return VerifyResult.parse(await verifyBatch(deps, batchId));
    },
  );
}