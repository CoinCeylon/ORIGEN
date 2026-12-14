import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import type { Config } from '../config';
import type { Deps } from '../application/deps';
import { DomainError } from '../domain/errors';
import { startChainReader } from '../infrastructure/cardano/chain-reader';
import { healthRoutes } from './routes/health';
import { rulebookRoutes } from './routes/rulebooks';
import { demoRoutes } from './routes/demo';
import { credentialRoutes } from './routes/credentials';
import { deliveryRoutes } from './routes/deliveries';
import { smsRoutes } from './routes/sms';
import { issuerRoutes } from './routes/issuers';
import { certificateRoutes } from './routes/certificates';
import { batchRoutes } from './routes/batches';
import { alertRoutes } from './routes/alerts';
import { dashboardRoutes } from './routes/dashboard';

export async function buildServer(config: Config, deps: Deps, logStream?: NodeJS.WritableStream) {
  const redact = ['req.headers.authorization', '*.growerPhone', '*.phone', 'req.body.phone', '*.secret', '*.salt'];
  const app = Fastify({
    logger: logStream
      ? { level: 'info', redact, stream: logStream }
      : { level: process.env.NODE_ENV === 'test' ? 'silent' : 'info', redact },
  });

  await app.register(cors, { origin: config.WEB_ORIGIN });
  await app.register(jwt, { secret: config.DEMO_JWT_SECRET });
  // Certificate PDFs arrive as one multipart file part (POST /certificates).
  await app.register(multipart, { limits: { fileSize: 5_000_000, files: 1, fields: 20 } });
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'VALIDATION', issues: err.issues });
    }
    if (err instanceof DomainError) {
      const status = ['NOT_FOUND', 'CARDANO_RECORD_MISSING'].includes(err.code) ? 404 : err.code === 'DUPLICATE' ? 409 : 422;
      return reply.code(status).send({ error: err.code, message: err.message });
    }
    const statusCode = (err as { statusCode?: number } | null)?.statusCode;
    if (statusCode === 429) {
      return reply.code(429).send({ error: 'RATE_LIMITED', message: 'Too many requests' });
    }
    // Fastify / plugin client errors (bad JSON, wrong content type, file too large) keep their 4xx status.
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({ error: 'VALIDATION', message: err instanceof Error ? err.message : 'Bad request' });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'INTERNAL', message: 'Something went wrong' });
  });

  // Real Cardano: verification reads public.chain_records, which this reader keeps fresh.
  if (deps.ports.registry.kind === 'real') {
    const stopReader = startChainReader(deps.ports.registry, deps.store, app.log);
    app.addHook('onClose', async () => stopReader());
  }
  if (deps.ports.origin.kind === 'real' && deps.ports.origin.close) {
    app.addHook('onClose', async () => deps.ports.origin.close!());
  }

  await app.register(healthRoutes, { ports: deps.ports });
  await app.register(rulebookRoutes);
  await app.register(demoRoutes);
  await app.register(credentialRoutes, { deps });
  await app.register(deliveryRoutes, { deps });
  await app.register(smsRoutes, { deps, config });
  await app.register(issuerRoutes, { deps });
  await app.register(certificateRoutes, { deps });
  await app.register(batchRoutes, { deps, config });
  await app.register(alertRoutes, { deps });
  await app.register(dashboardRoutes, { deps });

  return app;
}
