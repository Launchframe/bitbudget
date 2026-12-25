import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { isPrivacyTier } from "@/lib/privacy-tier"

type PrivacyPreferencesBody = {
  privacyTier?: unknown
  aiParsingEnabled?: unknown
}

export async function PATCH(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: PrivacyPreferencesBody
  try {
    body = (await req.json()) as PrivacyPreferencesBody
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const hasTier = body.privacyTier !== undefined
  const hasAi = body.aiParsingEnabled !== undefined

  if (!hasTier && !hasAi) {
    return NextResponse.json({ error: "No privacy preferences to update" }, { status: 400 })
  }

  if (hasTier && !isPrivacyTier(body.privacyTier)) {
    return NextResponse.json({ error: "Invalid privacyTier" }, { status: 400 })
  }

  if (body.aiParsingEnabled !== undefined && typeof body.aiParsingEnabled !== "boolean") {
    return NextResponse.json({ error: "aiParsingEnabled must be a boolean" }, { status: 400 })
  }

  const data: {
    privacyTier?: string
    privacyTierConsentedAt?: Date
    aiParsingEnabled?: boolean
  } = {}
  if (hasTier) {
    data.privacyTier = body.privacyTier as string
    data.privacyTierConsentedAt = new Date()
  }
  if (hasAi) {
    data.aiParsingEnabled = body.aiParsingEnabled as boolean
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data,
    select: {
      privacyTier: true,
      privacyTierConsentedAt: true,
      aiParsingEnabled: true,
    },
  })

  return NextResponse.json({
    privacyTier: updated.privacyTier,
    privacyTierConsentedAt: updated.privacyTierConsentedAt?.toISOString() ?? null,
    aiParsingEnabled: updated.aiParsingEnabled,
  })
}