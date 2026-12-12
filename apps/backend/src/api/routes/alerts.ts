import type { FastifyInstance } from 'fastify';
import { Alert } from '@cop/shared';
import { z } from 'zod';
import type { Deps } from '../../application/deps';
import type { AlertRow } from '../../application/store';
import { DomainError } from '../../domain/errors';
import { requireRole } from '../auth';

const toAlertDto = (row: AlertRow) =>
  Alert.parse({
    id: row.id,
    type: row.type,
    targetKind: row.targetKind,
    targetId: row.targetId,
    score: row.score,
    reason: row.reason,
    reviewed: row.reviewed,
    createdAt: row.createdAt.toISOString(),
  });

const AlertsQuery = z.object({
  reviewed: z.enum(['true', 'false']).optional(),
});

export async function alertRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.get('/alerts', { preHandler: requireRole('gi_issuer', 'admin') }, async (req) => {
    const query = AlertsQuery.parse(req.query);
    const reviewed = query.reviewed === undefined ? undefined : query.reviewed === 'true';
    const rows = await deps.store.listAlerts({ reviewed });
    return rows.map(toAlertDto);
  });

  app.post('/alerts/:id/review', { preHandler: requireRole('gi_issuer', 'admin') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const updated = await deps.store.reviewAlert(id, req.user.partyId);
    if (!updated) throw new DomainError('NOT_FOUND', `Unknown alert ${id}`);
    return toAlertDto(updated);
  });
}
