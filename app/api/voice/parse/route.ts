import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { matchEnvelope } from "@/lib/envelope-matcher"
import { premiumForbiddenResponse, requirePremiumOrTrial } from "@/lib/subscription"
import { todayTransactionCalendarDay } from "@/lib/transaction-dates"
import { parseVoiceTranscriptLocal } from "@/lib/voice-transcript-parser"

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await requirePremiumOrTrial(session.user.id))) {
    return premiumForbiddenResponse("Voice entry requires premium or an active premium trial")
  }

  const body = await req.json()
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : ""
  if (!transcript) {
    return NextResponse.json({ error: "transcript is required" }, { status: 400 })
  }

  const clientToday =
    typeof body?.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
      ? body.today
      : todayTransactionCalendarDay()

  const envelopes = await prisma.envelope.findMany({
    where: { userId: session.user.id, archived: false },
    select: { id: true, name: true },
  })

  try {
    const parsed = parseVoiceTranscriptLocal(transcript, {
      clientToday,
      envelopes,
    })

    let envelopeId = parsed.envelopeId
    let envelopeName = parsed.envelopeName

    if (parsed.payee) {
      const historyMatch = await matchEnvelope(session.user.id, parsed.payee)
      if (historyMatch && !envelopeId) {
        envelopeId = historyMatch.envelopeId
        const env = envelopes.find((e) => e.id === historyMatch.envelopeId)
        envelopeName = env?.name ?? envelopeName
      }
    }

    return NextResponse.json({
      payee: parsed.payee,
      amount: parsed.amount,
      envelopeId,
      envelopeName,
      date: parsed.date,
    })
  } catch (err) {
    console.error("voice parse error:", err)
    return NextResponse.json({ error: "Failed to parse voice input" }, { status: 500 })
  }
}