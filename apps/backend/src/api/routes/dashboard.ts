import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Product } from '@cop/shared';
import type { Deps } from '../../application/deps';
import { getDashboard } from '../../application/dashboard';

/** Public, like /verify: aggregates only. */
export async function dashboardRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.get('/dashboard/:product', async (req) => {
    const { product } = z.object({ product: Product }).parse(req.params);
    return getDashboard(deps, product);
  });
}
