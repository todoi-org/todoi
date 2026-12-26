-- The whole schema. Tables, types and indexes are drizzle-kit's (src/server/db/schema.ts); the functions and triggers
-- below them are written by hand, as Drizzle's schema can't express them. Later changes go in new migrations.
-- A project's short public id (the link /epd5vjxy38): 10 characters from 32 lowercase letters and digits
-- without o, 0, 1 and l, with at least one digit so it never matches an app route (shared/projectLinks.ts).
CREATE FUNCTION project_slug() RETURNS text
    LANGUAGE plpgsql
    AS $$
DECLARE
  alphabet constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  bytes bytea;
  candidate text;
BEGIN
  LOOP
    -- The first five bytes of a random UUID are all random; 256 divides by 32, so no character is favoured.
    bytes := substring(uuid_send(gen_random_uuid()) from 1 for 5) || substring(uuid_send(gen_random_uuid()) from 1 for 5);
    candidate := '';
    FOR i IN 0..9 LOOP
      candidate := candidate || substr(alphabet, 1 + get_byte(bytes, i) % 32, 1);
    END LOOP;
    EXIT WHEN candidate ~ '[2-9]' AND NOT EXISTS (SELECT 1 FROM projects WHERE projects.slug = candidate);
  END LOOP;
  RETURN candidate;
END
$$;--> statement-breakpoint
CREATE TYPE "public"."activity_type" AS ENUM('item', 'comment', 'list', 'member', 'settings');--> statement-breakpoint
CREATE TYPE "public"."item_priority" AS ENUM('URGENT', 'HIGH', 'MEDIUM', 'LOW');--> statement-breakpoint
CREATE TYPE "public"."item_status" AS ENUM('NEW', 'BACKLOG', 'TODO', 'DOING', 'REVIEW', 'DONE', 'CANCELED');--> statement-breakpoint
CREATE TYPE "public"."list_kind" AS ENUM('project', 'inbox');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('owner', 'admin', 'editor', 'viewer');--> statement-breakpoint
CREATE TYPE "public"."project_view" AS ENUM('list', 'board', 'calendar');--> statement-breakpoint
CREATE TYPE "public"."project_visibility" AS ENUM('private', 'shared', 'public');--> statement-breakpoint
CREATE TYPE "public"."relation_type" AS ENUM('blocked_by', 'blocks', 'related');--> statement-breakpoint
CREATE TABLE "account_usage" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"projects" integer NOT NULL,
	"items" integer NOT NULL,
	"attachment_bytes" bigint NOT NULL,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_usage_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"item_id" text,
	"actor_id" text,
	"type" "activity_type" NOT NULL,
	"text" text NOT NULL,
	"item_key" text,
	"via" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"hash" text NOT NULL,
	"access" text DEFAULT 'write' NOT NULL,
	"project_ids" text[],
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tokens_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"name" text NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"mime" text,
	"storage_key" text NOT NULL,
	"uploaded_by" text,
	"sync_extra" jsonb,
	"thumbhash" text,
	"width" integer,
	"height" integer,
	"focus" text,
	"derived_bytes" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_feeds" (
	"user_id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_feeds_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "comment_reactions" (
	"comment_id" text NOT NULL,
	"user_id" text NOT NULL,
	"emoji" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"edited_at" timestamp with time zone,
	"reply_to_id" text,
	"file_origin" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "error_groups" (
	"fingerprint" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"where" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_request_id" text,
	"last_user_id" text,
	"sample" text,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "feed_commits" (
	"seq" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "feed_commits_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"xid" bigint NOT NULL,
	"committed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feed_commits_xid_unique" UNIQUE("xid")
);
--> statement-breakpoint
CREATE TABLE "feed_deletions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "feed_deletions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"row_id" text NOT NULL,
	"project_id" text,
	"list_id" text,
	"item_id" text,
	"user_id" text,
	"change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"key_prefix" text NOT NULL,
	"next_item_number" integer DEFAULT 1 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"owner_id" text NOT NULL,
	"archived_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invite_emails" (
	"id" text PRIMARY KEY NOT NULL,
	"inviter_id" text,
	"address" text NOT NULL,
	"invite_id" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"project_id" text NOT NULL,
	"email" text,
	"role" "member_role" DEFAULT 'editor' NOT NULL,
	"invited_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by" text,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"reusable" boolean DEFAULT false NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invites_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "item_assignees" (
	"item_id" text NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_labels" (
	"item_id" text NOT NULL,
	"label_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_old_keys" (
	"project_id" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_number" integer NOT NULL,
	"item_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_relations" (
	"item_id" text NOT NULL,
	"target_id" text NOT NULL,
	"type" "relation_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_watchers" (
	"item_id" text NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text,
	"list_id" text NOT NULL,
	"parent_item_id" text,
	"key_number" integer,
	"title" text NOT NULL,
	"description" text,
	"status" "item_status",
	"prior_status" "item_status",
	"done" boolean DEFAULT false NOT NULL,
	"prior_list_id" text,
	"trashed_list_id" text,
	"priority" "item_priority",
	"start_date" date,
	"due_date" date,
	"due_time" time,
	"repeat_rule" jsonb,
	"repeat_count" integer DEFAULT 0 NOT NULL,
	"cover" jsonb,
	"notification" jsonb,
	"unread" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"creator" jsonb,
	"external_id" text,
	"sync_extra" jsonb,
	"archived_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"key" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"repeat_ms" integer,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lists" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "list_kind" DEFAULT 'project' NOT NULL,
	"project_id" text,
	"user_id" text,
	"name" text NOT NULL,
	"icon" text,
	"color" text,
	"status_role" "item_status",
	"status_role_pinned" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"external_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"project_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" "member_role" DEFAULT 'editor' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "operation_receipts" (
	"actor_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"status" integer NOT NULL,
	"body" text NOT NULL,
	"headers" jsonb NOT NULL,
	"scopes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passkeys" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"user_id" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text DEFAULT project_slug() NOT NULL,
	"group_id" text NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"color" text,
	"background" text,
	"description" text,
	"visibility" "project_visibility" DEFAULT 'private' NOT NULL,
	"default_view" "project_view" DEFAULT 'list' NOT NULL,
	"link_statuses" boolean DEFAULT true NOT NULL,
	"checked_move" boolean,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "r2_alerts" (
	"id" text PRIMARY KEY NOT NULL,
	"bucket" text NOT NULL,
	"severity" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"emailed_at" timestamp with time zone,
	"escalated_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "r2_guard" (
	"bucket" text PRIMARY KEY NOT NULL,
	"paused_a" text,
	"paused_b" text,
	"paused_at" timestamp with time zone,
	"account" jsonb,
	"checked_at" timestamp with time zone,
	"check_error" text
);
--> statement-breakpoint
CREATE TABLE "r2_minutes" (
	"bucket" text NOT NULL,
	"minute" timestamp with time zone NOT NULL,
	"a" integer DEFAULT 0 NOT NULL,
	"b" integer DEFAULT 0 NOT NULL,
	"guest_a" integer DEFAULT 0 NOT NULL,
	"guest_b" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "r2_minutes_bucket_minute_pk" PRIMARY KEY("bucket","minute")
);
--> statement-breakpoint
CREATE TABLE "r2_objects" (
	"bucket" text NOT NULL,
	"key" text NOT NULL,
	"bytes" bigint NOT NULL,
	CONSTRAINT "r2_objects_bucket_key_pk" PRIMARY KEY("bucket","key")
);
--> statement-breakpoint
CREATE TABLE "r2_storage_days" (
	"bucket" text NOT NULL,
	"day" date NOT NULL,
	"bytes" bigint NOT NULL,
	CONSTRAINT "r2_storage_days_bucket_day_pk" PRIMARY KEY("bucket","day")
);
--> statement-breakpoint
CREATE TABLE "r2_usage" (
	"bucket" text NOT NULL,
	"period" date NOT NULL,
	"a" bigint DEFAULT 0 NOT NULL,
	"b" bigint DEFAULT 0 NOT NULL,
	"guest_a" bigint DEFAULT 0 NOT NULL,
	"guest_b" bigint DEFAULT 0 NOT NULL,
	"extra_a" bigint DEFAULT 0 NOT NULL,
	"extra_b" bigint DEFAULT 0 NOT NULL,
	"extra_bytes" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "r2_usage_bucket_period_pk" PRIMARY KEY("bucket","period")
);
--> statement-breakpoint
CREATE TABLE "saved_views" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"definition" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "text_usage" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "text_usage_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"place" text NOT NULL,
	"bytes" bigint NOT NULL,
	"tx" "xid8" DEFAULT pg_current_xact_id() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trashed_lists" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"deleted_by" text,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_cleanup" (
	"storage_key" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_copies" (
	"to_store" text NOT NULL,
	"key" text NOT NULL,
	"bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"verified_at" timestamp with time zone,
	CONSTRAINT "upload_copies_to_store_key_pk" PRIMARY KEY("to_store","key")
);
--> statement-breakpoint
CREATE TABLE "upload_migrations" (
	"to_store" text PRIMARY KEY NOT NULL,
	"from_store" text NOT NULL,
	"driver" text NOT NULL,
	"location" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cutover_at" timestamp with time zone,
	"recovery_point" text
);
--> statement-breakpoint
CREATE TABLE "upload_store" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"store_id" text NOT NULL,
	"driver" text NOT NULL,
	"location" text NOT NULL,
	"frozen" boolean DEFAULT false NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_store_one_row" CHECK ("upload_store"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"is_anonymous" boolean DEFAULT false NOT NULL,
	"image" text,
	"nickname" text,
	"avatar_color" text,
	"prefs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspended_reason" text,
	"suspended_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_usage" ADD CONSTRAINT "account_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_reactions" ADD CONSTRAINT "comment_reactions_comment_id_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_reactions" ADD CONSTRAINT "comment_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_emails" ADD CONSTRAINT "invite_emails_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_emails" ADD CONSTRAINT "invite_emails_invite_id_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_assignees" ADD CONSTRAINT "item_assignees_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_assignees" ADD CONSTRAINT "item_assignees_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_labels" ADD CONSTRAINT "item_labels_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_labels" ADD CONSTRAINT "item_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_old_keys" ADD CONSTRAINT "item_old_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_old_keys" ADD CONSTRAINT "item_old_keys_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relations" ADD CONSTRAINT "item_relations_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_relations" ADD CONSTRAINT "item_relations_target_id_items_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_watchers" ADD CONSTRAINT "item_watchers_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_watchers" ADD CONSTRAINT "item_watchers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_parent_item_id_items_id_fk" FOREIGN KEY ("parent_item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_prior_list_id_lists_id_fk" FOREIGN KEY ("prior_list_id") REFERENCES "public"."lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_receipts" ADD CONSTRAINT "operation_receipts_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trashed_lists" ADD CONSTRAINT "trashed_lists_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trashed_lists" ADD CONSTRAINT "trashed_lists_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_copies" ADD CONSTRAINT "upload_copies_to_store_upload_migrations_to_store_fk" FOREIGN KEY ("to_store") REFERENCES "public"."upload_migrations"("to_store") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_suspended_by_users_id_fk" FOREIGN KEY ("suspended_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_usage_day_idx" ON "account_usage" USING btree ("day");--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "activity_project_idx" ON "activity" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_actor_idx" ON "activity" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_item_idx" ON "activity" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "api_tokens_user_idx" ON "api_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "attachments_item_idx" ON "attachments" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "attachments_uploader_idx" ON "attachments" USING btree ("uploaded_by");--> statement-breakpoint
CREATE INDEX "attachments_storage_key_idx" ON "attachments" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "comment_reactions_pk_idx" ON "comment_reactions" USING btree ("comment_id","user_id","emoji");--> statement-breakpoint
CREATE INDEX "comments_item_idx" ON "comments" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "comments_body_search_idx" ON "comments" USING gin (to_tsvector('simple', coalesce("body", '')));--> statement-breakpoint
CREATE INDEX "error_groups_last_seen_idx" ON "error_groups" USING btree ("last_seen");--> statement-breakpoint
CREATE INDEX "feed_commits_committed_idx" ON "feed_commits" USING btree ("committed_at");--> statement-breakpoint
CREATE INDEX "feed_deletions_xid_idx" ON "feed_deletions" USING btree ("change_xid");--> statement-breakpoint
CREATE INDEX "feed_deletions_deleted_idx" ON "feed_deletions" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "invite_emails_inviter_idx" ON "invite_emails" USING btree ("inviter_id","sent_at");--> statement-breakpoint
CREATE INDEX "invite_emails_address_idx" ON "invite_emails" USING btree ("address","sent_at");--> statement-breakpoint
CREATE INDEX "invites_project_idx" ON "invites" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_assignees_pk_idx" ON "item_assignees" USING btree ("item_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_labels_pk_idx" ON "item_labels" USING btree ("item_id","label_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_old_keys_pk_idx" ON "item_old_keys" USING btree ("project_id","key_prefix","key_number");--> statement-breakpoint
CREATE INDEX "item_old_keys_item_idx" ON "item_old_keys" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_relations_pk_idx" ON "item_relations" USING btree ("item_id","target_id","type");--> statement-breakpoint
CREATE INDEX "item_relations_target_idx" ON "item_relations" USING btree ("target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_watchers_pk_idx" ON "item_watchers" USING btree ("item_id","user_id");--> statement-breakpoint
CREATE INDEX "items_list_idx" ON "items" USING btree ("list_id","position");--> statement-breakpoint
CREATE INDEX "items_external_idx" ON "items" USING btree ("project_id","external_id");--> statement-breakpoint
CREATE INDEX "items_project_list_idx" ON "items" USING btree ("project_id","list_id");--> statement-breakpoint
CREATE INDEX "items_parent_idx" ON "items" USING btree ("parent_item_id");--> statement-breakpoint
CREATE INDEX "items_trashed_list_idx" ON "items" USING btree ("trashed_list_id") WHERE "items"."trashed_list_id" is not null;--> statement-breakpoint
CREATE INDEX "items_live_project_idx" ON "items" USING btree ("project_id") WHERE "items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "items_trashed_project_idx" ON "items" USING btree ("project_id") WHERE "items"."deleted_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "items_key_per_project_idx" ON "items" USING btree ("project_id","key_number");--> statement-breakpoint
CREATE INDEX "items_title_search_idx" ON "items" USING gin (to_tsvector('simple', coalesce("title", '')));--> statement-breakpoint
CREATE INDEX "items_description_search_idx" ON "items" USING gin (to_tsvector('simple', coalesce("description", '')));--> statement-breakpoint
CREATE INDEX "jobs_due_idx" ON "jobs" USING btree ("state","run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_queued_key_idx" ON "jobs" USING btree ("key") WHERE "jobs"."state" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "labels_name_per_project_idx" ON "labels" USING btree ("project_id","name");--> statement-breakpoint
CREATE INDEX "lists_project_idx" ON "lists" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lists_inbox_per_user_idx" ON "lists" USING btree ("user_id") WHERE "lists"."kind" = 'inbox';--> statement-breakpoint
CREATE UNIQUE INDEX "members_pk_idx" ON "members" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "members_user_idx" ON "members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "operation_receipts_actor_operation_idx" ON "operation_receipts" USING btree ("actor_id","operation_id");--> statement-breakpoint
CREATE INDEX "operation_receipts_created_idx" ON "operation_receipts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "passkeys_user_idx" ON "passkeys" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "passkeys_credential_idx" ON "passkeys" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "projects_group_idx" ON "projects" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_slug_idx" ON "projects" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "saved_views_project_idx" ON "saved_views" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "text_usage_place_idx" ON "text_usage" USING btree ("place","bytes");--> statement-breakpoint
CREATE INDEX "trashed_lists_project_idx" ON "trashed_lists" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "upload_cleanup_due_idx" ON "upload_cleanup" USING btree ("next_attempt_at");--> statement-breakpoint

-- The change feed's stamp (docs/adr/0004): the transaction that last wrote the row. It lives here only, not in
-- schema.ts, so rows the app reads back and returns don't carry it.
ALTER TABLE "groups" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_views" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "change_xid" bigint DEFAULT (pg_current_xact_id()::text)::bigint NOT NULL;--> statement-breakpoint
CREATE INDEX "groups_change_xid_idx" ON "groups" USING btree ("change_xid");--> statement-breakpoint
CREATE INDEX "projects_change_xid_idx" ON "projects" USING btree ("change_xid");--> statement-breakpoint
CREATE INDEX "lists_change_xid_idx" ON "lists" USING btree ("change_xid");--> statement-breakpoint
CREATE INDEX "items_change_xid_idx" ON "items" USING btree ("change_xid");--> statement-breakpoint
CREATE INDEX "labels_change_xid_idx" ON "labels" USING btree ("change_xid");--> statement-breakpoint

-- Functions and triggers: versions, the change feed, the upload cleanup queue and the account caps.
-- Cascades and direct attachment deletion both enqueue cleanup, transactionally with row deletion.
CREATE FUNCTION queue_attachment_cleanup() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO upload_cleanup (storage_key) VALUES (OLD.storage_key) ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$;--> statement-breakpoint
-- A write that only adds what the server derived from a row (an image's ThumbHash and size, written in the
-- background after the upload, services/thumbnails.ts) sets `todoi.quiet_stamp` for its transaction. It still stamps the
-- rows it touches (change_xid), so devices fetch them through the change feed, but keeps their versions: an edit a
-- device made in the meantime, sent with the version it saw, isn't refused as a conflict nobody caused.
CREATE FUNCTION todoi_increment_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  touched jsonb;
  resource text;
  initial_version integer;
BEGIN
  IF current_setting('todoi.quiet_stamp', true) = 'on' THEN
    NEW.version := OLD.version;
    NEW.change_xid := (pg_current_xact_id()::text)::bigint;
    RETURN NEW;
  END IF;
  -- Only when the file id itself changed: a no-op update (SET version = version) is how related rows bump an item.
  IF TG_TABLE_NAME IN ('items', 'lists') THEN
    IF (to_jsonb(NEW) -> 'external_id') IS DISTINCT FROM (to_jsonb(OLD) -> 'external_id')
       AND (to_jsonb(NEW) - ARRAY['external_id', 'updated_at', 'version']) = (to_jsonb(OLD) - ARRAY['external_id', 'updated_at', 'version']) THEN
      NEW.version := OLD.version;
      RETURN NEW;
    END IF;
  END IF;
  NEW.version := OLD.version + 1;
  NEW.change_xid := (pg_current_xact_id()::text)::bigint;
  touched := nullif(current_setting('todoi.sync_versions', true), '')::jsonb;
  IF touched IS NOT NULL THEN
    resource := replace(TG_TABLE_NAME, '_', '-') || '/' || NEW.id;
    initial_version := coalesce((touched -> resource ->> 'before')::integer, OLD.version);
    touched := jsonb_set(touched, ARRAY[resource], jsonb_build_object('before', initial_version, 'after', NEW.version), true);
    PERFORM set_config('todoi.sync_versions', touched::text, true);
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
-- Item details share the item's version, including relation/assignment/comment changes.
CREATE FUNCTION todoi_increment_parent_item_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE items SET version = version WHERE id = OLD.item_id;
  ELSE
    UPDATE items SET version = version WHERE id = NEW.item_id;
  END IF;
  IF TG_TABLE_NAME = 'item_relations' THEN
    IF TG_OP = 'DELETE' THEN
      UPDATE items SET version = version WHERE id = OLD.target_id;
    ELSE
      UPDATE items SET version = version WHERE id = NEW.target_id;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION todoi_increment_comment_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE comments SET version = version WHERE id = OLD.comment_id;
  ELSE
    UPDATE comments SET version = version WHERE id = NEW.comment_id;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- A new, changed or removed member or invite doesn't count as an edit of its Project: it would raise the Project's
-- version, and the next edit of the Project from a device that hadn't read it again yet would be refused as a conflict
-- nobody caused (after a role change or an invite link, a Project set to Private stayed public). Members and invites
-- are rows of their own, changed with the server's answer and never through a device's outbox, and an edit of the
-- Project writes only its own fields, so neither overwrites the other. The Project is still stamped (change_xid), so
-- devices fetch the new roster through the change feed.
CREATE FUNCTION todoi_increment_project_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  outer_stamp text := coalesce(current_setting('todoi.quiet_stamp', true), '');
BEGIN
  PERFORM set_config('todoi.quiet_stamp', 'on', true);
  IF TG_OP = 'DELETE' THEN
    UPDATE projects SET version = version WHERE id = OLD.project_id;
  ELSE
    UPDATE projects SET version = version WHERE id = NEW.project_id;
  END IF;
  PERFORM set_config('todoi.quiet_stamp', outer_stamp, true);
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- Transactions are numbered as they commit, under one advisory lock held only for the commit itself, so the numbers come
-- out in commit order: a device that has seen number N has seen every transaction before it. Numbers taken when rows
-- are written would not be: a slow transaction could commit an older number after a device had moved past it.
CREATE FUNCTION todoi_feed_commit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF current_setting('todoi.feed_committed', true) = 'yes' THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('todoi.feed', 0));
  INSERT INTO feed_commits (xid) VALUES ((pg_current_xact_id()::text)::bigint) ON CONFLICT (xid) DO NOTHING;
  PERFORM set_config('todoi.feed_committed', 'yes', true);
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- A marker for each deleted row a device may hold. A removed membership tells that person's devices they lost the project.
-- Comments and attachments need none: deleting one already changes its item.
CREATE FUNCTION todoi_feed_deletion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  old_row jsonb := to_jsonb(OLD);
BEGIN
  IF TG_TABLE_NAME = 'members' THEN
    INSERT INTO feed_deletions (kind, row_id, project_id, user_id) VALUES ('members', old_row ->> 'project_id', old_row ->> 'project_id', old_row ->> 'user_id');
  ELSE
    INSERT INTO feed_deletions (kind, row_id, project_id, list_id, user_id) VALUES (
      TG_TABLE_NAME,
      old_row ->> 'id',
      CASE WHEN TG_TABLE_NAME = 'projects' THEN old_row ->> 'id' ELSE old_row ->> 'project_id' END,
      old_row ->> 'list_id',
      CASE WHEN TG_TABLE_NAME = 'groups' THEN old_row ->> 'owner_id' ELSE old_row ->> 'user_id' END
    );
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- How much an account may hold, a guest workspace less: the same numbers as src/shared/accountLimits.ts, which a test
-- holds them to.
CREATE FUNCTION todoi_account_limit(tier text, kind text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT CASE kind
    WHEN 'projects' THEN CASE tier WHEN 'guest' THEN 50 ELSE 1000 END
    WHEN 'items' THEN CASE tier WHEN 'guest' THEN 10000 ELSE 100000 END
    WHEN 'text' THEN CASE tier WHEN 'guest' THEN 20971520 ELSE 104857600 END
  END
$$;--> statement-breakpoint
-- Projects the account is a member of, in any role, out of the Trash.
CREATE FUNCTION todoi_account_projects(uid text) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  SELECT count(*)::integer FROM members m JOIN projects p ON p.id = m.project_id
  WHERE m.user_id = uid AND p.deleted_at IS NULL
$$;--> statement-breakpoint
-- Items and Subitems out of the Trash in the Projects the account owns (whoever added them), and in its Inbox (not the
-- notifications other people's actions put there). A Subitem whose parent is in the Trash is in it too (removal is
-- inherited: services/lifecycle.ts); a List in the Trash took its Items with it (items.deleted_at).
CREATE FUNCTION todoi_account_items(uid text) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  WITH owned AS MATERIALIZED (
    SELECT m.project_id FROM members m JOIN projects p ON p.id = m.project_id
    WHERE m.user_id = uid AND m.role = 'owner' AND p.deleted_at IS NULL
  )
  SELECT (
    (SELECT count(*) FROM owned o JOIN items i ON i.project_id = o.project_id WHERE i.deleted_at IS NULL)
    - (SELECT count(*) FROM owned o JOIN items t ON t.project_id = o.project_id AND t.deleted_at IS NOT NULL
         JOIN items c ON c.parent_item_id = t.id WHERE c.deleted_at IS NULL AND c.project_id = o.project_id)
    + (SELECT count(*) FROM lists l JOIN items i ON i.list_id = l.id LEFT JOIN items pa ON pa.id = i.parent_item_id
       WHERE l.user_id = uid AND l.kind = 'inbox' AND i.project_id IS NULL AND i.deleted_at IS NULL AND i.notification IS NULL
         AND (pa.id IS NULL OR pa.deleted_at IS NULL))
  )::integer
$$;--> statement-breakpoint
-- Whose Items an Item in this place counts toward: the owners of its Project while that is out of the Trash, or the
-- person whose Inbox it is (`inbox`: the Item's List, for an Item in no Project).
CREATE FUNCTION todoi_place_owners(project text, inbox text) RETURNS SETOF text
    LANGUAGE sql STABLE
    AS $$
  SELECT m.user_id FROM members m JOIN projects p ON p.id = m.project_id
  WHERE project IS NOT NULL AND m.project_id = project AND m.role = 'owner' AND p.deleted_at IS NULL
  UNION
  SELECT l.user_id FROM lists l WHERE project IS NULL AND l.id = inbox AND l.kind = 'inbox' AND l.user_id IS NOT NULL
$$;--> statement-breakpoint
-- A transaction that sets todoi.account_caps to 'off' is let through: moving a guest workspace into the account that
-- logs in, which must never fail a log-in (services/guests.ts).
CREATE FUNCTION todoi_caps_off() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  SELECT coalesce(current_setting('todoi.account_caps', true), '') = 'off'
$$;--> statement-breakpoint
-- Whether this commit has looked at `key` already, marking it if not: the triggers fire at the commit, on the final
-- rows, so one look per account (or per place) answers for every row after it.
CREATE FUNCTION todoi_caps_seen(key text) RETURNS boolean
    LANGUAGE plpgsql
    AS $$
DECLARE
  seen text := coalesce(current_setting('todoi.account_caps_seen', true), '');
BEGIN
  IF position('|' || key || '|' IN seen) > 0 THEN RETURN true; END IF;
  PERFORM set_config('todoi.account_caps_seen', seen || '|' || key || '|', true);
  RETURN false;
END
$$;--> statement-breakpoint
-- Refuses a commit that takes an account past a limit. A commit takes two locks: the change feed's
-- (todoi_feed_commit: one for everybody, so commits are numbered in order) and an account's, while its Projects, Items
-- or text are counted. The feed's lock comes first here too. This is the only place that takes an account's lock, so
-- nobody holds one without holding the feed's, and two commits that count several accounts can't cross. A commit that
-- has checked the account already, or that skips the caps (todoi_caps_off), takes no lock.
CREATE FUNCTION todoi_check_account_cap(k text, uid text) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
  tier text;
  lim integer;
  n bigint;
BEGIN
  IF uid IS NULL OR todoi_caps_seen(k || ':' || uid) THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('todoi.feed', 0));
  PERFORM pg_advisory_xact_lock(hashtext('account-' || k || ':' || uid));
  SELECT CASE WHEN is_anonymous THEN 'guest' ELSE 'account' END INTO tier FROM users WHERE id = uid;
  IF tier IS NULL THEN RETURN; END IF;
  lim := todoi_account_limit(tier, k);
  n := CASE k WHEN 'projects' THEN todoi_account_projects(uid) WHEN 'text' THEN todoi_account_text(uid) ELSE todoi_account_items(uid) END;
  IF n > lim THEN
    RAISE EXCEPTION 'account limit: % %', k, lim USING ERRCODE = 'TDLIM',
      DETAIL = json_build_object('kind', k, 'userId', uid, 'limit', lim, 'tier', tier)::text;
  END IF;
END
$$;--> statement-breakpoint
-- An Item that starts to count: added, out of the Trash (with any Subitems that went with it), or moved to a place
-- another account owns. A move between an owner's own places adds nothing, so an account past its limit can tidy up.
CREATE FUNCTION todoi_items_caps() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  inbox text := CASE WHEN NEW.project_id IS NULL THEN NEW.list_id END;
  place text := 'place:' || coalesce(NEW.project_id, NEW.list_id);
  moved boolean := TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL;
  owner text;
BEGIN
  IF todoi_caps_off() THEN RETURN NULL; END IF;
  -- Every owner of this place is checked already, unless only a move brought the Item (moves don't mark the place).
  IF position('|' || place || '|' IN coalesce(current_setting('todoi.account_caps_seen', true), '')) > 0 THEN RETURN NULL; END IF;
  FOR owner IN SELECT todoi_place_owners(NEW.project_id, inbox) LOOP
    CONTINUE WHEN moved AND owner IN (SELECT todoi_place_owners(OLD.project_id, CASE WHEN OLD.project_id IS NULL AND OLD.notification IS NULL THEN OLD.list_id END));
    PERFORM todoi_check_account_cap('items', owner);
  END LOOP;
  IF NOT moved THEN PERFORM todoi_caps_seen(place); END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
-- A Project out of the Trash counts again for its owners, as do its Items. (Its other members are let past their limit
-- rather than stop the owner: they can leave it.)
CREATE FUNCTION todoi_projects_caps() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  owner text;
BEGIN
  IF todoi_caps_off() THEN RETURN NULL; END IF;
  FOR owner IN SELECT user_id FROM members WHERE project_id = NEW.id AND role = 'owner' LOOP
    PERFORM todoi_check_account_cap('projects', owner);
    PERFORM todoi_check_account_cap('items', owner);
  END LOOP;
  RETURN NULL;
END
$$;--> statement-breakpoint
-- A new owner takes on the Project's text with its Items.
CREATE FUNCTION todoi_members_caps() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF todoi_caps_off() OR NOT EXISTS (SELECT 1 FROM projects WHERE id = NEW.project_id AND deleted_at IS NULL) THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN PERFORM todoi_check_account_cap('projects', NEW.user_id); END IF;
  IF NEW.role = 'owner' THEN
    PERFORM todoi_check_account_cap('items', NEW.user_id);
    PERFORM todoi_check_account_cap('text', NEW.user_id);
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
-- How much an account may write (shared/accountLimits.ts › text), so that no one can fill the disk with it. What counts:
-- an Item's title, description and links, Comments, Projects' names and descriptions, and saved views, in the Projects
-- the account owns and its Inbox. The Trash counts, since it takes the same room. Each row counts as 200 bytes at least,
-- about what a short one takes. Files have their own quota (services/quota.ts).
--
-- The count is kept, not taken: a write adds a line with its difference to text_usage (never changing one, so saves
-- don't wait for each other), and the check at the commit adds up the lines of the places the account owns.
CREATE FUNCTION todoi_text_size(a text, b text, c text DEFAULT NULL::text) RETURNS bigint
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT greatest(200, coalesce(octet_length(a), 0) + coalesce(octet_length(b), 0) + coalesce(octet_length(c), 0))::bigint
$$;--> statement-breakpoint
-- The place an Item's text counts for: its Project, or the Inbox List it is in. None for a notification, which other
-- people's actions put there.
CREATE FUNCTION todoi_text_place(project text, list text, notification jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT CASE WHEN project IS NOT NULL THEN project WHEN notification IS NULL THEN list END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_item_comments_text(item text) RETURNS bigint
    LANGUAGE sql STABLE
    AS $$
  SELECT coalesce(sum(todoi_text_size(c.body, c.file_origin::text)), 0)::bigint FROM comments c WHERE c.item_id = item
$$;--> statement-breakpoint
CREATE FUNCTION todoi_account_text(uid text) RETURNS bigint
    LANGUAGE sql STABLE
    AS $$
  SELECT coalesce(sum(t.bytes), 0)::bigint FROM text_usage t WHERE t.place IN (
    SELECT m.project_id FROM members m WHERE m.user_id = uid AND m.role = 'owner'
    UNION ALL SELECT l.id FROM lists l WHERE l.user_id = uid AND l.kind = 'inbox')
$$;--> statement-breakpoint
-- At the commit, for a line that adds: every owner of the place whose text this transaction leaves larger. Moving text
-- between an owner's own places, or shortening it, is let through past the limit too.
CREATE FUNCTION todoi_text_caps() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  owner text;
  added bigint;
BEGIN
  IF todoi_caps_off() OR todoi_caps_seen('text-place:' || NEW.place) THEN RETURN NULL; END IF;
  FOR owner IN
    SELECT m.user_id FROM members m WHERE m.project_id = NEW.place AND m.role = 'owner'
    UNION SELECT l.user_id FROM lists l WHERE l.id = NEW.place AND l.kind = 'inbox' AND l.user_id IS NOT NULL
  LOOP
    SELECT coalesce(sum(t.bytes), 0) INTO added FROM text_usage t WHERE t.tx = pg_current_xact_id() AND t.place IN (
      SELECT m.project_id FROM members m WHERE m.user_id = owner AND m.role = 'owner'
      UNION ALL SELECT l.id FROM lists l WHERE l.user_id = owner AND l.kind = 'inbox');
    IF added > 0 THEN PERFORM todoi_check_account_cap('text', owner); END IF;
  END LOOP;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_items_text_insert() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO text_usage (place, bytes)
    SELECT place, sum(size) FROM (
      SELECT todoi_text_place(project_id, list_id, notification) AS place, todoi_text_size(title, description, sync_extra::text) AS size FROM added
    ) a WHERE place IS NOT NULL GROUP BY place;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_items_text_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  was text := todoi_text_place(OLD.project_id, OLD.list_id, OLD.notification);
  place text := todoi_text_place(NEW.project_id, NEW.list_id, NEW.notification);
  old_size bigint := todoi_text_size(OLD.title, OLD.description, OLD.sync_extra::text);
  new_size bigint := todoi_text_size(NEW.title, NEW.description, NEW.sync_extra::text);
  comments_size bigint;
BEGIN
  IF was IS NOT DISTINCT FROM place THEN
    IF place IS NOT NULL AND new_size <> old_size THEN INSERT INTO text_usage (place, bytes) VALUES (place, new_size - old_size); END IF;
    RETURN NULL;
  END IF;
  comments_size := todoi_item_comments_text(NEW.id);
  IF was IS NOT NULL THEN INSERT INTO text_usage (place, bytes) VALUES (was, -(old_size + comments_size)); END IF;
  IF place IS NOT NULL THEN INSERT INTO text_usage (place, bytes) VALUES (place, new_size + comments_size); END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
-- Before the row goes, while its Comments are still there: their own deletion, which follows, finds no Item and counts
-- nothing. A Project deleted for good takes its Items after itself, and its lines no longer count for anyone.
CREATE FUNCTION todoi_items_text_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  place text := todoi_text_place(OLD.project_id, OLD.list_id, OLD.notification);
BEGIN
  IF place IS NOT NULL AND (OLD.project_id IS NULL OR EXISTS (SELECT 1 FROM projects WHERE id = OLD.project_id)) THEN
    INSERT INTO text_usage (place, bytes) VALUES (place, -(todoi_text_size(OLD.title, OLD.description, OLD.sync_extra::text) + todoi_item_comments_text(OLD.id)));
  END IF;
  RETURN OLD;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_comments_text_insert() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO text_usage (place, bytes)
    SELECT place, sum(size) FROM (
      SELECT todoi_text_place(i.project_id, i.list_id, i.notification) AS place, todoi_text_size(a.body, a.file_origin::text) AS size FROM added a JOIN items i ON i.id = a.item_id
    ) a WHERE place IS NOT NULL GROUP BY place;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_comments_text_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  diff bigint := -todoi_text_size(OLD.body, OLD.file_origin::text);
BEGIN
  IF TG_OP = 'UPDATE' THEN diff := diff + todoi_text_size(NEW.body, NEW.file_origin::text); END IF;
  IF diff <> 0 THEN
    INSERT INTO text_usage (place, bytes)
      SELECT p, diff FROM (SELECT todoi_text_place(project_id, list_id, notification) AS p FROM items WHERE id = OLD.item_id) i WHERE p IS NOT NULL;
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_projects_text() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  diff bigint := todoi_text_size(NEW.name, NEW.description);
BEGIN
  IF TG_OP = 'UPDATE' THEN diff := diff - todoi_text_size(OLD.name, OLD.description); END IF;
  IF diff <> 0 THEN INSERT INTO text_usage (place, bytes) VALUES (NEW.id, diff); END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION todoi_views_text() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  place text := CASE TG_OP WHEN 'DELETE' THEN OLD.project_id ELSE NEW.project_id END;
  diff bigint := 0;
BEGIN
  IF TG_OP <> 'INSERT' THEN diff := diff - todoi_text_size(OLD.name, OLD.definition::text); END IF;
  IF TG_OP <> 'DELETE' THEN diff := diff + todoi_text_size(NEW.name, NEW.definition::text); END IF;
  IF diff <> 0 AND EXISTS (SELECT 1 FROM projects WHERE id = place) THEN INSERT INTO text_usage (place, bytes) VALUES (place, diff); END IF;
  RETURN NULL;
END
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;--> statement-breakpoint
CREATE TRIGGER attachment_cleanup_after_delete AFTER DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION queue_attachment_cleanup();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER attachments_feed_commit AFTER INSERT OR DELETE OR UPDATE ON attachments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER attachments_version BEFORE UPDATE ON attachments FOR EACH ROW WHEN (((NOT (old.derived_bytes IS DISTINCT FROM new.derived_bytes)) OR ((to_jsonb(old.*) - 'derived_bytes'::text) IS DISTINCT FROM (to_jsonb(new.*) - 'derived_bytes'::text)))) EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE TRIGGER comment_reactions_version AFTER INSERT OR DELETE OR UPDATE ON comment_reactions FOR EACH ROW EXECUTE FUNCTION todoi_increment_comment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER comments_feed_commit AFTER INSERT OR DELETE OR UPDATE ON comments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER comments_text_delete AFTER DELETE ON comments FOR EACH ROW EXECUTE FUNCTION todoi_comments_text_change();
--> statement-breakpoint
CREATE TRIGGER comments_text_insert AFTER INSERT ON comments REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION todoi_comments_text_insert();
--> statement-breakpoint
CREATE TRIGGER comments_text_update AFTER UPDATE ON comments FOR EACH ROW WHEN (((old.body IS DISTINCT FROM new.body) OR (old.file_origin IS DISTINCT FROM new.file_origin))) EXECUTE FUNCTION todoi_comments_text_change();
--> statement-breakpoint
CREATE TRIGGER comments_version BEFORE UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER feed_deletions_feed_commit AFTER INSERT ON feed_deletions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER groups_feed_commit AFTER INSERT OR DELETE OR UPDATE ON groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER groups_feed_deletion AFTER DELETE ON groups FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER groups_version BEFORE UPDATE ON groups FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE TRIGGER invites_project_version AFTER INSERT OR DELETE OR UPDATE ON invites FOR EACH ROW EXECUTE FUNCTION todoi_increment_project_version();
--> statement-breakpoint
CREATE TRIGGER item_assignees_version AFTER INSERT OR DELETE OR UPDATE ON item_assignees FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_attachments_version AFTER INSERT OR DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_attachments_version_update AFTER UPDATE ON attachments FOR EACH ROW WHEN (((NOT (old.derived_bytes IS DISTINCT FROM new.derived_bytes)) OR ((to_jsonb(old.*) - 'derived_bytes'::text) IS DISTINCT FROM (to_jsonb(new.*) - 'derived_bytes'::text)))) EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_comments_version AFTER INSERT OR DELETE OR UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_labels_version AFTER INSERT OR DELETE OR UPDATE ON item_labels FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_relations_version AFTER INSERT OR DELETE OR UPDATE ON item_relations FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE TRIGGER item_watchers_version AFTER INSERT OR DELETE OR UPDATE ON item_watchers FOR EACH ROW EXECUTE FUNCTION todoi_increment_parent_item_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER items_caps_insert AFTER INSERT ON items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.deleted_at IS NULL) AND ((new.project_id IS NOT NULL) OR (new.notification IS NULL)))) EXECUTE FUNCTION todoi_items_caps();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER items_caps_update AFTER UPDATE ON items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.deleted_at IS NULL) AND ((new.project_id IS NOT NULL) OR (new.notification IS NULL)) AND ((old.deleted_at IS NOT NULL) OR (old.project_id IS DISTINCT FROM new.project_id) OR ((old.list_id IS DISTINCT FROM new.list_id) AND (new.project_id IS NULL)) OR ((old.notification IS NOT NULL) AND (new.notification IS NULL))))) EXECUTE FUNCTION todoi_items_caps();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER items_feed_commit AFTER INSERT OR DELETE OR UPDATE ON items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER items_feed_deletion AFTER DELETE ON items FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER items_text_delete BEFORE DELETE ON items FOR EACH ROW EXECUTE FUNCTION todoi_items_text_delete();
--> statement-breakpoint
CREATE TRIGGER items_text_insert AFTER INSERT ON items REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION todoi_items_text_insert();
--> statement-breakpoint
CREATE TRIGGER items_text_update AFTER UPDATE ON items FOR EACH ROW WHEN (((old.title IS DISTINCT FROM new.title) OR (old.description IS DISTINCT FROM new.description) OR (old.sync_extra IS DISTINCT FROM new.sync_extra) OR (old.project_id IS DISTINCT FROM new.project_id) OR ((new.project_id IS NULL) AND ((old.list_id IS DISTINCT FROM new.list_id) OR ((old.notification IS NULL) <> (new.notification IS NULL)))))) EXECUTE FUNCTION todoi_items_text_update();
--> statement-breakpoint
CREATE TRIGGER items_version BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER labels_feed_commit AFTER INSERT OR DELETE OR UPDATE ON labels DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER labels_feed_deletion AFTER DELETE ON labels FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER labels_version BEFORE UPDATE ON labels FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER lists_feed_commit AFTER INSERT OR DELETE OR UPDATE ON lists DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER lists_feed_deletion AFTER DELETE ON lists FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER lists_version BEFORE UPDATE ON lists FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER members_caps_insert AFTER INSERT ON members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_members_caps();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER members_caps_update AFTER UPDATE ON members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.role = 'owner'::public.member_role) AND (old.role <> 'owner'::public.member_role))) EXECUTE FUNCTION todoi_members_caps();
--> statement-breakpoint
CREATE TRIGGER members_feed_deletion AFTER DELETE ON members FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER members_project_version AFTER INSERT OR DELETE OR UPDATE ON members FOR EACH ROW EXECUTE FUNCTION todoi_increment_project_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER projects_caps_update AFTER UPDATE ON projects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((old.deleted_at IS NOT NULL) AND (new.deleted_at IS NULL))) EXECUTE FUNCTION todoi_projects_caps();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER projects_feed_commit AFTER INSERT OR DELETE OR UPDATE ON projects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER projects_feed_deletion AFTER DELETE ON projects FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER projects_text_insert AFTER INSERT ON projects FOR EACH ROW EXECUTE FUNCTION todoi_projects_text();
--> statement-breakpoint
CREATE TRIGGER projects_text_update AFTER UPDATE ON projects FOR EACH ROW WHEN (((old.name IS DISTINCT FROM new.name) OR (old.description IS DISTINCT FROM new.description))) EXECUTE FUNCTION todoi_projects_text();
--> statement-breakpoint
CREATE TRIGGER projects_version BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER saved_views_feed_commit AFTER INSERT OR DELETE OR UPDATE ON saved_views DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION todoi_feed_commit();
--> statement-breakpoint
CREATE TRIGGER saved_views_feed_deletion AFTER DELETE ON saved_views FOR EACH ROW EXECUTE FUNCTION todoi_feed_deletion();
--> statement-breakpoint
CREATE TRIGGER saved_views_text AFTER INSERT OR DELETE OR UPDATE ON saved_views FOR EACH ROW EXECUTE FUNCTION todoi_views_text();
--> statement-breakpoint
CREATE TRIGGER saved_views_version BEFORE UPDATE ON saved_views FOR EACH ROW EXECUTE FUNCTION todoi_increment_version();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER text_usage_caps AFTER INSERT ON text_usage DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.bytes > 0)) EXECUTE FUNCTION todoi_text_caps();
