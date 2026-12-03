import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../../application/deps';
import { handleSmsReply } from '../../application/deliveries';

/** SMS simulator (design §9.5). Stands in for a real SMS gateway webhook. */
export async function smsRoutes(app: FastifyInstance, { deps }: { deps: Deps }) {
  app.post('/sms/inbound', async (req) => {
    const { phone, body } = z.object({ phone: z.string().min(7), body: z.string().max(160) }).parse(req.body);
    return handleSmsReply(deps, phone, body);
  });

  app.get('/sms/:phone', async (req) => {
    const { phone } = z.object({ phone: z.string().min(7) }).parse(req.params);
    return deps.store.listSms(phone);
  });
}
