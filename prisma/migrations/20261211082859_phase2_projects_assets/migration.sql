-- CreateEnum
CREATE TYPE "Studio" AS ENUM ('LIVE_ACTION', 'ANIMATION', 'ADVERTISING');

-- CreateEnum
CREATE TYPE "VisualStyle" AS ENUM ('PHOTOREALISTIC', 'CARTOON_2D', 'CARTOON_3D', 'ANIME_INSPIRED', 'STORYBOOK', 'COMIC_BOOK', 'MOTION_GRAPHICS', 'WHITEBOARD', 'EXPLAINER', 'MIXED');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'IN_PRODUCTION', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('IMAGE', 'LOGO', 'PRODUCT', 'PERSON', 'VIDEO', 'AUDIO');

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(2000),
    "studio" "Studio" NOT NULL,
    "visualStyle" "VisualStyle" NOT NULL,
    "mixedStyleRequested" BOOLEAN NOT NULL DEFAULT false,
    "genre" VARCHAR(40),
    "aspectRatio" VARCHAR(5) NOT NULL DEFAULT '16:9',
    "targetDurationSec" INTEGER NOT NULL DEFAULT 60,
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "duplicatedFromId" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadedAsset" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "storageDriver" VARCHAR(20) NOT NULL,
    "storageKey" TEXT NOT NULL,
    "rightsConfirmedAt" TIMESTAMP(3) NOT NULL,
    "containsRealPerson" BOOLEAN NOT NULL DEFAULT false,
    "subjectName" VARCHAR(120),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Project_ownerId_deletedAt_updatedAt_idx" ON "Project"("ownerId", "deletedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "Project_ownerId_studio_idx" ON "Project"("ownerId", "studio");

-- CreateIndex
CREATE UNIQUE INDEX "UploadedAsset_storageKey_key" ON "UploadedAsset"("storageKey");

-- CreateIndex
CREATE INDEX "UploadedAsset_ownerId_deletedAt_createdAt_idx" ON "UploadedAsset"("ownerId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "UploadedAsset_ownerId_kind_idx" ON "UploadedAsset"("ownerId", "kind");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Database-level guarantees (hand-written; Prisma does not model CHECK constraints).
-- They mirror src/server/projects/styles.ts so the rules hold even if application code has a bug.
ALTER TABLE "Project" ADD CONSTRAINT "Project_aspectRatio_check" CHECK ("aspectRatio" IN ('16:9', '9:16', '1:1', '4:5'));
ALTER TABLE "Project" ADD CONSTRAINT "Project_duration_check" CHECK ("targetDurationSec" BETWEEN 5 AND 10800);
ALTER TABLE "Project" ADD CONSTRAINT "Project_mixed_requires_request_check" CHECK ("visualStyle" <> 'MIXED' OR "mixedStyleRequested");
ALTER TABLE "Project" ADD CONSTRAINT "Project_live_action_style_check" CHECK ("studio" <> 'LIVE_ACTION' OR "visualStyle" IN ('PHOTOREALISTIC', 'MIXED'));
ALTER TABLE "Project" ADD CONSTRAINT "Project_animation_style_check" CHECK ("studio" <> 'ANIMATION' OR "visualStyle" <> 'PHOTOREALISTIC');
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_size_check" CHECK ("sizeBytes" > 0);
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_person_subject_check" CHECK (NOT "containsRealPerson" OR "subjectName" IS NOT NULL);
