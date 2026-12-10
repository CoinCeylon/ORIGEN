CREATE TABLE "chain_records" (
	"tx_hash" text NOT NULL,
	"idx" integer NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"signer_ok" boolean NOT NULL,
	"sig_ok" boolean NOT NULL,
	"block_time" timestamp with time zone,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chain_records_tx_hash_idx_pk" PRIMARY KEY("tx_hash","idx")
);
--> statement-breakpoint
ALTER TABLE "issuer"."certificates" ADD COLUMN "document_path" text;--> statement-breakpoint
CREATE INDEX "chain_records_type_block_time_idx" ON "chain_records" USING btree ("type","block_time");