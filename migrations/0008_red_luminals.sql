ALTER TYPE "public"."collect_status" ADD VALUE 'aguardando_portaria' BEFORE 'finalizada';--> statement-breakpoint
ALTER TYPE "public"."expense_type" ADD VALUE 'imigracao' BEFORE 'outros';--> statement-breakpoint
ALTER TYPE "public"."expense_type" ADD VALUE 'despachante' BEFORE 'outros';--> statement-breakpoint
CREATE TABLE "settlement_adiantamentos" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settlement_id" varchar NOT NULL,
	"valor" numeric(10, 2) NOT NULL,
	"numero" text,
	"motivo" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "advance_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "advance_method" text;--> statement-breakpoint
ALTER TABLE "transports" ADD COLUMN "suggested_driver_id" varchar;--> statement-breakpoint
ALTER TABLE "settlement_adiantamentos" ADD CONSTRAINT "settlement_adiantamentos_settlement_id_expense_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."expense_settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transports" ADD CONSTRAINT "transports_suggested_driver_id_drivers_id_fk" FOREIGN KEY ("suggested_driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;