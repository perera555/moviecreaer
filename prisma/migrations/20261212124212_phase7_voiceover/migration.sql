-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "voiceId" VARCHAR(100),
ADD COLUMN     "voiceLanguage" VARCHAR(10);

-- AlterTable
ALTER TABLE "Scene" ADD COLUMN     "subtitlesVtt" TEXT,
ADD COLUMN     "voiceAssetId" TEXT,
ADD COLUMN     "voiceText" VARCHAR(1000);
