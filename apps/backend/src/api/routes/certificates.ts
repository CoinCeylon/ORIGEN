import type { FastifyInstance } from 'fastify';
import '@fastify/multipart';
import { z } from 'zod';
import { IssueCertificateRequest, VerifyCertificatesRequest } from '@cop/shared';
import type { Deps } from '../../application/deps';
import {
  issueCertificate, setCertificateStatus, toCertificate, verifyCertificates,
} from '../../application/certificates';
import { requireRole } from '../auth';

/** The multipart text fields of POST /certificates; scope arrives as a JSON string. */
const IssueFields = IssueCertificateRequest.omit({ documentBase64: true }).extend({
  scope: z.string().transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'scope must be JSON' });
      return z.NEVER;
    }
  }).pipe(IssueCertificateRequest.shape.scope),
});

const isPdf = (bytes: Buffer) => bytes.subarray(0, 5).toString('latin1') === '%PDF-';

export async function certificateRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  // A certificate issuer acts as its own issuer: token partyId = issuerId.
  // Multipart form: the fields of IssueCertificateRequest plus the PDF as a `file` part.
  app.post('/certificates', { preHandler: requireRole('cert_issuer') }, async (req, reply) => {
    const fields: Record<string, string> = {};
    let pdf: Buffer | null = null;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        const bytes = await part.toBuffer();
        if (part.fieldname === 'file') pdf = bytes;
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
    if (!pdf || pdf.length === 0) {
      return reply.code(400).send({ error: 'VALIDATION', message: 'The certificate PDF (file) is required' });
    }
    if (!isPdf(pdf)) return reply.code(400).send({ error: 'VALIDATION', message: 'The file must be a PDF' });

    const parsed = IssueFields.parse(fields);
    return reply.code(201).send(await issueCertificate(deps, req.user.partyId, {
      ...parsed, documentBase64: pdf.toString('base64'),
    }));
  });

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
