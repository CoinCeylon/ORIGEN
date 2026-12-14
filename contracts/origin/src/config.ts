// Copied from midnightntwrk/example-hello-world (src/config.ts, Apache-2.0).
// Local network only (pnpm chain:up). Same variable names as apps/backend/.env.example.
export type NetworkConfig = {
  networkId: string;
  indexer: string;
  indexerWS: string;
  node: string;
  nodeWS: string;
  proofServer: string;
};

const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

export function getConfig(): NetworkConfig {
  const node = env('MIDNIGHT_NODE_URL', 'http://127.0.0.1:9944');
  return {
    networkId: env('MIDNIGHT_NETWORK', 'undeployed'),
    indexer: env('MIDNIGHT_INDEXER_URL', 'http://127.0.0.1:8088/api/v4/graphql'),
    indexerWS: env('MIDNIGHT_INDEXER_WS_URL', 'ws://127.0.0.1:8088/api/v4/graphql/ws'),
    node,
    nodeWS: node.replace(/^http/, 'ws'),
    proofServer: env('PROOF_SERVER_URL', 'http://127.0.0.1:6300'),
  };
}

// Pre-funded genesis wallet of the local dev chain (public, local only).
export const LOCAL_GENESIS_SEED = '0000000000000000000000000000000000000000000000000000000000000001';
// Public development-only values. Never use outside the local undeployed network.
export const LOCAL_DEV_ADMIN_SECRET = 'c0'.repeat(32);
export const LOCAL_DEV_STATE_PASSWORD = 'Origin-Local-Only-Password';
