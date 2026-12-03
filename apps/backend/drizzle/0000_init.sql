CREATE SCHEMA "collector";
--> statement-breakpoint
CREATE SCHEMA "issuer";
--> statement-breakpoint
CREATE SCHEMA "ops";
--> statement-breakpoint
CREATE TABLE "collector"."deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"delivery_code" text NOT NULL,
	"producer_code" text NOT NULL,
	"collector_id" text NOT NULL,
	"grams" bigint NOT NULL,
	"delivery_date" date NOT NULL,
	"status" text NOT NULL,
	"delivery_secret" char(64),
	"delivery_commit" char(64),
	"leaf_index" integer,
	"midnight_tx" text,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliveries_delivery_code_unique" UNIQUE("delivery_code"),
	CONSTRAINT "deliveries_delivery_commit_unique" UNIQUE("delivery_commit"),
	CONSTRAINT "grams_positive" CHECK ("collector"."deliveries"."grams" > 0)
);
--> statement-breakpoint
CREATE TABLE "collector"."producer_totals" (
	"producer_code" text PRIMARY KEY NOT NULL,
	"total_g" bigint NOT NULL,
	"total_salt" char(64) NOT NULL,
	"total_commit" char(64) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issuer"."producers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"producer_code" text NOT NULL,
	"product" text NOT NULL,
	"district_id" smallint NOT NULL,
	"land_size_acres" numeric(6, 2) NOT NULL,
	"capacity_g" bigint NOT NULL,
	"gi_eligible" boolean NOT NULL,
	"smallholder" boolean NOT NULL,
	"period_year" smallint NOT NULL,
	"grower_phone" text NOT NULL,
	"grower_pk" char(64) NOT NULL,
	"grower_secret" char(64) NOT NULL,
	"cred_salt" char(64) NOT NULL,
	"cred_commit" char(64) NOT NULL,
	"producer_key" char(64) NOT NULL,
	"leaf_index" integer,
	"issuer_id" text NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	"ai_check" jsonb,
	"midnight_tx" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "producers_producer_code_unique" UNIQUE("producer_code"),
	CONSTRAINT "producers_cred_commit_unique" UNIQUE("cred_commit"),
	CONSTRAINT "producers_producer_key_unique" UNIQUE("producer_key"),
	CONSTRAINT "capacity_positive" CHECK ("issuer"."producers"."capacity_g" > 0)
);
--> statement-breakpoint
CREATE TABLE "ops"."sms_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone" text NOT NULL,
	"direction" text NOT NULL,
	"body" text NOT NULL,
	"delivery_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collector"."deliveries" ADD CONSTRAINT "deliveries_producer_code_producers_producer_code_fk" FOREIGN KEY ("producer_code") REFERENCES "issuer"."producers"("producer_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector"."producer_totals" ADD CONSTRAINT "producer_totals_producer_code_producers_producer_code_fk" FOREIGN KEY ("producer_code") REFERENCES "issuer"."producers"("producer_code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliveries_producer_status_idx" ON "collector"."deliveries" USING btree ("producer_code","status");--> statement-breakpoint
CREATE INDEX "deliveries_collector_date_idx" ON "collector"."deliveries" USING btree ("collector_id","delivery_date");