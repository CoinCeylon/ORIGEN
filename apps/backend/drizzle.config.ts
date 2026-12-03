import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infrastructure/db/schema.ts',
  out: './drizzle',
  schemaFilter: ['issuer', 'collector', 'exporter', 'ops'],
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://cop:cop@localhost:5432/cop' },
});
