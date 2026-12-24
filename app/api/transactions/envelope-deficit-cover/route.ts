import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import {
  createManualDeficitCover,
  type ManualDeficitCoverEntry,
} from "@/lib/envelope-sweep"

const MONTH_KEY_RE = /^\d{4}-\d{2}$/

export function parseEntries(body: unknown): ManualDeficitCoverEntry[] | null {
  const parsed = parseDeficitCoverBody(body)
  return parsed?.entries ?? null
}

export function parseDeficitCoverBody(
  body: unknown,
): { entries: ManualDeficitCoverEntry[]; monthKey?: string } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null
  const { entries, monthKey } = body as { entries?: unknown; monthKey?: unknown }
  if (!Array.isArray(entries)) return null

  const parsed: ManualDeficitCoverEntry[] = []
  for (const row of entries) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) return null
    const { envelopeId, amount } = row as { envelopeId?: unknown; amount?: unknown }
    if (typeof envelopeId !== "string" || envelopeId.trim().length === 0) return null
    const amountNum = typeof amount === "number" ? amount : Number(amount)
    if (!Number.isFinite(amountNum) || amountNum <= 0) return null
    parsed.push({ envelopeId: envelopeId.trim(), amount: amountNum })
  }
  if (parsed.length === 0) return null

  let month: string | undefined
  if (monthKey !== undefined) {
    if (typeof monthKey !== "string" || !MONTH_KEY_RE.test(monthKey.trim())) return null
    month = monthKey.trim()
  }
  return { entries: parsed, monthKey: month }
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

  const parsed = parseDeficitCoverBody(body)
  if (!parsed) {
    return NextResponse.json(
      { error: "entries must be a non-empty array of { envelopeId, amount }" },
      { status: 400 },
    )
  }

  const created = await createManualDeficitCover(session.user.id, parsed.entries, {
    monthKey: parsed.monthKey,
  })
  if (created <= 0) {
    return NextResponse.json(
      {
        error:
          "Could not cover from Savings. The envelope may not be overdrawn this month, or Savings may not have enough.",
      },
      { status: 400 },
    )
  }

  return NextResponse.json({ ok: true, created })
}
