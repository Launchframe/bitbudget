import { NextResponse } from "next/server"
import {
  assertFullE2eeTierAllowedForUser,
  FullE2eeFeatureDisabledError,
} from "@/lib/full-e2ee-feature"
import { isPrivacyTier } from "@/lib/privacy-tier"
import {
  assertPrivacyTierChangeAllowed,
  PrivacyTierMigrationRequiredError,
} from "@/lib/privacy-tier-change"

/** Returns a 4xx response when `requestedTier` must not be applied, or null when allowed. */
export async function privacyTierUpdateBlockedResponse(
  userId: string,
  email: string | null | undefined,
  currentTier: string | null | undefined,
  requestedTier: unknown,
): Promise<NextResponse | null> {
  if (requestedTier === undefined) return null
  if (!isPrivacyTier(requestedTier)) {
    return NextResponse.json({ error: "Invalid privacyTier" }, { status: 400 })
  }

  try {
    assertFullE2eeTierAllowedForUser(email, requestedTier)
    await assertPrivacyTierChangeAllowed(userId, currentTier, requestedTier)
    return null
  } catch (e) {
    if (e instanceof PrivacyTierMigrationRequiredError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 409 })
    }
    if (e instanceof FullE2eeFeatureDisabledError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 403 })
    }
    throw e
  }
}