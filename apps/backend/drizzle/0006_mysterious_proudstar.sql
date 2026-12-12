CREATE TABLE "ops"."alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"score" numeric(4, 3) NOT NULL,
	"reason" text NOT NULL,
	"reviewed" boolean DEFAULT false NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collector"."deliveries" ADD COLUMN "ai_score" numeric(4, 3);--> statement-breakpoint
ALTER TABLE "collector"."deliveries" ADD COLUMN "ai_flags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "alerts_reviewed_created_idx" ON "ops"."alerts" USING btree ("reviewed","created_at");