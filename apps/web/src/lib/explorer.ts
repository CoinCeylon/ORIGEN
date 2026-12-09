/**
 * Explorer links for public chain records. Base URLs come from NEXT_PUBLIC_ env vars (see .env.example);
 * the transaction id is appended. Mock-mode ids (ada_…, mn_…) never get a link.
 */
export type Chain = 'cardano' | 'midnight';

const BASE: Record<Chain, string> = {
  cardano: process.env.NEXT_PUBLIC_CARDANO_EXPLORER_TX_URL ?? 'https://preprod.cardanoscan.io/transaction/',
  midnight: process.env.NEXT_PUBLIC_MIDNIGHT_EXPLORER_TX_URL ?? '',
};

const MOCK_PREFIX: Record<Chain, string> = { cardano: 'ada_', midnight: 'mn_' };

export const isMockTx = (chain: Chain, id: string) => id.startsWith(MOCK_PREFIX[chain]);

export function explorerTxUrl(chain: Chain, id: string): string | null {
  if (!id || isMockTx(chain, id) || !BASE[chain]) return null;
  return `${BASE[chain]}${encodeURIComponent(id)}`;
}
