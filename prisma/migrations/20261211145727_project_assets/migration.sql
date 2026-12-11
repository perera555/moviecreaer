-- AlterTable
ALTER TABLE "UploadedAsset" ADD COLUMN     "projectId" TEXT;

-- CreateIndex
CREATE INDEX "UploadedAsset_projectId_idx" ON "UploadedAsset"("projectId");

-- AddForeignKey
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
