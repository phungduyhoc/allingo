import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DATA TYPE text;
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DEFAULT 'teach'::text;
  DROP TYPE "cms"."enum_lessons_steps_type";
  CREATE TYPE "cms"."enum_lessons_steps_type" AS ENUM('teach', 'check', 'practice', 'drill', 'ai_grade', 'text');
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DEFAULT 'teach'::"cms"."enum_lessons_steps_type";
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DATA TYPE "cms"."enum_lessons_steps_type" USING "type"::"cms"."enum_lessons_steps_type";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DATA TYPE text;
  UPDATE "cms"."lessons_steps" SET "type" = CASE WHEN "type" = 'drill' THEN 'practice' WHEN "type" IN ('teach', 'check', 'ai_grade') THEN 'text' ELSE "type" END;
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DEFAULT 'text'::text;
  DROP TYPE "cms"."enum_lessons_steps_type";
  CREATE TYPE "cms"."enum_lessons_steps_type" AS ENUM('text', 'practice');
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DEFAULT 'text'::"cms"."enum_lessons_steps_type";
  ALTER TABLE "cms"."lessons_steps" ALTER COLUMN "type" SET DATA TYPE "cms"."enum_lessons_steps_type" USING "type"::"cms"."enum_lessons_steps_type";`)
}
