-- Runs once, on first start of an empty Postgres volume.
-- One schema per simulated organisation (design doc §10.1).
CREATE SCHEMA IF NOT EXISTS issuer;
CREATE SCHEMA IF NOT EXISTS collector;
CREATE SCHEMA IF NOT EXISTS exporter;
CREATE SCHEMA IF NOT EXISTS ops;
-- "public" exists by default.
