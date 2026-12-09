import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../../config';
import type { Deps } from '../../application/deps';
import { handleSmsReply } from '../../application/deliveries';

export async function smsRoutes(
  app: FastifyInstance,
  { deps, config }: { deps: Deps; config: Config },
) {
  app.post(
    '/sms/inbound',
    {
      config: { rateLimit: { max: config.RATE_LIMIT_SMS ?? 20, timeWindow: '1 minute' } },    },
    async (req) => {
      const { phone, body } = z.object({ phone: z.string().min(7), body: z.string().max(160) }).parse(req.body);
      return handleSmsReply(deps, phone, body);
    },
  );

  app.get('/sms/:phone', async (req) => {
    const { phone } = z.object({ phone: z.string().min(7) }).parse(req.params);
    return deps.store.listSms(phone);
  });
}