import { z } from 'zod';

// Load apps/backend/.env if it exists (Node 22 built-in, no dotenv needed).
try {
  process.loadEnvFile();
} catch {
  // no .env file: rely on real environment variables
}

const Env = z.object({
  PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().default('postgres://cop:cop@localhost:5433/cop'),
  CHAIN_MODE: z.enum(['mock', 'real']).default('mock'),
  // Per-chain switch (ADR 0004). Unset = follow CHAIN_MODE.
  CARDANO_MODE: z.enum(['mock', 'real']).optional(),
  MIDNIGHT_MODE: z.enum(['mock', 'real']).optional(),
  MIDNIGHT_NETWORK: z.string().default('undeployed'),
  MIDNIGHT_NODE_URL: z.string().default('http://localhost:9944'),
  MIDNIGHT_INDEXER_URL: z.string().default('http://localhost:8088/api/v4/graphql'),
  MIDNIGHT_INDEXER_WS_URL: z.string().default('ws://localhost:8088/api/v4/graphql/ws'),
  PROOF_SERVER_URL: z.string().default('http://localhost:6300'),
  MIDNIGHT_CONTRACT_ADDRESS: z.string().optional(),
  PRIVATE_STATE_DIR: z.string().default('./.midnight-state'),
  COP_PRIVATE_STATE_PASSWORD: z.string().default(''),
  DEMO_JWT_SECRET: z.string().min(8).default('dev-only-change-me'),
  AI_MODE: z.enum(['mock', 'real']).default('mock'),
  AI_URL: z.string().default('http://localhost:8000'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  STORAGE_DIR: z.string().default('./storage'),
  RATE_LIMIT_VERIFY: z.coerce.number().int().default(60),
  RATE_LIMIT_SMS: z.coerce.number().int().default(20),
  KEYSTORE_FILE: z.string().default('../../secrets/keystore.json.enc'),
  KEYSTORE_PASSPHRASE: z.string().default(''),
}).transform((v) => ({
  ...v,
  CARDANO_MODE: v.CARDANO_MODE ?? v.CHAIN_MODE,
  MIDNIGHT_MODE: v.MIDNIGHT_MODE ?? v.CHAIN_MODE,
}));

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return Env.parse(env);
}
