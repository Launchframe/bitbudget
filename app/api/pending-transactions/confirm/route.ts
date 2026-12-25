import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { getBtcPriceForDate } from "@/lib/btc-price"
import {
  confirmEncryptedPendingTransactionAtomic,
  confirmPendingTransactionAtomic,
} from "@/lib/pending-transaction-confirm"
import { recordPayeeAliasAndMapping } from "@/lib/envelope-matcher"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"
import { jsonEncryptedTxnRow } from "@/lib/transaction-json"

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json()
  const {
    id,
    envelopeId: bodyEnvelopeId,
    payee,
    amount,
    date,
    notes,
    tags,
    payeePlain,
    sourcePayeePlain,
    encryptedPayload,
    encryptionVersion,
    transactionId,
  } = body

  if (!id) {
    return NextResponse.json({ error: "ID required" }, { status: 400 })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })
  const fullE2ee = userUsesFullE2eeTransactions(user?.privacyTier)

  if (fullE2ee) {
    if (typeof encryptedPayload !== "string" || typeof encryptionVersion !== "number") {
      return NextResponse.json(
        { error: "encryptedPayload and encryptionVersion required for full_e2ee" },
        { status: 400 },
      )
    }

    const encryptedPending = await prisma.encryptedPendingTransaction.findFirst({
      where: { id, userId: session.user.id },
    })
    if (!encryptedPending) {
      return NextResponse.json({ error: "Pending transaction not found" }, { status: 404 })
    }

    try {
      const transaction = await confirmEncryptedPendingTransactionAtomic(session.user.id, id, {
        id,
        encryptedPayload,
        encryptionVersion,
        transactionId: typeof transactionId === "string" ? transactionId : undefined,
      })
      if (!transaction) {
        return NextResponse.json(
          { error: "Pending transaction not found or already confirmed" },
          { status: 409 },
        )
      }

      const importedPlain =
        typeof sourcePayeePlain === "string" && sourcePayeePlain.trim()
          ? sourcePayeePlain.trim()
          : null
      const canonicalPlain =
        typeof payeePlain === "string" && payeePlain.trim() ? payeePlain.trim() : importedPlain
      const effectiveEnvelopeId = bodyEnvelopeId ?? null
      if (importedPlain && canonicalPlain && effectiveEnvelopeId) {
        await recordPayeeAliasAndMapping(
          session.user.id,
          importedPlain,
          canonicalPlain,
          effectiveEnvelopeId,
        )
      }

      return NextResponse.json(
        jsonEncryptedTxnRow({
          id: transaction.id,
          encryptedPayload: transaction.encryptedPayload,
          encryptionVersion: transaction.encryptionVersion,
          createdAt: new Date(transaction.createdAt),
          updatedAt: new Date(transaction.updatedAt),
        }),
        { status: 201 },
      )
    } catch (e) {
      const message = e instanceof Error ? e.message : "Confirm failed"
      return NextResponse.json({ error: message }, { status: 400 })
    }
  }

  const pending = await prisma.pendingTransaction.findFirst({
    where: { id, userId: session.user.id },
  })

  if (!pending) {
    return NextResponse.json({ error: "Pending transaction not found" }, { status: 404 })
  }

  const envelopeId = bodyEnvelopeId ?? pending.suggestedEnvelopeId
  if (!envelopeId) {
    return NextResponse.json({ error: "Envelope is required" }, { status: 400 })
  }

  const envelope = await prisma.envelope.findFirst({
    where: { id: envelopeId, userId: session.user.id },
  })
  if (!envelope) {
    return NextResponse.json({ error: "Envelope not found" }, { status: 404 })
  }

  const parsedDate =
    typeof date === "string" && date.trim() ? new Date(date) : undefined
  if (parsedDate !== undefined && Number.isNaN(parsedDate.getTime())) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 })
  }

  const effectiveDate = parsedDate ?? pending.date
  const btcPrice = await getBtcPriceForDate(effectiveDate.toISOString().split("T")[0]!)

  const transaction = await confirmPendingTransactionAtomic(
    session.user.id,
    id,
    envelopeId,
    {
      payee: typeof payee === "string" ? payee : undefined,
      amount: typeof amount === "number" ? amount : undefined,
      date: parsedDate,
      notes: notes === null ? null : typeof notes === "string" ? notes : undefined,
      tags:
        Array.isArray(tags) && tags.every((tag: unknown) => typeof tag === "string")
          ? tags
          : undefined,
      btcPrice,
    },
  )

  if (!transaction) {
    return NextResponse.json(
      { error: "Pending transaction not found or already confirmed" },
      { status: 409 },
    )
  }

  const importedPlain =
    typeof sourcePayeePlain === "string" && sourcePayeePlain.trim()
      ? sourcePayeePlain.trim()
      : typeof payeePlain === "string" && payeePlain.trim()
        ? payeePlain.trim()
        : null
  const canonicalPlain =
    typeof payeePlain === "string" && payeePlain.trim()
      ? payeePlain.trim()
      : importedPlain

  if (importedPlain && canonicalPlain) {
    await recordPayeeAliasAndMapping(
      session.user.id,
      importedPlain,
      canonicalPlain,
      envelopeId,
    )
  }

  return NextResponse.json(transaction, { status: 201 })
}