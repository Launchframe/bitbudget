import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { normalizePayee } from "@/lib/envelope-matcher"
import { payeeMatchHashesForUser } from "@/lib/payee-hash"

const MAX_PAYEES = 500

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

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }
  const { payees } = body as { payees?: unknown }

  if (!Array.isArray(payees) || payees.length === 0) {
    return NextResponse.json({ suggestions: {} })
  }
  if (payees.length > MAX_PAYEES) {
    return NextResponse.json({ error: `Too many payees (max ${MAX_PAYEES})` }, { status: 400 })
  }
  if (!payees.every((p) => typeof p === "string")) {
    return NextResponse.json({ error: "payees must be strings" }, { status: 400 })
  }

  const userId = session.user.id
  const userRow = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true },
  })

  const normalizedToHashes = new Map<string, string[]>()
  for (const payee of payees as string[]) {
    const norm = normalizePayee(payee)
    if (norm && !normalizedToHashes.has(norm)) {
      normalizedToHashes.set(norm, payeeMatchHashesForUser(payee, userRow?.publicKey))
    }
  }

  const allHashes = [...new Set([...normalizedToHashes.values()].flat())]
  if (allHashes.length === 0) return NextResponse.json({ suggestions: {} })

  const rows = await prisma.payeeEnvelopeMapping.findMany({
    where: { userId, payeeHash: { in: allHashes } },
    select: { payeeHash: true, envelopeId: true },
  })

  const hashToEnvelope = new Map(rows.map((r) => [r.payeeHash, r.envelopeId]))

  const suggestions: Record<string, string> = {}
  for (const [norm, hashes] of normalizedToHashes) {
    for (const hash of hashes) {
      const envelopeId = hashToEnvelope.get(hash)
      if (envelopeId) {
        suggestions[norm] = envelopeId
        break
      }
    }
  }

  return NextResponse.json({ suggestions })
}
