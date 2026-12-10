import { z } from 'zod';

try {
  process.loadEnvFile();
} catch {
}

const Env = z.object({
  PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().default('postgres://cop:cop@localhost:5433/cop'),
  CHAIN_MODE: z.enum(['mock', 'real']).default('mock'),
  CARDANO_MODE: z.enum(['mock', 'real']).optional(),
  DEMO_JWT_SECRET: z.string().min(8).default('dev-only-change-me'),
  AI_URL: z.string().default('http://localhost:8000'),
  STORAGE_DIR: z.string().default('./storage'),
  KEYSTORE_FILE: z.string().default('../../secrets/keystore.json.enc'),
  KEYSTORE_PASSPHRASE: z.string().default(''),
}).transform((v) => ({
  ...v,
  CARDANO_MODE: v.CARDANO_MODE ?? v.CHAIN_MODE,
}));

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return Env.parse(env);
}