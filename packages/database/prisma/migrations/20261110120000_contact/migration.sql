-- CreateEnum
CREATE TYPE "ContactInteraction" AS ENUM ('COMMENT');

-- CreateEnum
CREATE TYPE "ContactSubscription" AS ENUM ('NOT_SUBSCRIBED', 'SUBSCRIBED');

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "socialAccountId" TEXT NOT NULL,
    "igUserId" TEXT NOT NULL,
    "username" TEXT,
    "subscription" "ContactSubscription" NOT NULL DEFAULT 'NOT_SUBSCRIBED',
    "subscribedAt" TIMESTAMP(3),
    "subscriptionSource" TEXT,
    "firstInteractionAt" TIMESTAMP(3) NOT NULL,
    "lastInteractionAt" TIMESTAMP(3) NOT NULL,
    "lastInteraction" "ContactInteraction" NOT NULL DEFAULT 'COMMENT',
    "lastAutomationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Contact_organizationId_lastInteractionAt_idx" ON "Contact"("organizationId", "lastInteractionAt");

-- CreateIndex
CREATE INDEX "Contact_organizationId_subscription_idx" ON "Contact"("organizationId", "subscription");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_socialAccountId_igUserId_key" ON "Contact"("socialAccountId", "igUserId");

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_lastAutomationId_fkey" FOREIGN KEY ("lastAutomationId") REFERENCES "Automation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

