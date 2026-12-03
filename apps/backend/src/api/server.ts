import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { ZodError } from 'zod';
import type { Config } from '../config';
import type { Deps } from '../application/deps';
import { DomainError } from '../domain/errors';
import { healthRoutes } from './routes/health';
import { rulebookRoutes } from './routes/rulebooks';
import { demoRoutes } from './routes/demo';
import { credentialRoutes } from './routes/credentials';
import { deliveryRoutes } from './routes/deliveries';
import { smsRoutes } from './routes/sms';
import { issuerRoutes } from './routes/issuers';
import { certificateRoutes } from './routes/certificates';
import { batchRoutes } from './routes/batches';

/** Builds the app without starting it, so tests can call app.inject(). */
export async function buildServer(config: Config, deps: Deps) {
  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
      redact: ['req.headers.authorization', '*.growerPhone', '*.secret', '*.salt'],
    },
  });

  await app.register(cors, { origin: config.WEB_ORIGIN });
  await app.register(jwt, { secret: config.DEMO_JWT_SECRET });

  // One error handler: every failure leaves the API in one predictable shape.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'VALIDATION', issues: err.issues });
    }
    if (err instanceof DomainError) {
      const status = ['NOT_FOUND', 'CARDANO_RECORD_MISSING'].includes(err.code) ? 404 : err.code === 'DUPLICATE' ? 409 : 422;
      return reply.code(status).send({ error: err.code, message: err.message });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'INTERNAL', message: 'Something went wrong' });
  });

  await app.register(healthRoutes, { ports: deps.ports });
  await app.register(rulebookRoutes);
  await app.register(demoRoutes);
  await app.register(credentialRoutes, { deps });
  await app.register(deliveryRoutes, { deps });
  await app.register(smsRoutes, { deps });
  await app.register(issuerRoutes, { deps });
  await app.register(certificateRoutes, { deps });
  await app.register(batchRoutes, { deps, config });

  return app;
}
