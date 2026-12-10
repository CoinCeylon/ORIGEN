import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IssueCertificateRequest, VerifyCertificatesRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import {
  issueCertificate, setCertificateStatus, toCertificate, verifyCertificates,
} from '../../application/certificates';
import { requireRole } from '../auth';

export async function certificateRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.post('/certificates', { preHandler: requireRole('cert_issuer') }, async (req, reply) => {
    const parts = req.parts();
    const fields: Record<string, string> = {};
    let fileBytes: Uint8Array | null = null;

    for await (const part of parts) {
      if (part.type === 'file') {
        fileBytes = new Uint8Array(await part.toBuffer());
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }

    if (!fileBytes || fileBytes.length === 0) {
      return reply.code(400).send({ error: 'FILE_REQUIRED', message: 'Certificate PDF file is required' });
    }

    const parsed = IssueCertificateRequest.omit({ documentBase64: true }).parse({
      ...fields,
      scope: fields.scope ? JSON.parse(fields.scope) : undefined,
    });

    return reply.code(201).send(await issueCertificate(deps, req.user.partyId, {
      ...parsed,
      documentBase64: Buffer.from(fileBytes).toString('base64'),
    }));
  });

  app.get('/certificates', { preHandler: requireRole('cert_issuer') }, async (req) =>
    (await deps.store.listCertificatesByIssuer(req.user.partyId)).map(toCertificate));

  app.post('/certificates/:id/status', { preHandler: requireRole('cert_issuer') }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { status } = z.object({ status: z.enum(['active', 'revoked', 'suspended']) }).parse(req.body);
    return setCertificateStatus(deps, req.user.partyId, id, status);
  });

  app.get('/exporter/certificates', { preHandler: requireRole('exporter') }, async (req) =>
    (await deps.store.listCertificatesByHolder(req.user.partyId)).map(toCertificate));

  app.post('/certificates/verify', {
    preHandler: requireRole('gi_issuer', 'cert_issuer', 'collector', 'exporter', 'admin'),
  }, async (req) => verifyCertificates(deps, VerifyCertificatesRequest.parse(req.body)));
}