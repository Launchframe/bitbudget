import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { getBtcPriceForDate } from "@/lib/btc-price"
import {
  confirmEncryptedPendingTransactionAtomic,
  confirmPendingTransactionAtomic,
  type EncryptedPendingConfirmBody,
} from "@/lib/pending-transaction-confirm"
import { recordPayeeAliasAndMapping } from "@/lib/envelope-matcher"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let payeePlainById: Record<string, string> = {}
  let encryptedConfirmations: EncryptedPendingConfirmBody[] = []
  try {
    const body = await req.json()
    if (body?.payeePlainById && typeof body.payeePlainById === "object") {
      payeePlainById = body.payeePlainById as Record<string, string>
    }
    if (Array.isArray(body?.encryptedConfirmations)) {
      encryptedConfirmations = body.encryptedConfirmations as EncryptedPendingConfirmBody[]
    }
  } catch {
    /* empty body */
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })
  const fullE2ee = userUsesFullE2eeTransactions(user?.privacyTier)

  if (fullE2ee) {
    let confirmed = 0
    for (const item of encryptedConfirmations) {
      if (
        typeof item?.id !== "string" ||
        typeof item?.encryptedPayload !== "string" ||
        typeof item?.encryptionVersion !== "number"
      ) {
        continue
      }
      const pendingId = item.id
      const transaction = await confirmEncryptedPendingTransactionAtomic(
        session.user.id,
        pendingId,
        item,
      )
      if (!transaction) continue
      const plain = payeePlainById[pendingId]?.trim()
      if (plain) {
        /* envelope id is inside ciphertext; alias mapping skipped without client envelope map */
      }
      confirmed++
    }
    return NextResponse.json({ confirmed })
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

    const plain = payeePlainById[pending.id]?.trim()
    if (plain) {
      await recordPayeeAliasAndMapping(session.user.id, plain, plain, envelopeId)
    }
    confirmed++
  }

  return NextResponse.json({ confirmed })
}