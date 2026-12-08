CREATE TABLE "accounts" (
	"address" text PRIMARY KEY NOT NULL,
	"pubkey" text,
	"first_seen_height" bigint,
	"last_seen_height" bigint,
	"ext_count" integer DEFAULT 0 NOT NULL,
	"nonce" bigint,
	"free" numeric,
	"reserved" numeric,
	"total" numeric,
	"roles" jsonb,
	"balance_checked_height" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"height" bigint PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"parent_hash" text NOT NULL,
	"state_root" text NOT NULL,
	"extrinsics_root" text NOT NULL,
	"timestamp_ms" bigint,
	"time" timestamp with time zone,
	"spec_version" integer NOT NULL,
	"extrinsic_count" integer NOT NULL,
	"event_count" integer NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chain_hourly" (
	"hour" timestamp with time zone NOT NULL,
	"blocks" integer NOT NULL,
	"extrinsics" integer NOT NULL,
	"events" integer NOT NULL,
	"undecoded" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chain_hourly_hour_pk" PRIMARY KEY("hour")
);
--> statement-breakpoint
CREATE TABLE "collector_checkpoints" (
	"name" text PRIMARY KEY NOT NULL,
	"last_value" text,
	"meta" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_channels" (
	"channel_id" text PRIMARY KEY NOT NULL,
	"payer" text,
	"provider" text,
	"model_hash" text,
	"opened_height" bigint,
	"opened_at" timestamp with time zone,
	"escrow_planck" numeric,
	"max_turns" integer,
	"max_duration_secs" integer,
	"status" text,
	"closed_height" bigint,
	"closed_at" timestamp with time zone,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_offers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"payload" jsonb NOT NULL,
	"signature_valid" boolean,
	"signature_type" text,
	"model_hash" text,
	"terms" jsonb,
	"expires_at" timestamp with time zone,
	"source" text NOT NULL,
	"first_observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_observed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"block_hash" text NOT NULL,
	"time" timestamp with time zone,
	"section" text NOT NULL,
	"method" text NOT NULL,
	"phase" text,
	"ext_index" integer,
	"data" jsonb,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_height_event_index_pk" PRIMARY KEY("height","event_index")
);
--> statement-breakpoint
CREATE TABLE "extrinsics" (
	"height" bigint NOT NULL,
	"ext_index" integer NOT NULL,
	"block_hash" text NOT NULL,
	"time" timestamp with time zone,
	"section" text NOT NULL,
	"method" text NOT NULL,
	"is_signed" boolean NOT NULL,
	"signer" text,
	"signer_pubkey" text,
	"signature_type" text,
	"tip" numeric,
	"args" jsonb,
	"success" boolean,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extrinsics_height_ext_index_pk" PRIMARY KEY("height","ext_index")
);
--> statement-breakpoint
CREATE TABLE "health_observations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"endpoint_id" bigint NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"latency_ms" integer,
	"method" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"endpoint_id" bigint,
	"title" text NOT NULL,
	"body" text,
	"severity" text DEFAULT 'info' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingestion_gaps" (
	"from_height" bigint,
	"to_height" bigint,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "ingestion_gaps_from_height_to_height_pk" PRIMARY KEY("from_height","to_height")
);
--> statement-breakpoint
CREATE TABLE "intelligence_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"entities" jsonb,
	"evidence" jsonb,
	"confidence" text,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_versions" (
	"model_hash" text PRIMARY KEY NOT NULL,
	"name" text,
	"repo" text,
	"revision" text,
	"precision" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "networks" (
	"genesis_hash" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"spec_name" text NOT NULL,
	"token_symbol" text NOT NULL,
	"token_decimals" integer NOT NULL,
	"ss58_prefix" integer NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"address" text PRIMARY KEY NOT NULL,
	"first_seen_height" bigint,
	"registered_height" bigint,
	"registration" jsonb,
	"declared_vram_gb" integer,
	"declared_gpus" integer,
	"calibration" jsonb,
	"calibration_height" bigint,
	"status" text DEFAULT 'seen' NOT NULL,
	"last_offer_at" timestamp with time zone,
	"last_settlement_height" bigint,
	"settlement_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runtime_metadata" (
	"spec_version" integer PRIMARY KEY NOT NULL,
	"block_hash" text NOT NULL,
	"block_height" bigint,
	"transaction_version" integer,
	"metadata_hex" text NOT NULL,
	"size_bytes" integer,
	"apis" jsonb,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_endpoints" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"channel_id" text NOT NULL,
	"kind" text NOT NULL,
	"amount_planck" numeric NOT NULL,
	"height" bigint NOT NULL,
	"time" timestamp with time zone,
	"section" text,
	"method" text,
	"ext_index" integer,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"genesis_hash" text,
	"head_height" bigint,
	"backfill_target" bigint,
	"chain_finalized" bigint,
	"active_rpc" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "accounts_total_idx" ON "accounts" USING btree ("total");--> statement-breakpoint
CREATE INDEX "blocks_hash_idx" ON "blocks" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "blocks_time_idx" ON "blocks" USING btree ("time");--> statement-breakpoint
CREATE INDEX "compute_channels_payer_idx" ON "compute_channels" USING btree ("payer");--> statement-breakpoint
CREATE INDEX "compute_channels_provider_idx" ON "compute_channels" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "compute_channels_open_idx" ON "compute_channels" USING btree ("opened_height");--> statement-breakpoint
CREATE INDEX "compute_offers_provider_idx" ON "compute_offers" USING btree ("provider","last_observed_at");--> statement-breakpoint
CREATE INDEX "compute_offers_model_idx" ON "compute_offers" USING btree ("model_hash");--> statement-breakpoint
CREATE INDEX "compute_offers_expiry_idx" ON "compute_offers" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "events_kind_idx" ON "events" USING btree ("section","method","height");--> statement-breakpoint
CREATE INDEX "events_ext_idx" ON "events" USING btree ("height","ext_index");--> statement-breakpoint
CREATE INDEX "extrinsics_signer_idx" ON "extrinsics" USING btree ("signer","height");--> statement-breakpoint
CREATE INDEX "extrinsics_call_idx" ON "extrinsics" USING btree ("section","method","height");--> statement-breakpoint
CREATE INDEX "extrinsics_block_hash_idx" ON "extrinsics" USING btree ("block_hash");--> statement-breakpoint
CREATE INDEX "health_obs_endpoint_idx" ON "health_observations" USING btree ("endpoint_id","observed_at");--> statement-breakpoint
CREATE INDEX "health_obs_time_idx" ON "health_observations" USING btree ("observed_at");--> statement-breakpoint
CREATE INDEX "intelligence_reports_time_idx" ON "intelligence_reports" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "providers_status_idx" ON "providers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "runtime_metadata_height_idx" ON "runtime_metadata" USING btree ("block_height");--> statement-breakpoint
CREATE INDEX "settlements_channel_idx" ON "settlements" USING btree ("channel_id","height");--> statement-breakpoint
CREATE INDEX "settlements_height_idx" ON "settlements" USING btree ("height");