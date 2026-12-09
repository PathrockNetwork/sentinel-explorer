CREATE TABLE "agent_identities" (
	"agent_id" text PRIMARY KEY NOT NULL,
	"owner" text,
	"name" text,
	"did" text,
	"agent_type" text,
	"status" text,
	"verified_by" text,
	"verified_height" bigint,
	"reputation_score" integer,
	"tasks_completed" integer DEFAULT 0 NOT NULL,
	"task_failures" integer DEFAULT 0 NOT NULL,
	"task_volume_planck" numeric DEFAULT '0' NOT NULL,
	"registered_height" bigint,
	"updated_height" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_sessions" (
	"owner" text NOT NULL,
	"delegate" text NOT NULL,
	"created_height" bigint NOT NULL,
	"created_at" timestamp with time zone,
	"spending_cap_planck" numeric,
	"per_tx_limit_planck" numeric,
	"daily_cap_planck" numeric,
	"expires_at_block" bigint,
	"calls_executed" integer DEFAULT 0 NOT NULL,
	"spent_planck" numeric DEFAULT '0' NOT NULL,
	"status" text,
	"status_height" bigint,
	"last_height" bigint NOT NULL,
	CONSTRAINT "agent_sessions_owner_delegate_pk" PRIMARY KEY("owner","delegate")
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
	"fees_planck" numeric DEFAULT '0' NOT NULL,
	"tips_planck" numeric DEFAULT '0' NOT NULL,
	"transfers" integer DEFAULT 0 NOT NULL,
	"signers" integer DEFAULT 0 NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chain_hourly" (
	"hour" timestamp with time zone NOT NULL,
	"blocks" integer NOT NULL,
	"extrinsics" integer NOT NULL,
	"events" integer NOT NULL,
	"transfers" integer NOT NULL,
	"fees_planck" numeric NOT NULL,
	"tips_planck" numeric NOT NULL,
	"signers" integer NOT NULL,
	CONSTRAINT "chain_hourly_hour_pk" PRIMARY KEY("hour")
);
--> statement-breakpoint
CREATE TABLE "chain_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"height" bigint NOT NULL,
	"block_hash" text NOT NULL,
	"data" jsonb NOT NULL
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
	"kind" text,
	"payer" text,
	"provider" text,
	"escrow_planck" numeric,
	"opened_height" bigint,
	"opened_at" timestamp with time zone,
	"opened_ext_index" integer,
	"open_method" text,
	"measured_root" text,
	"model_hash" text,
	"precision" text,
	"agent_key" text,
	"enclave_key" text,
	"max_turns" integer,
	"max_duration_blocks" integer,
	"reattest_every" integer,
	"settlement_class" text,
	"fee_profile" integer,
	"assurance_class" text,
	"offer_key" text,
	"offer_nonce" text,
	"offer_expiry_block" bigint,
	"calibration" jsonb,
	"forward" jsonb,
	"ack_deadline_block" bigint,
	"status" text,
	"status_height" bigint,
	"status_event_index" integer,
	"refund_reason" text,
	"closed_height" bigint,
	"closed_at" timestamp with time zone,
	"settlement_kind" text,
	"final_root" text,
	"settlement_posted_height" bigint,
	"challenge_end_block" bigint,
	"aggregate_gn" numeric,
	"cooperative" boolean,
	"cert_commitment" text,
	"turns_committed" integer,
	"evidence_count" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_events" (
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"block_hash" text NOT NULL,
	"time" timestamp with time zone,
	"section" text NOT NULL,
	"method" text NOT NULL,
	"channel_id" text,
	"provider" text,
	"payer" text,
	"ext_index" integer,
	"ext_signer" text,
	"data" jsonb,
	CONSTRAINT "compute_events_height_event_index_pk" PRIMARY KEY("height","event_index")
);
--> statement-breakpoint
CREATE TABLE "compute_hourly" (
	"hour" timestamp with time zone NOT NULL,
	"channels_opened" integer NOT NULL,
	"channels_settled" integer NOT NULL,
	"channels_refunded" integer NOT NULL,
	"channels_voided" integer NOT NULL,
	"payment_planck" numeric NOT NULL,
	"burn_planck" numeric NOT NULL,
	"refund_planck" numeric NOT NULL,
	"slash_planck" numeric NOT NULL,
	"escrow_locked_planck" numeric NOT NULL,
	"evidence_registered" integer NOT NULL,
	"offers_accepted" integer NOT NULL,
	"offers_failed" integer NOT NULL,
	"payers" integer NOT NULL,
	"miners" integer NOT NULL,
	CONSTRAINT "compute_hourly_hour_pk" PRIMARY KEY("hour")
);
--> statement-breakpoint
CREATE TABLE "compute_offers" (
	"offer_key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"model_hash" text NOT NULL,
	"precision_index" smallint NOT NULL,
	"precision" text NOT NULL,
	"enclave_key" text NOT NULL,
	"min_escrow_planck" numeric NOT NULL,
	"max_turns" integer NOT NULL,
	"max_duration_blocks" integer NOT NULL,
	"reattest_every" integer NOT NULL,
	"capacity_hint" integer NOT NULL,
	"expiry_block" bigint NOT NULL,
	"nonce" text NOT NULL,
	"fee_profile" smallint,
	"forward" jsonb,
	"payload" jsonb NOT NULL,
	"signature_hex" text,
	"signature_valid" boolean,
	"signature_method" text,
	"acceptance_valid" boolean,
	"source" text NOT NULL,
	"first_source" text NOT NULL,
	"first_seen_height" bigint,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_height" bigint,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"state" text DEFAULT 'live' NOT NULL,
	"state_checked_at" timestamp with time zone,
	"uses_accepted" integer DEFAULT 0 NOT NULL,
	"uses_failed" integer DEFAULT 0 NOT NULL,
	"venue" jsonb,
	"reported_facts" jsonb
);
--> statement-breakpoint
CREATE TABLE "dirty_hours" (
	"hour" timestamp with time zone PRIMARY KEY NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"channel_id" text NOT NULL,
	"opened_height" bigint NOT NULL,
	"opened_at" timestamp with time zone,
	"challenger" text,
	"contested_turn" integer,
	"bisections" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"status_height" bigint NOT NULL,
	"resolved_height" bigint,
	CONSTRAINT "disputes_channel_id_opened_height_pk" PRIMARY KEY("channel_id","opened_height")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"block_hash" text NOT NULL,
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
	"section" text NOT NULL,
	"method" text NOT NULL,
	"is_signed" boolean NOT NULL,
	"signer" text,
	"signer_pubkey" text,
	"tip" numeric,
	"args" jsonb,
	"nested" jsonb,
	"success" boolean,
	"error" text,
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
	"severity" text DEFAULT 'degraded' NOT NULL,
	"origin" text DEFAULT 'probe' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"failed_probes" integer,
	"source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingestion_gaps" (
	"from_height" bigint NOT NULL,
	"to_height" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "ingestion_gaps_from_height_to_height_pk" PRIMARY KEY("from_height","to_height")
);
--> statement-breakpoint
CREATE TABLE "intelligence_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text,
	"kind" text DEFAULT 'analysis' NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"entities" jsonb,
	"evidence" jsonb,
	"confidence" text,
	"methodology" text,
	"first_observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intelligence_reports_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "metric_definitions" (
	"key" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"label" text NOT NULL,
	"description" text NOT NULL,
	"unit" text NOT NULL,
	"includes" jsonb,
	"excludes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_hourly" (
	"model_hash" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"payers" integer NOT NULL,
	"miners" integer NOT NULL,
	"channels_opened" integer NOT NULL,
	"channels_settled" integer NOT NULL,
	"channels_refunded" integer NOT NULL,
	"payment_planck" numeric NOT NULL,
	"refund_planck" numeric NOT NULL,
	"escrow_locked_planck" numeric NOT NULL,
	"work_gn" numeric NOT NULL,
	CONSTRAINT "model_hourly_model_hash_hour_pk" PRIMARY KEY("model_hash","hour")
);
--> statement-breakpoint
CREATE TABLE "models" (
	"model_hash" text PRIMARY KEY NOT NULL,
	"registry_name" text,
	"registry_version" text,
	"publisher" text,
	"registered_height" bigint,
	"verified_height" bigint,
	"deprecated_height" bigint,
	"revoked_height" bigint,
	"registry" jsonb,
	"registry_status" text,
	"architecture" text,
	"params_billion" integer,
	"supported_precisions" jsonb,
	"gflops_per_token" numeric,
	"min_vram_gb" integer,
	"online_miner_count" integer,
	"avg_price_per_gflop_planck" numeric,
	"avg_latency_ms" numeric,
	"p99_latency_ms" numeric,
	"task_success_rate_ppm" integer,
	"total_tasks_completed" numeric,
	"total_gflops_consumed" numeric,
	"market" jsonb,
	"stats" jsonb,
	"measured_roots" jsonb,
	"snapshot_at" timestamp with time zone,
	"gateway_listed" boolean DEFAULT false NOT NULL,
	"gateway_id" text,
	"gateway" jsonb,
	"gateway_first_seen_at" timestamp with time zone,
	"gateway_last_seen_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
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
CREATE TABLE "offer_observations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"offer_key" text NOT NULL,
	"source" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_height" bigint,
	"unexpired" boolean,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "offer_uses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"offer_key" text NOT NULL,
	"channel_id" text,
	"height" bigint NOT NULL,
	"ext_index" integer NOT NULL,
	"time" timestamp with time zone,
	"outcome" text NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "provider_hourly" (
	"provider" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"payers" integer NOT NULL,
	"models" integer NOT NULL,
	"channels_opened" integer NOT NULL,
	"channels_settled" integer NOT NULL,
	"channels_refunded" integer NOT NULL,
	"channels_voided" integer NOT NULL,
	"payment_planck" numeric NOT NULL,
	"refund_planck" numeric NOT NULL,
	"slash_planck" numeric NOT NULL,
	"work_gn" numeric NOT NULL,
	"evidence_registered" integer NOT NULL,
	"disputes_opened" integer NOT NULL,
	"fraud_upheld" integer NOT NULL,
	"failed_acks" integer NOT NULL,
	"offer_opens_failed" integer NOT NULL,
	"offers_accepted" integer NOT NULL,
	"ghost_completed" integer NOT NULL,
	"ghost_expired" integer NOT NULL,
	"ghost_incorrect" integer NOT NULL,
	"rewards_planck" numeric NOT NULL,
	"slashed_planck" numeric NOT NULL,
	CONSTRAINT "provider_hourly_provider_hour_pk" PRIMARY KEY("provider","hour")
);
--> statement-breakpoint
CREATE TABLE "provider_models" (
	"provider" text NOT NULL,
	"model_hash" text NOT NULL,
	"gpu_model" text,
	"vram_gb" integer,
	"tee_type" text,
	"status" text,
	"registered_height" bigint,
	"updated_height" bigint NOT NULL,
	CONSTRAINT "provider_models_provider_model_hash_pk" PRIMARY KEY("provider","model_hash")
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"address" text PRIMARY KEY NOT NULL,
	"first_seen_height" bigint,
	"last_seen_height" bigint,
	"registered_height" bigint,
	"registered_at" timestamp with time zone,
	"self_stake_planck" numeric,
	"delegated_stake_planck" numeric,
	"commission_rate_ppb" integer,
	"is_active" boolean,
	"total_rewards_earned_planck" numeric,
	"retired_height" bigint,
	"attested_inventory" jsonb,
	"attested_gpu_count" integer,
	"benchmark_cap" jsonb,
	"calibration_version" integer,
	"cap_gflops_per_sec" numeric,
	"assurance_tier" text,
	"hardware_fingerprint" text,
	"blacklisted" boolean DEFAULT false NOT NULL,
	"snapshot_at" timestamp with time zone,
	"endpoint" text,
	"endpoint_ad" jsonb,
	"endpoint_verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_evidence" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"locator" text NOT NULL,
	"block_height" bigint,
	"block_hash" text,
	"event_index" integer,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_at" timestamp with time zone,
	"payload" jsonb,
	"validation_status" text DEFAULT 'verified' NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "reward_records" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"recipient" text,
	"amount_planck" numeric NOT NULL,
	"gn_contribution" numeric,
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"time" timestamp with time zone,
	"detail" jsonb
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
	"key" text NOT NULL,
	"label" text NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"method" text NOT NULL,
	"interval_seconds" integer DEFAULT 60 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_endpoints_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"channel_id" text,
	"kind" text NOT NULL,
	"field" text NOT NULL,
	"amount_planck" numeric NOT NULL,
	"counterparty" text,
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"time" timestamp with time zone,
	"section" text NOT NULL,
	"method" text NOT NULL,
	"ext_index" integer
);
--> statement-breakpoint
CREATE TABLE "slashing_records" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"subject" text,
	"channel_id" text,
	"reason" text,
	"amount_planck" numeric NOT NULL,
	"blacklisted" boolean,
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"time" timestamp with time zone,
	"method" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_observations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"url" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"http_status" integer,
	"sha256" text,
	"body" jsonb,
	"summary" jsonb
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
CREATE TABLE "transfers" (
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"time" timestamp with time zone,
	"from_address" text NOT NULL,
	"to_address" text NOT NULL,
	"amount_planck" numeric NOT NULL,
	CONSTRAINT "transfers_height_event_index_pk" PRIMARY KEY("height","event_index")
);
--> statement-breakpoint
CREATE TABLE "validators" (
	"address" text PRIMARY KEY NOT NULL,
	"total_stake_planck" numeric,
	"self_stake_planck" numeric,
	"delegated_stake_planck" numeric,
	"performance_score" integer,
	"epoch_joined" bigint,
	"commission_rate_ppb" integer,
	"blacklisted" boolean,
	"active" boolean DEFAULT false NOT NULL,
	"consensus" boolean DEFAULT false NOT NULL,
	"first_seen_height" bigint,
	"snapshot_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "voucher_records" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"instrument" text NOT NULL,
	"beneficiary" text,
	"amount_planck" numeric NOT NULL,
	"height" bigint NOT NULL,
	"event_index" integer NOT NULL,
	"time" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "agent_identities_owner_idx" ON "agent_identities" USING btree ("owner");--> statement-breakpoint
CREATE INDEX "agent_sessions_delegate_idx" ON "agent_sessions" USING btree ("delegate","created_height");--> statement-breakpoint
CREATE INDEX "blocks_hash_idx" ON "blocks" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "blocks_time_idx" ON "blocks" USING btree ("time");--> statement-breakpoint
CREATE INDEX "chain_snapshots_time_idx" ON "chain_snapshots" USING btree ("observed_at");--> statement-breakpoint
CREATE INDEX "compute_channels_provider_idx" ON "compute_channels" USING btree ("provider","opened_height");--> statement-breakpoint
CREATE INDEX "compute_channels_payer_idx" ON "compute_channels" USING btree ("payer","opened_height");--> statement-breakpoint
CREATE INDEX "compute_channels_model_idx" ON "compute_channels" USING btree ("model_hash","opened_height");--> statement-breakpoint
CREATE INDEX "compute_channels_status_idx" ON "compute_channels" USING btree ("status","opened_height");--> statement-breakpoint
CREATE INDEX "compute_channels_open_idx" ON "compute_channels" USING btree ("opened_height");--> statement-breakpoint
CREATE INDEX "compute_channels_offer_idx" ON "compute_channels" USING btree ("offer_key");--> statement-breakpoint
CREATE INDEX "compute_events_channel_idx" ON "compute_events" USING btree ("channel_id","height","event_index");--> statement-breakpoint
CREATE INDEX "compute_events_provider_idx" ON "compute_events" USING btree ("provider","height");--> statement-breakpoint
CREATE INDEX "compute_events_payer_idx" ON "compute_events" USING btree ("payer","height");--> statement-breakpoint
CREATE INDEX "compute_events_kind_idx" ON "compute_events" USING btree ("section","method","height");--> statement-breakpoint
CREATE INDEX "compute_offers_provider_idx" ON "compute_offers" USING btree ("provider","last_seen_at");--> statement-breakpoint
CREATE INDEX "compute_offers_model_idx" ON "compute_offers" USING btree ("model_hash","state");--> statement-breakpoint
CREATE INDEX "compute_offers_expiry_idx" ON "compute_offers" USING btree ("expiry_block");--> statement-breakpoint
CREATE INDEX "compute_offers_state_idx" ON "compute_offers" USING btree ("state","last_seen_at");--> statement-breakpoint
CREATE INDEX "compute_offers_live_idx" ON "compute_offers" USING btree ("model_hash","min_escrow_planck") WHERE "compute_offers"."state" = 'live';--> statement-breakpoint
CREATE INDEX "disputes_challenger_idx" ON "disputes" USING btree ("challenger","opened_height");--> statement-breakpoint
CREATE INDEX "disputes_status_idx" ON "disputes" USING btree ("status","opened_height");--> statement-breakpoint
CREATE INDEX "events_kind_idx" ON "events" USING btree ("section","method","height");--> statement-breakpoint
CREATE INDEX "events_ext_idx" ON "events" USING btree ("height","ext_index");--> statement-breakpoint
CREATE INDEX "extrinsics_signer_idx" ON "extrinsics" USING btree ("signer","height");--> statement-breakpoint
CREATE INDEX "extrinsics_call_idx" ON "extrinsics" USING btree ("section","method","height");--> statement-breakpoint
CREATE INDEX "extrinsics_block_hash_idx" ON "extrinsics" USING btree ("block_hash");--> statement-breakpoint
CREATE INDEX "health_observations_endpoint_idx" ON "health_observations" USING btree ("endpoint_id","observed_at");--> statement-breakpoint
CREATE INDEX "health_observations_time_idx" ON "health_observations" USING btree ("observed_at");--> statement-breakpoint
CREATE INDEX "intelligence_reports_time_idx" ON "intelligence_reports" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "models_gateway_idx" ON "models" USING btree ("gateway_listed");--> statement-breakpoint
CREATE INDEX "offer_observations_offer_idx" ON "offer_observations" USING btree ("offer_key","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "offer_uses_row_key" ON "offer_uses" USING btree ("offer_key","height","ext_index");--> statement-breakpoint
CREATE INDEX "offer_uses_channel_idx" ON "offer_uses" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "provider_models_model_idx" ON "provider_models" USING btree ("model_hash");--> statement-breakpoint
CREATE INDEX "providers_seen_idx" ON "providers" USING btree ("last_seen_height");--> statement-breakpoint
CREATE INDEX "public_evidence_kind_idx" ON "public_evidence" USING btree ("kind","block_height");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_records_row_key" ON "reward_records" USING btree ("height","event_index","kind","recipient");--> statement-breakpoint
CREATE INDEX "reward_records_recipient_idx" ON "reward_records" USING btree ("recipient","height");--> statement-breakpoint
CREATE INDEX "reward_records_kind_idx" ON "reward_records" USING btree ("kind","height");--> statement-breakpoint
CREATE INDEX "runtime_metadata_height_idx" ON "runtime_metadata" USING btree ("block_height");--> statement-breakpoint
CREATE UNIQUE INDEX "settlements_row_key" ON "settlements" USING btree ("height","event_index","kind","field");--> statement-breakpoint
CREATE INDEX "settlements_channel_idx" ON "settlements" USING btree ("channel_id","height");--> statement-breakpoint
CREATE INDEX "settlements_kind_idx" ON "settlements" USING btree ("kind","height");--> statement-breakpoint
CREATE INDEX "settlements_time_idx" ON "settlements" USING btree ("time");--> statement-breakpoint
CREATE UNIQUE INDEX "slashing_records_row_key" ON "slashing_records" USING btree ("height","event_index","scope");--> statement-breakpoint
CREATE INDEX "slashing_records_subject_idx" ON "slashing_records" USING btree ("subject","height");--> statement-breakpoint
CREATE INDEX "source_observations_source_idx" ON "source_observations" USING btree ("source","observed_at");--> statement-breakpoint
CREATE INDEX "transfers_from_idx" ON "transfers" USING btree ("from_address","height");--> statement-breakpoint
CREATE INDEX "transfers_to_idx" ON "transfers" USING btree ("to_address","height");--> statement-breakpoint
CREATE UNIQUE INDEX "voucher_records_row_key" ON "voucher_records" USING btree ("height","event_index");--> statement-breakpoint
CREATE INDEX "voucher_records_beneficiary_idx" ON "voucher_records" USING btree ("beneficiary","height");