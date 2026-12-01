CREATE TABLE "operations_performance_agreement" (
	"staff_id" text NOT NULL,
	"effective_month" text NOT NULL,
	"version" integer NOT NULL,
	"reference" text NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operations_performance_agreement_staff_id_effective_month_version_pk" PRIMARY KEY("staff_id","effective_month","version"),
	CONSTRAINT "operations_performance_agreement_month" CHECK ("operations_performance_agreement"."effective_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "operations_performance_agreement_version" CHECK ("operations_performance_agreement"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "operations_performance_draft" (
	"staff_id" text NOT NULL,
	"month" text NOT NULL,
	"revision" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"decisions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"baseline" jsonb,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operations_performance_draft_staff_id_month_pk" PRIMARY KEY("staff_id","month"),
	CONSTRAINT "operations_performance_draft_month" CHECK ("operations_performance_draft"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "operations_performance_draft_revision" CHECK ("operations_performance_draft"."revision" > 0),
	CONSTRAINT "operations_performance_draft_status" CHECK ("operations_performance_draft"."status" IN ('draft','confirmed'))
);
--> statement-breakpoint
CREATE TABLE "operations_performance_version" (
	"staff_id" text NOT NULL,
	"month" text NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reviewed_by_id" text NOT NULL,
	"reviewed_by_label" text NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operations_performance_version_staff_id_month_version_pk" PRIMARY KEY("staff_id","month","version"),
	CONSTRAINT "operations_performance_version_month" CHECK ("operations_performance_version"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "operations_performance_version_number" CHECK ("operations_performance_version"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "operations_promotion_budget" (
	"content_id" uuid PRIMARY KEY NOT NULL,
	"test_plan_fen" integer,
	"scale_cap_fen" integer,
	"total_cap_fen" integer,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "operations_promotion_budget_positive" CHECK (("operations_promotion_budget"."test_plan_fen" is null or "operations_promotion_budget"."test_plan_fen" > 0) and ("operations_promotion_budget"."scale_cap_fen" is null or "operations_promotion_budget"."scale_cap_fen" > 0) and ("operations_promotion_budget"."total_cap_fen" is null or "operations_promotion_budget"."total_cap_fen" > 0))
);
--> statement-breakpoint
CREATE TABLE "operations_schedule_dependency" (
	"schedule_id" uuid PRIMARY KEY NOT NULL,
	"required_by" timestamp with time zone,
	"proposed_at" timestamp with time zone,
	"follow_up_at" timestamp with time zone,
	"escalated_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "operations_performance_agreement" ADD CONSTRAINT "operations_performance_agreement_staff_id_auth_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_performance_agreement" ADD CONSTRAINT "operations_performance_agreement_recorded_by_auth_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_performance_draft" ADD CONSTRAINT "operations_performance_draft_staff_id_auth_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_performance_draft" ADD CONSTRAINT "operations_performance_draft_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_performance_version" ADD CONSTRAINT "operations_performance_version_staff_id_auth_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_performance_version" ADD CONSTRAINT "operations_performance_version_reviewed_by_id_auth_user_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_promotion_budget" ADD CONSTRAINT "operations_promotion_budget_content_id_operations_content_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."operations_content"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations_schedule_dependency" ADD CONSTRAINT "operations_schedule_dependency_schedule_id_operations_content_schedule_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."operations_content_schedule"("id") ON DELETE cascade ON UPDATE no action;