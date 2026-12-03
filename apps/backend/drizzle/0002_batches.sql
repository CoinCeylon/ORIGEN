CREATE SCHEMA "exporter";
--> statement-breakpoint
CREATE TABLE "exporter"."batch_certificates" (
	"batch_id" text NOT NULL,
	"cert_id" text NOT NULL,
	CONSTRAINT "batch_certificates_batch_id_cert_id_pk" PRIMARY KEY("batch_id","cert_id")
);
--> statement-breakpoint
CREATE TABLE "exporter"."batch_deliveries" (
	"batch_id" text NOT NULL,
	"delivery_id" uuid NOT NULL,
	"slot" smallint NOT NULL,
	"nullifier" char(64),
	CONSTRAINT "batch_deliveries_batch_id_slot_pk" PRIMARY KEY("batch_id","slot"),
	CONSTRAINT "batch_deliveries_delivery_id_unique" UNIQUE("delivery_id"),
	CONSTRAINT "batch_deliveries_nullifier_unique" UNIQUE("nullifier"),
	CONSTRAINT "slot_range" CHECK ("exporter"."batch_deliveries"."slot" between 0 and 9)
);
--> statement-breakpoint
CREATE TABLE "exporter"."batches" (
	"id" text PRIMARY KEY NOT NULL,
	"exporter_id" text NOT NULL,
	"product" text NOT NULL,
	"weight_g" bigint NOT NULL,
	"destination" text NOT NULL,
	"loss_bp" integer NOT NULL,
	"status" text NOT NULL,
	"claims" jsonb,
	"checks" jsonb,
	"cert_results_hash" char(64),
	"batch_id_hash" char(64) NOT NULL,
	"fingerprint" char(64),
	"midnight_tx" text,
	"cardano_tx" text,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batches_batch_id_hash_unique" UNIQUE("batch_id_hash")
);
--> statement-breakpoint
CREATE TABLE "exporter"."exporters" (
	"id" text PRIMARY KEY NOT NULL,
	"ed25519_pk" char(64) NOT NULL,
	"ed25519_sk" char(64) NOT NULL,
	"cardano_tx" text
);
--> statement-breakpoint
CREATE TABLE "exporter"."purchases" (
	"delivery_id" uuid PRIMARY KEY NOT NULL,
	"exporter_id" text NOT NULL,
	"purchased_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exporter"."batch_certificates" ADD CONSTRAINT "batch_certificates_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "exporter"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter"."batch_certificates" ADD CONSTRAINT "batch_certificates_cert_id_certificates_cert_id_fk" FOREIGN KEY ("cert_id") REFERENCES "issuer"."certificates"("cert_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter"."batch_deliveries" ADD CONSTRAINT "batch_deliveries_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "exporter"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter"."batch_deliveries" ADD CONSTRAINT "batch_deliveries_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "collector"."deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter"."purchases" ADD CONSTRAINT "purchases_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "collector"."deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batches_exporter_status_idx" ON "exporter"."batches" USING btree ("exporter_id","status");