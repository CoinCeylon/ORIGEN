ALTER TABLE "issuer"."producers" DROP COLUMN "grower_secret";
--> statement-breakpoint
ALTER TABLE "issuer"."producers" ALTER COLUMN "cred_salt" TYPE text USING "cred_salt"::text;
--> statement-breakpoint
ALTER TABLE "collector"."deliveries" ALTER COLUMN "delivery_secret" TYPE text USING "delivery_secret"::text;
--> statement-breakpoint
ALTER TABLE "collector"."producer_totals" ALTER COLUMN "total_salt" TYPE text USING "total_salt"::text;
--> statement-breakpoint
ALTER TABLE "issuer"."issuers" DROP COLUMN "ed25519_sk";
--> statement-breakpoint
ALTER TABLE "exporter"."exporters" DROP COLUMN "ed25519_sk";
