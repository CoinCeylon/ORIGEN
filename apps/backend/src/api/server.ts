import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { ZodError } from 'zod';
import type { Config } from '../config';
import type { Ports } from '../application/ports';
import { DomainError } from '../domain/errors';
import { healthRoutes } from './routes/health';
import { rulebookRoutes } from './routes/rulebooks';
import { demoRoutes } from './routes/demo';

/** Builds the app without starting it, so tests can call app.inject(). */
export async function buildServer(config: Config, ports: Ports) {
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
      return reply.code(422).send({ error: err.code, message: err.message });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'INTERNAL', message: 'Something went wrong' });
  });

  await app.register(healthRoutes, { ports });
  await app.register(rulebookRoutes);
  await app.register(demoRoutes);

  return app;
}
