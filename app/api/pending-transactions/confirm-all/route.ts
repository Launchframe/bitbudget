import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { getBtcPriceForDate } from "@/lib/btc-price"
import { confirmPendingTransactionAtomic } from "@/lib/pending-transaction-confirm"
import { recordPayeeMappingByHashes } from "@/lib/envelope-matcher"

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let payeeMappingHashesById: Record<string, string[]> = {}
  try {
    const body = await req.json()
    if (body?.payeePlainById !== undefined) {
      return NextResponse.json(
        { error: "payeePlainById is no longer accepted; send payeeMappingHashesById instead" },
        { status: 400 },
      )
    }
    if (body?.payeeMappingHashesById && typeof body.payeeMappingHashesById === "object") {
      payeeMappingHashesById = body.payeeMappingHashesById as Record<string, string[]>
    }
  } catch {
    /* empty body */
  }

  const pendingList = await prisma.pendingTransaction.findMany({
    where: {
      userId: session.user.id,
      suggestedEnvelopeId: { not: null },
    },
    orderBy: { createdAt: "desc" },
  })

  let confirmed = 0
  for (const pending of pendingList) {
    const envelopeId = pending.suggestedEnvelopeId!
    const envelope = await prisma.envelope.findFirst({
      where: { id: envelopeId, userId: session.user.id },
    })
    if (!envelope) continue

    const dateStr = pending.date.toISOString().split("T")[0]!
    const btcPrice = await getBtcPriceForDate(dateStr)

    const transaction = await confirmPendingTransactionAtomic(
      session.user.id,
      pending.id,
      envelopeId,
      { btcPrice },
    )
    if (!transaction) continue

    const hashes = payeeMappingHashesById[pending.id]
    if (Array.isArray(hashes) && hashes.length > 0) {
      await recordPayeeMappingByHashes(session.user.id, hashes, envelopeId)
    }
    confirmed++
  }

  return NextResponse.json({ confirmed })
}