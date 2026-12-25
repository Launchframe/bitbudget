import { prisma } from "@/lib/db"

/** Queue an unknown sender for admin review without storing sample transaction data. */
export async function queueSenderForReview(senderAddress: string): Promise<void> {
  const domain = senderAddress.split("@")[1]
  const domainPattern = domain ? `*@${domain}` : null

  const approved = await prisma.approvedReceiptSender.findFirst({
    where: {
      OR: [
        { senderPattern: senderAddress },
        ...(domainPattern ? [{ senderPattern: domainPattern }] : []),
      ],
    },
  })
  if (approved) return

  const existing = await prisma.pendingSenderReview.findFirst({
    where: { senderAddress, status: "pending" },
  })

  if (existing) {
    await prisma.pendingSenderReview.update({
      where: { id: existing.id },
      data: {
        occurrenceCount: { increment: 1 },
        lastSeenAt: new Date(),
      },
    })
  } else {
    await prisma.pendingSenderReview.create({
      data: { senderAddress },
    })
  }
}