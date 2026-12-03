-- Runs once, on first start of an empty Postgres volume.
-- Schemas (issuer, collector, exporter, ops) and tables are created by the
-- backend's Drizzle migrations (apps/backend/drizzle), not here.
SELECT 1;
