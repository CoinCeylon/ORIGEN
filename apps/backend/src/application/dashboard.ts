import { Dashboard, RULEBOOKS, type Product } from '@cop/shared';
import { DomainError } from '../domain/errors';
import type { Deps } from './deps';

/**
 * GET /dashboard/:product (design §9.1 dashboard, §12.1): registered capacity vs proven exports and issuer activity.
 * Aggregates only; parsed through the shared schema so nothing private can leak into the public response.
 */
export async function getDashboard(deps: Deps, product: Product): Promise<Dashboard> {
  const rulebook = RULEBOOKS[product];
  if (!rulebook) throw new DomainError('NOT_FOUND', `No rulebook for ${product}`);
  const totals = await deps.store.dashboardTotals(product);
  const issuers = await Promise.all(totals.byIssuer.map(async (row) => {
    // The demo GI issuer is registered at contract deploy and has no issuer.issuers row.
    const issuer = await deps.store.findIssuer(row.issuerId);
    return {
      issuerId: row.issuerId,
      name: issuer?.name ?? row.issuerId,
      role: issuer?.role ?? rulebook.producerIssuerRole,
      credentialCount: row.credentialCount,
      revokedCount: row.revokedCount,
    };
  }));
  return Dashboard.parse({
    product,
    periodYear: Number(rulebook.period.current),
    capacityG: totals.capacityG,
    provenG: totals.provenG,
    producerCount: totals.producerCount,
    publishedBatchCount: totals.publishedBatchCount,
    openAlertCount: totals.openAlertCount,
    issuers,
  });
}
