import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { privacyTierUpdateBlockedResponse } from "@/lib/privacy-tier-update-guard"

type PrivacyPreferencesBody = {
  privacyTier?: unknown
  thirdPartyAiReceiptParsingEnabled?: unknown
  /** @deprecated alias — use thirdPartyAiReceiptParsingEnabled */
  aiParsingEnabled?: unknown
}

function parsePrivacyPreferencesBody(raw: unknown): PrivacyPreferencesBody | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null
  return raw as PrivacyPreferencesBody
}

export async function PATCH(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let parsed: unknown
  try {
    parsed = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const body = parsePrivacyPreferencesBody(parsed)
  if (!body) {
    return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 })
  }

  const aiOptInRaw =
    body.thirdPartyAiReceiptParsingEnabled !== undefined
      ? body.thirdPartyAiReceiptParsingEnabled
      : body.aiParsingEnabled

  const hasTier = body.privacyTier !== undefined
  const hasAi = aiOptInRaw !== undefined

  if (!hasTier && !hasAi) {
    return NextResponse.json({ error: "No privacy preferences to update" }, { status: 400 })
  }

  if (hasTier) {
    const tierUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { privacyTier: true, email: true },
    })
    const tierBlock = await privacyTierUpdateBlockedResponse(
      session.user.id,
      tierUser?.email ?? session.user.email ?? null,
      tierUser?.privacyTier,
      body.privacyTier,
    )
    if (tierBlock) return tierBlock
  }

  if (aiOptInRaw !== undefined && typeof aiOptInRaw !== "boolean") {
    return NextResponse.json(
      { error: "thirdPartyAiReceiptParsingEnabled must be a boolean" },
      { status: 400 },
    )
  }

  const data: {
    privacyTier?: string
    privacyTierConsentedAt?: Date
    thirdPartyAiReceiptParsingEnabled?: boolean
  } = {}
  if (hasTier) {
    data.privacyTier = body.privacyTier as string
    data.privacyTierConsentedAt = new Date()
  }
  if (hasAi) {
    data.thirdPartyAiReceiptParsingEnabled = aiOptInRaw as boolean
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data,
    select: {
      privacyTier: true,
      privacyTierConsentedAt: true,
      thirdPartyAiReceiptParsingEnabled: true,
    },
  })

  return NextResponse.json({
    privacyTier: updated.privacyTier,
    privacyTierConsentedAt: updated.privacyTierConsentedAt?.toISOString() ?? null,
    thirdPartyAiReceiptParsingEnabled: updated.thirdPartyAiReceiptParsingEnabled,
  })
}