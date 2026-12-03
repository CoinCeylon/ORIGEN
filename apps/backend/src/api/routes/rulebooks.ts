import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Product, RULEBOOKS } from '@cop/shared';

export async function rulebookRoutes(app: FastifyInstance) {
  app.get('/rulebooks/:product', async (req, reply) => {
    const { product } = z.object({ product: Product }).parse(req.params);
    const rulebook = RULEBOOKS[product];
    if (!rulebook) return reply.code(404).send({ error: 'NOT_FOUND', message: `No rulebook for ${product}` });
    return rulebook;
  });
}
