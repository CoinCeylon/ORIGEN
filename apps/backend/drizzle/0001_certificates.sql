CREATE TABLE "issuer"."certificates" (
	"cert_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"issuer_id" text NOT NULL,
	"holder_id" text NOT NULL,
	"product" text NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_batch_id" text,
	"valid_from" date NOT NULL,
	"valid_until" date NOT NULL,
	"document_sha256" char(64) NOT NULL,
	"payload_sha256" char(64) NOT NULL,
	"signature" char(128) NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"cardano_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issuer"."issuers" (
	"id" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"product" text NOT NULL,
	"name" text NOT NULL,
	"ed25519_pk" char(64) NOT NULL,
	"ed25519_sk" char(64) NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"cardano_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issuer"."certificates" ADD CONSTRAINT "certificates_issuer_id_issuers_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "issuer"."issuers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "certificates_holder_idx" ON "issuer"."certificates" USING btree ("holder_id");