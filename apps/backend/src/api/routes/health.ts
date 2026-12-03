import type { FastifyInstance } from 'fastify';
import type { Ports } from '../../application/ports';

export async function healthRoutes(app: FastifyInstance, opts: { ports: Ports }) {
  app.get('/health', async () => ({
    ok: true,
    chain: { midnight: opts.ports.origin.kind, cardano: opts.ports.registry.kind },
  }));
}
