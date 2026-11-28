CREATE TYPE "LessonStatus" AS ENUM ('in_progress', 'completed');

CREATE TABLE "lessons" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "document_id" TEXT NOT NULL,
  "current_index" INTEGER NOT NULL DEFAULT 0,
  "total_sections" INTEGER NOT NULL,
  "running_summary" TEXT NOT NULL DEFAULT '',
  "status" "LessonStatus" NOT NULL DEFAULT 'in_progress',
  CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lesson_sections" (
  "id" TEXT NOT NULL,
  "lesson_id" TEXT NOT NULL,
  "idx" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  CONSTRAINT "lesson_sections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lessons_document_id_key" ON "lessons"("document_id");
CREATE INDEX "lessons_user_id_status_idx" ON "lessons"("user_id", "status");
CREATE UNIQUE INDEX "lesson_sections_lesson_id_idx_key" ON "lesson_sections"("lesson_id", "idx");

ALTER TABLE "lessons" ADD CONSTRAINT "lessons_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "LearnChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lesson_sections" ADD CONSTRAINT "lesson_sections_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
