import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { clampReferralCodeInput } from "@/lib/referral-abuse"
import { validateReferralCodeRow } from "@/lib/referral"
import { refereeTrialMonthsForReferrerSubscription } from "@/lib/subscription"

export async function GET(req: NextRequest) {
  const code = clampReferralCodeInput(req.nextUrl.searchParams.get("code") ?? "")
  if (!code) {
    return NextResponse.json({ valid: false, type: null as string | null })
  }

  const v = await validateReferralCodeRow(code)
  if (!v.valid) {
    return NextResponse.json({ valid: false, type: null as string | null })
  }

  const referrer = await prisma.user.findUnique({
    where: { id: v.codeRow.ownerId },
    select: { subscriptionTier: true, opportunityCostEnabled: true },
  })
  const refereeTrialMonths = referrer
    ? refereeTrialMonthsForReferrerSubscription(referrer.subscriptionTier)
    : undefined

  return NextResponse.json({
    valid: true,
    type: v.type,
    referrerName: v.type === "user" ? v.referrerName : undefined,
    label: v.type === "offer" ? (v.codeRow.label ?? undefined) : undefined,
    refereeTrialMonths,
    /** Referees inherit this at redeem; onboarding uses it for UI and the final settings PUT. */
    referrerOpportunityCostEnabled: referrer?.opportunityCostEnabled ?? false,
  })
}
