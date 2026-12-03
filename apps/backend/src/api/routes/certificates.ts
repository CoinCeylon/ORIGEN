import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IssueCertificateRequest, VerifyCertificatesRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import {
  issueCertificate, setCertificateStatus, toCertificate, verifyCertificates,
} from '../../application/certificates';
import { requireRole } from '../auth';

export async function certificateRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  // A certificate issuer acts as its own issuer: token partyId = issuerId.
  app.post('/certificates', { preHandler: requireRole('cert_issuer'), bodyLimit: 8 * 1024 * 1024 }, async (req, reply) =>
    reply.code(201).send(await issueCertificate(deps, req.user.partyId, IssueCertificateRequest.parse(req.body))));

  app.get('/certificates', { preHandler: requireRole('cert_issuer') }, async (req) =>
    (await deps.store.listCertificatesByIssuer(req.user.partyId)).map(toCertificate));

  app.post('/certificates/:id/status', { preHandler: requireRole('cert_issuer') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { status } = z.object({ status: z.enum(['active', 'revoked', 'suspended']) }).parse(req.body);
    return setCertificateStatus(deps, req.user.partyId, id, status);
  });

  // Exporters see the certificates they hold.
  app.get('/exporter/certificates', { preHandler: requireRole('exporter') }, async (req) =>
    (await deps.store.listCertificatesByHolder(req.user.partyId)).map(toCertificate));

  app.post('/certificates/verify', {
    preHandler: requireRole('gi_issuer', 'cert_issuer', 'collector', 'exporter', 'admin'),
  }, async (req) => verifyCertificates(deps, VerifyCertificatesRequest.parse(req.body)));
}
