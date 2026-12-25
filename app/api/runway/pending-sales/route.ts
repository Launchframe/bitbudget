import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  bodyUsesClientEncryption,
} from "@/lib/client-encrypted-payload"
import {
  parsePendingSaleCreateBody,
  parsePendingSaleCreateStatus,
  parsePendingSaleUpdateBody,
  pendingSaleUpdateError,
} from "@/lib/pending-sale"
import {
  parseEncryptedPutBody,
  zeroedPendingSaleSensitiveCreate,
  zeroedPendingSaleSensitivePrisma,
} from "@/lib/runway-record-crypto"
import {
  assertNoPlaintextOnEncryptedSaleRow,
  assertRunwayWriteAllowed,
  loadRunwayEncryptionUser,
  rowStoresClientEncryption,
  userRequiresRunwayClientEncryption,
} from "@/lib/runway-server-write-guard"

/** Shape of a pending-sale row selected from the DB. */
interface PendingSaleRow {
  id: string
  status: string
  sats: bigint
  markPriceUsd: Prisma.Decimal
  proceedsUsd: Prisma.Decimal | null
  linkedTransactionId: string | null
  encryptedPayload: string | null
  encryptionVersion: number
  createdAt: Date
  updatedAt: Date
}

function serializeSale(row: PendingSaleRow) {
  const base = {
    id: row.id,
    status: row.status,
    encryptionVersion: row.encryptionVersion ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
  if (row.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION && row.encryptedPayload) {
    return { ...base, encryptedPayload: row.encryptedPayload }
  }
  return {
    ...base,
    sats: Number(row.sats),
    markPriceUsd: Number(row.markPriceUsd),
    proceedsUsd: row.proceedsUsd == null ? null : Number(row.proceedsUsd),
    linkedTransactionId: row.linkedTransactionId,
  }
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const userId = session.user.id

  const rows = (await prisma.pendingBtcSale.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  })) as PendingSaleRow[]

  return NextResponse.json({ sales: rows.map(serializeSale) })
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const userId = session.user.id

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const bodyObj =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null

  const statusParsed = parsePendingSaleCreateStatus(raw)
  if (!statusParsed.ok) {
    return NextResponse.json({ error: statusParsed.error }, { status: 400 })
  }

  const encryptionUser = await loadRunwayEncryptionUser(userId)
  const writeAllowed = assertRunwayWriteAllowed(encryptionUser, bodyObj)
  if (!writeAllowed.ok) {
    return NextResponse.json({ error: writeAllowed.error }, { status: writeAllowed.status })
  }

  let encryptionVersion = 0
  let encryptedPayload: string | null = null
  let useZeroedSensitive = false
  if (bodyObj) {
    try {
      const enc = parseEncryptedPutBody(bodyObj)
      encryptionVersion = enc.encryptionVersion
      encryptedPayload = enc.encryptedPayload
      if (encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
        useZeroedSensitive = true
      }
    } catch {
      return NextResponse.json(
        { error: "Encrypted sale payload is invalid. Unlock the app and try again." },
        { status: 400 },
      )
    }
  }

  const parsed = parsePendingSaleCreateBody(raw)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }
  const v = parsed.value

  const sensitiveFields = useZeroedSensitive
    ? zeroedPendingSaleSensitiveCreate()
    : {
        sats: BigInt(v.sats),
        markPriceUsd: new Prisma.Decimal(v.markPriceUsd),
        proceedsUsd: null,
        linkedTransactionId: null,
      }

  const created = (await prisma.pendingBtcSale.create({
    data: {
      userId,
      status: statusParsed.value,
      encryptedPayload,
      encryptionVersion,
      ...sensitiveFields,
    },
  })) as PendingSaleRow

  return NextResponse.json({ sale: serializeSale(created) }, { status: 201 })
}

function resolveSaleId(req: NextRequest, body: unknown): string | null {
  const queryId = req.nextUrl.searchParams.get("id")
  if (queryId != null && queryId.trim() !== "") return queryId.trim()
  if (
    typeof body === "object" &&
    body !== null &&
    typeof (body as Record<string, unknown>).id === "string"
  ) {
    const bodyId = (body as Record<string, string>).id.trim()
    if (bodyId !== "") return bodyId
  }
  return null
}

export async function PATCH(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const userId = session.user.id

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const id = resolveSaleId(req, raw)
  if (!id) {
    return NextResponse.json({ error: "Sale id is required" }, { status: 400 })
  }

  const bodyObj =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null

  const existing = (await prisma.pendingBtcSale.findFirst({
    where: { id, userId },
  })) as PendingSaleRow | null
  if (!existing) {
    return NextResponse.json({ error: "Sale not found" }, { status: 404 })
  }

  const plaintextGuard = assertNoPlaintextOnEncryptedSaleRow(
    existing.encryptionVersion,
    bodyObj,
  )
  if (!plaintextGuard.ok) {
    return NextResponse.json({ error: plaintextGuard.error }, { status: plaintextGuard.status })
  }

  const encryptionUser = await loadRunwayEncryptionUser(userId)
  const writeAllowed = assertRunwayWriteAllowed(encryptionUser, bodyObj, {
    allowPublicFieldsOnly: true,
  })
  if (!writeAllowed.ok) {
    return NextResponse.json({ error: writeAllowed.error }, { status: writeAllowed.status })
  }

  let encryptionVersion: number | undefined
  let encryptedPayload: string | null | undefined
  let zeroed: ReturnType<typeof zeroedPendingSaleSensitivePrisma> | null = null
  const encryptedWrite = bodyObj != null && bodyUsesClientEncryption(bodyObj)
  if (bodyObj) {
    try {
      const enc = parseEncryptedPutBody(bodyObj)
      if (enc.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
        encryptionVersion = enc.encryptionVersion
        encryptedPayload = enc.encryptedPayload
        zeroed = zeroedPendingSaleSensitivePrisma()
      }
    } catch {
      return NextResponse.json(
        { error: "Encrypted sale payload is invalid. Unlock the app and try again." },
        { status: 400 },
      )
    }
  }

  const parsed = parsePendingSaleUpdateBody(raw)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  const u = parsed.value
  const rowIsEncrypted = rowStoresClientEncryption(existing.encryptionVersion)
  const transitionError = pendingSaleUpdateError(
    {
      status: existing.status,
      proceedsUsd: existing.proceedsUsd == null ? null : Number(existing.proceedsUsd),
    },
    u,
    {
      encrypted: encryptedWrite || rowIsEncrypted,
    },
  )
  if (transitionError) {
    return NextResponse.json({ error: transitionError }, { status: 400 })
  }

  const data: Prisma.PendingBtcSaleUpdateInput = {}
  if (u.status !== undefined) data.status = u.status
  const allowPlaintextSensitive =
    !rowIsEncrypted && !encryptedWrite && !userRequiresRunwayClientEncryption(encryptionUser)
  if (allowPlaintextSensitive) {
    if (u.proceedsUsd !== undefined) {
      data.proceedsUsd =
        u.proceedsUsd == null ? null : new Prisma.Decimal(u.proceedsUsd)
    }
    if (u.linkedTransactionId !== undefined) {
      data.linkedTransactionId = u.linkedTransactionId
    }
  }
  if (zeroed) {
    Object.assign(data, zeroed)
    data.encryptedPayload = encryptedPayload ?? null
    data.encryptionVersion = encryptionVersion
  }

  const updated = (await prisma.pendingBtcSale.update({
    where: { id: existing.id },
    data,
  })) as PendingSaleRow

  return NextResponse.json({ sale: serializeSale(updated) })
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const userId = session.user.id

  const id = req.nextUrl.searchParams.get("id")?.trim()
  if (!id) {
    return NextResponse.json({ error: "Sale id is required" }, { status: 400 })
  }

  const result = await prisma.pendingBtcSale.deleteMany({ where: { id, userId } })
  if (result.count === 0) {
    return NextResponse.json({ error: "Sale not found" }, { status: 404 })
  }

  return NextResponse.json({ success: true, deletedId: id })
}