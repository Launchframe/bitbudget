import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { isPrivacyTier } from "@/lib/privacy-tier"

export const PRIVACY_TIER_FLIP_BLOCKED_MESSAGE =
  "Privacy tier cannot be changed from Settings after you have transactions. Use the in-app migration flow when available, or contact support."

export async function privacyTierPutBlockedResponse(
  userId: string,
  requestedTier: unknown,
): Promise<NextResponse | null> {
  if (!isPrivacyTier(requestedTier)) {
    return NextResponse.json({ error: "Invalid privacyTier" }, { status: 400 })
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      privacyTier: true,
      _count: { select: { transactions: true } },
    },
  })

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (requestedTier === user.privacyTier) {
    return null
  }

  if (user._count.transactions > 0) {
    return NextResponse.json({ error: PRIVACY_TIER_FLIP_BLOCKED_MESSAGE }, { status: 409 })
  }

  return null
}