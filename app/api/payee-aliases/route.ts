import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { normalizePayeeKey } from "@/lib/payee-canonical"
import {
  assertClientEncryptedString,
  hashStoredLabelKey,
} from "@/lib/client-sensitive-field"
import { loadUserClientEncryptionMeta } from "@/lib/user-client-encryption"

import { assertPlaintextLabelLength, assertSealedFieldLength } from "@/lib/sealed-field-limits"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const rows = await prisma.payeeDisplayAlias.findMany({
    where: { userId: session.user.id },
    orderBy: { updatedAt: "desc" },
  })

  return NextResponse.json(
    rows.map((r) => ({
      id: r.id,
      sourceNormalized: r.sourceNormalized,
      canonicalPayee: r.canonicalPayee,
    })),
  )
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const { requiresEncryption, publicKeyHex } = await loadUserClientEncryptionMeta(session.user.id)

  const sourceLabelEnc =
    typeof (body as { sourceNormalized?: unknown }).sourceNormalized === "string"
      ? (body as { sourceNormalized: string }).sourceNormalized.trim()
      : typeof (body as { sourceLabel?: unknown }).sourceLabel === "string"
        ? (body as { sourceLabel: string }).sourceLabel.trim()
        : ""
  const canonicalPayee =
    typeof (body as { canonicalPayee?: unknown }).canonicalPayee === "string"
      ? (body as { canonicalPayee: string }).canonicalPayee.trim()
      : ""
  const sourceHashIn =
    typeof (body as { sourceHash?: unknown }).sourceHash === "string"
      ? (body as { sourceHash: string }).sourceHash.trim()
      : ""

  if (!sourceLabelEnc || !canonicalPayee) {
    return NextResponse.json(
      { error: "sourceNormalized (or sourceLabel) and canonicalPayee are required" },
      { status: 400 },
    )
  }
  try {
    if (!requiresEncryption) {
      if (typeof (body as { sourceLabel?: unknown }).sourceLabel === "string") {
        assertPlaintextLabelLength((body as { sourceLabel: string }).sourceLabel, "sourceLabel")
      }
      if (typeof (body as { canonicalPayee?: unknown }).canonicalPayee === "string") {
        assertPlaintextLabelLength((body as { canonicalPayee: string }).canonicalPayee, "canonicalPayee")
      }
    }
    assertSealedFieldLength(sourceLabelEnc, "sourceNormalized")
    assertSealedFieldLength(canonicalPayee, "canonicalPayee")
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid field length"
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  try {
    assertClientEncryptedString(sourceLabelEnc, {
      userHasEncryption: requiresEncryption,
      field: "sourceNormalized",
    })
    assertClientEncryptedString(canonicalPayee, {
      userHasEncryption: requiresEncryption,
      field: "canonicalPayee",
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Encryption required"
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  let sourceHash = sourceHashIn
  if (!sourceHash && !requiresEncryption) {
    const sourcePlainHint =
      typeof (body as { sourceLabel?: unknown }).sourceLabel === "string"
        ? normalizePayeeKey((body as { sourceLabel: string }).sourceLabel)
        : ""
    if (sourcePlainHint.length >= 2) {
      sourceHash = hashStoredLabelKey(sourcePlainHint, publicKeyHex)
    }
  }
  if (!sourceHash) {
    return NextResponse.json({ error: "sourceHash is required" }, { status: 400 })
  }
  if (
    requiresEncryption &&
    typeof (body as { sourceLabel?: unknown }).sourceLabel === "string" &&
    (body as { sourceLabel: string }).sourceLabel.trim()
  ) {
    return NextResponse.json({ error: "sourceLabel plaintext is not accepted" }, { status: 400 })
  }

  const row = await prisma.payeeDisplayAlias.upsert({
    where: {
      userId_sourceHash: {
        userId: session.user.id,
        sourceHash,
      },
    },
    create: {
      userId: session.user.id,
      sourceHash,
      sourceNormalized: sourceLabelEnc,
      canonicalPayee,
    },
    update: {
      canonicalPayee,
      sourceNormalized: sourceLabelEnc,
    },
  })

  return NextResponse.json(
    {
      id: row.id,
      sourceNormalized: row.sourceNormalized,
      canonicalPayee: row.canonicalPayee,
    },
    { status: 201 },
  )
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const id = req.nextUrl.searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 })
  }

  const result = await prisma.payeeDisplayAlias.deleteMany({
    where: { id, userId: session.user.id },
  })

  if (result.count === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json({ ok: true })
}