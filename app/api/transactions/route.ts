import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { getBtcPriceForDate, usdToSats } from "@/lib/btc-price"
import { isTransactionSource } from "@/lib/data"
import {
  parseTransactionDateInput,
  transactionCalendarDay,
  transactionDateFromDb,
} from "@/lib/transaction-dates"
import {
  parseTransactionQueryCalendarDate,
  utcEndOfCalendarDay,
} from "@/lib/transaction-query-dates"
import { deleteTransactionForUser } from "@/lib/transaction-batch-delete-server"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"
import { resolveSyntheticCreatedAt } from "@/lib/synthetic-created-at"
import {
  assertPlaintextTransactionWriteAllowed,
  createEncryptedTransactionForUser,
  listEncryptedTransactionsForUser,
} from "@/lib/transaction-tier-router"
import {
  isRandomTransactionId,
  validateTransactionEncryptedPayload,
} from "@/lib/transaction-record-crypto"
import { jsonEncryptedTxnRow, jsonTxnRow } from "@/lib/transaction-json"
import { assertClientEncryptedString } from "@/lib/client-sensitive-field"

const TXN_TYPES = new Set(["expense", "credit"])

/** Sources where `satsAmount` is authoritative and must not be recomputed from USD on edit. */
const SAT_NATIVE_SOURCES = new Set<string>(["onchain_xpub", "onchain_wallet"])

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const privacyUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })
  const fullE2eeList = userUsesFullE2eeTransactions(privacyUser?.privacyTier)

  const { searchParams } = req.nextUrl
  const envelopeId = searchParams.get("envelopeId")
  const startDate = searchParams.get("startDate")
  const endDate = searchParams.get("endDate")
  const type = searchParams.get("type")

  const where: Record<string, unknown> = { userId: session.user.id }
  if (envelopeId) where.envelopeId = envelopeId
  if (type && type !== "all") where.type = type
  // YYYY-MM-DD bounds in UTC so splits (recent vs older) match client `startDateForRecentWindow` / `dayBeforeIsoDate`.
  if (!fullE2eeList && (startDate || endDate)) {
    const gte = startDate ? parseTransactionQueryCalendarDate(startDate) : null
    const lte = endDate ? utcEndOfCalendarDay(endDate) : null
    if (startDate && !gte) {
      return NextResponse.json({ error: "Invalid startDate (expected YYYY-MM-DD)" }, { status: 400 })
    }
    if (endDate && !lte) {
      return NextResponse.json({ error: "Invalid endDate (expected YYYY-MM-DD)" }, { status: 400 })
    }
    where.date = {
      ...(gte ? { gte } : {}),
      ...(lte ? { lte } : {}),
    }
  }

  const sinceParam = searchParams.get("since")
  let sinceDate: Date | undefined
  if (sinceParam) {
    sinceDate = new Date(sinceParam)
    if (Number.isNaN(sinceDate.getTime())) {
      return NextResponse.json({ error: "Invalid since parameter" }, { status: 400 })
    }
    if (!fullE2eeList) {
      where.updatedAt = { gte: sinceDate }
    }
  }

  if (fullE2eeList) {
    // Synthetic UTC-midnight updatedAt breaks ?since= incremental sync; return full encrypted set.
    void sinceDate
    const encrypted = await listEncryptedTransactionsForUser(session.user.id)
    return NextResponse.json(encrypted.map(jsonEncryptedTxnRow))
  }

  const transactions = await prisma.transaction.findMany({
    where,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { fundingBatch: { select: { periodKey: true, kind: true } } },
  })

  return NextResponse.json(transactions.map(jsonTxnRow))
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const privacyUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true, publicKey: true, encryptedPrivacyKey: true },
  })
  const fullE2eeWrite = userUsesFullE2eeTransactions(privacyUser?.privacyTier)
  const requiresFieldEncryption = Boolean(privacyUser?.encryptedPrivacyKey?.trim())

  const body = await req.json()
  const {
    id: clientId,
    date,
    payee,
    amount,
    type,
    envelopeId,
    tags,
    notes,
    source,
    satsAmount,
    encryptedPayload,
    encryptionVersion,
    syntheticCreatedAtExplicit,
  } = body

  if (fullE2eeWrite) {
    if (encryptedPayload == null || encryptionVersion == null) {
      return NextResponse.json(
        { error: "Missing required E2EE fields (encryptedPayload, encryptionVersion)" },
        { status: 400 },
      )
    }
    if (
      typeof encryptionVersion !== "number" ||
      encryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION
    ) {
      return NextResponse.json({ error: "Invalid encryptionVersion" }, { status: 400 })
    }
    if (!validateTransactionEncryptedPayload(encryptedPayload)) {
      return NextResponse.json({ error: "Invalid encryptedPayload" }, { status: 400 })
    }
    if (clientId !== undefined && typeof clientId === "string" && !isRandomTransactionId(clientId)) {
      return NextResponse.json({ error: "id must be a random UUID for E2EE transactions" }, { status: 400 })
    }
  } else if (!date || payee == null || amount == null || !type || !envelopeId) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
  }
  if (!fullE2eeWrite) {
    if (typeof payee !== "string" || payee.trim().length === 0) {
      return NextResponse.json({ error: "Invalid payee" }, { status: 400 })
    }
    try {
      assertClientEncryptedString(payee.trim(), {
        userHasEncryption: requiresFieldEncryption,
        field: "payee",
      })
      if (typeof notes === "string" && notes.trim()) {
        assertClientEncryptedString(notes, {
          userHasEncryption: requiresFieldEncryption,
          field: "notes",
        })
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Encryption required"
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    if (!TXN_TYPES.has(type)) {
      return NextResponse.json({ error: "type must be expense or credit" }, { status: 400 })
    }
  }
  const amountNum = typeof amount === "number" ? amount : Number(amount)
  if (!fullE2eeWrite && (!Number.isFinite(amountNum) || amountNum <= 0)) {
    return NextResponse.json({ error: "Invalid amount" }, { status: 400 })
  }
  let tagsStored: string = JSON.stringify([])
  if (tags !== undefined && tags !== null) {
    if (typeof tags === "string") {
      try {
        assertClientEncryptedString(tags, {
          userHasEncryption: requiresFieldEncryption,
          field: "tags",
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Encryption required"
        return NextResponse.json({ error: msg }, { status: 400 })
      }
      tagsStored = tags
    } else if (Array.isArray(tags) && tags.every((x) => typeof x === "string")) {
      if (requiresFieldEncryption && tags.length > 0) {
        return NextResponse.json({ error: "tags must be client-encrypted" }, { status: 400 })
      }
      tagsStored = JSON.stringify(tags)
    } else {
      return NextResponse.json({ error: "tags must be an array of strings or encrypted string" }, { status: 400 })
    }
  }
  if (source !== undefined && source !== null && !isTransactionSource(source)) {
    return NextResponse.json({ error: "Invalid source" }, { status: 400 })
  }
  let explicitSats: number | null = null
  if (satsAmount !== undefined && satsAmount !== null) {
    const n = typeof satsAmount === "number" ? satsAmount : Number(satsAmount)
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      return NextResponse.json({ error: "satsAmount must be a non-negative integer" }, { status: 400 })
    }
    explicitSats = n
  }

  if (!fullE2eeWrite) {
    const envelope = await prisma.envelope.findFirst({
      where: { id: envelopeId, userId: session.user.id },
    })
    if (!envelope) {
      return NextResponse.json({ error: "Envelope not found" }, { status: 404 })
    }
  }

  if (fullE2eeWrite) {
    let explicitCreatedAt: Date | undefined
    if (syntheticCreatedAtExplicit != null) {
      explicitCreatedAt = new Date(String(syntheticCreatedAtExplicit))
      if (Number.isNaN(explicitCreatedAt.getTime())) {
        return NextResponse.json({ error: "Invalid syntheticCreatedAtExplicit" }, { status: 400 })
      }
    }
    const transaction = await createEncryptedTransactionForUser({
      userId: session.user.id,
      privacyTier: privacyUser!.privacyTier,
      publicKeyHex: privacyUser!.publicKey ?? "",
      encryptedPayload: String(encryptedPayload),
      encryptionVersion: Number(encryptionVersion),
      id: typeof clientId === "string" && clientId.trim() ? clientId : undefined,
      syntheticCreatedAt: explicitCreatedAt ? { explicit: explicitCreatedAt } : undefined,
    })
    return NextResponse.json(jsonEncryptedTxnRow(transaction), { status: 201 })
  }

  assertPlaintextTransactionWriteAllowed(privacyUser?.privacyTier)

  const txnDate = parseTransactionDateInput(String(date))
  if (!txnDate) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 })
  }
  const dateStr = transactionCalendarDay(String(date))
  const absAmount = Math.abs(amountNum)
  let resolvedSats: number | null
  if (explicitSats !== null) {
    resolvedSats = explicitSats
  } else {
    const btcPrice = await getBtcPriceForDate(dateStr)
    resolvedSats = btcPrice ? usdToSats(absAmount, btcPrice) : null
  }

  const transaction = await prisma.transaction.create({
    data: {
      userId: session.user.id,
      envelopeId,
      date: txnDate,
      payee: payee.trim(),
      amount: absAmount,
      type,
      tags: tagsStored,
      notes: notes || null,
      satsAmount: resolvedSats,
      ...(source ? { source } : {}),
    },
  })

  return NextResponse.json(jsonTxnRow(transaction), { status: 201 })
}

export async function PUT(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const privacyUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true, publicKey: true, encryptedPrivacyKey: true },
  })
  const fullE2eeWrite = userUsesFullE2eeTransactions(privacyUser?.privacyTier)
  const requiresFieldEncryption = Boolean(privacyUser?.encryptedPrivacyKey?.trim())

  const body = await req.json()
  const {
    id,
    date,
    payee,
    amount,
    type,
    envelopeId,
    tags,
    notes,
    satsAmount: satsAmountInput,
    encryptedPayload,
    encryptionVersion,
  } = body

  if (!id) {
    return NextResponse.json({ error: "Transaction ID required" }, { status: 400 })
  }

  if (fullE2eeWrite) {
    if (encryptedPayload == null || encryptionVersion == null) {
      return NextResponse.json(
        { error: "encryptedPayload and encryptionVersion required for E2EE transaction update" },
        { status: 400 },
      )
    }
    if (
      typeof encryptionVersion !== "number" ||
      encryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION
    ) {
      return NextResponse.json({ error: "Invalid encryptionVersion" }, { status: 400 })
    }
    if (!validateTransactionEncryptedPayload(encryptedPayload)) {
      return NextResponse.json({ error: "Invalid encryptedPayload" }, { status: 400 })
    }
    const existingEnc = await prisma.encryptedTransaction.findFirst({
      where: { id, userId: session.user.id },
    })
    if (!existingEnc) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 })
    }
    const updatedAt = resolveSyntheticCreatedAt({ coarsenToUtcDay: true })
    const updatedE2ee = await prisma.encryptedTransaction.update({
      where: { id },
      data: {
        encryptedPayload: String(encryptedPayload),
        encryptionVersion: Number(encryptionVersion),
        updatedAt,
      },
    })
    return NextResponse.json(jsonEncryptedTxnRow(updatedE2ee))
  }

  const existing = await prisma.transaction.findFirst({
    where: { id, userId: session.user.id },
  })
  if (!existing) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 })
  }
  assertPlaintextTransactionWriteAllowed(privacyUser?.privacyTier)

  if (envelopeId !== undefined) {
    if (typeof envelopeId !== "string" || envelopeId.trim() === "") {
      return NextResponse.json({ error: "Invalid envelopeId" }, { status: 400 })
    }
    if (envelopeId !== existing.envelopeId) {
      const envelope = await prisma.envelope.findFirst({
        where: { id: envelopeId, userId: session.user.id },
      })
      if (!envelope) {
        return NextResponse.json({ error: "Envelope not found" }, { status: 404 })
      }
    }
  }

  if (date !== undefined && parseTransactionDateInput(String(date)) == null) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 })
  }
  if (amount !== undefined) {
    const n = typeof amount === "number" ? amount : Number(amount)
    if (!Number.isFinite(n) || n <= 0) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 })
    }
  }
  if (type !== undefined && !TXN_TYPES.has(type)) {
    return NextResponse.json({ error: "type must be expense or credit" }, { status: 400 })
  }
  if (payee !== undefined) {
    if (typeof payee !== "string" || payee.trim().length === 0) {
      return NextResponse.json({ error: "Invalid payee" }, { status: 400 })
    }
    try {
      assertClientEncryptedString(payee.trim(), {
        userHasEncryption: requiresFieldEncryption,
        field: "payee",
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Encryption required"
      return NextResponse.json({ error: msg }, { status: 400 })
    }
  }
  let tagsStoredPut: string | undefined
  if (tags !== undefined) {
    if (typeof tags === "string") {
      try {
        assertClientEncryptedString(tags, {
          userHasEncryption: requiresFieldEncryption,
          field: "tags",
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Encryption required"
        return NextResponse.json({ error: msg }, { status: 400 })
      }
      tagsStoredPut = tags
    } else if (Array.isArray(tags) && tags.every((x) => typeof x === "string")) {
      if (requiresFieldEncryption && tags.length > 0) {
        return NextResponse.json({ error: "tags must be client-encrypted" }, { status: 400 })
      }
      tagsStoredPut = JSON.stringify(tags)
    } else {
      return NextResponse.json({ error: "tags must be an array of strings or encrypted string" }, { status: 400 })
    }
  }
  if (notes !== undefined && notes !== null && typeof notes === "string" && notes.trim()) {
    try {
      assertClientEncryptedString(notes, {
        userHasEncryption: requiresFieldEncryption,
        field: "notes",
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Encryption required"
      return NextResponse.json({ error: msg }, { status: 400 })
    }
  }
  let explicitSats: number | null | undefined
  if (satsAmountInput !== undefined) {
    if (satsAmountInput === null) {
      explicitSats = null
    } else {
      const n = typeof satsAmountInput === "number" ? satsAmountInput : Number(satsAmountInput)
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        return NextResponse.json({ error: "satsAmount must be a non-negative integer" }, { status: 400 })
      }
      explicitSats = n
    }
  }

  const newDate =
    date !== undefined ? parseTransactionDateInput(String(date))! : existing.date
  const newAmount =
    amount !== undefined ? Math.abs(typeof amount === "number" ? amount : Number(amount)) : existing.amount

  let satsAmount: number | null = existing.satsAmount
  if (explicitSats !== undefined) {
    satsAmount = explicitSats
  } else if (date !== undefined || amount !== undefined) {
    if (!SAT_NATIVE_SOURCES.has(existing.source)) {
      const dateStr = transactionCalendarDay(
        date !== undefined ? String(date) : transactionDateFromDb(existing.date),
      )
      const btcPrice = await getBtcPriceForDate(dateStr)
      satsAmount = btcPrice ? usdToSats(newAmount, btcPrice) : null
    }
  }

  const updated = await prisma.transaction.update({
    where: { id },
    data: {
      ...(date !== undefined && { date: newDate }),
      ...(payee !== undefined && { payee: payee.trim() }),
      ...(amount !== undefined && { amount: newAmount }),
      ...(type !== undefined && { type }),
      ...(envelopeId !== undefined && { envelopeId }),
      ...(tagsStoredPut !== undefined && { tags: tagsStoredPut }),
      ...(notes !== undefined && { notes: notes || null }),
      satsAmount,
    },
  })

  return NextResponse.json(jsonTxnRow(updated))
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const id = searchParams.get("id")
  const all = searchParams.get("all")

  if (all === "true") {
    const privacyUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { privacyTier: true },
    })
    if (userUsesFullE2eeTransactions(privacyUser?.privacyTier)) {
      const { count } = await prisma.encryptedTransaction.deleteMany({
        where: { userId: session.user.id },
      })
      return NextResponse.json({ deleted: count })
    }
    const { count } = await prisma.transaction.deleteMany({
      where: { userId: session.user.id },
    })
    return NextResponse.json({ deleted: count })
  }

  if (!id) {
    return NextResponse.json({ error: "Transaction ID required" }, { status: 400 })
  }

  const privacyUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })
  if (userUsesFullE2eeTransactions(privacyUser?.privacyTier)) {
    const enc = await prisma.encryptedTransaction.findFirst({
      where: { id, userId: session.user.id },
    })
    if (!enc) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 })
    }
    await prisma.encryptedTransaction.delete({ where: { id } })
    return NextResponse.json({ success: true, deletedIds: [id] })
  }

  const txn = await prisma.transaction.findFirst({
    where: { id, userId: session.user.id },
  })
  if (!txn) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 })
  }

  const deletedIds = await deleteTransactionForUser(session.user.id, id)
  if (!deletedIds) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 })
  }

  return NextResponse.json({ success: true, deletedIds })
}
