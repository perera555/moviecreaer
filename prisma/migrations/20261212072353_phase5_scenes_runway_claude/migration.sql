-- AlterTable
ALTER TABLE "GenerationJob" ADD COLUMN     "imageMode" VARCHAR(20) NOT NULL DEFAULT 'REFERENCE',
ADD COLUMN     "sceneId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "photoAnalysis" VARCHAR(4000);

-- CreateTable
CREATE TABLE "Scene" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "prompt" VARCHAR(2000) NOT NULL,
    "narration" VARCHAR(1000),
    "referenceAssetIds" TEXT[],
    "imageMode" VARCHAR(20) NOT NULL DEFAULT 'REFERENCE',
    "durationSec" INTEGER NOT NULL,
    "plannedBy" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Scene_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Scene_projectId_position_idx" ON "Scene"("projectId", "position");

-- CreateIndex
CREATE INDEX "GenerationJob_sceneId_createdAt_idx" ON "GenerationJob"("sceneId", "createdAt");

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "Scene"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written guards
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_duration_positive" CHECK ("durationSec" > 0);
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_position_positive" CHECK ("position" > 0);
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_image_mode_valid" CHECK ("imageMode" IN ('REFERENCE','FIRST_FRAME','NONE'));
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_image_mode_valid" CHECK ("imageMode" IN ('REFERENCE','FIRST_FRAME'));
