/** Client-side Stage 2 gate (allowlist is enforced server-side on settings PUT). */
export function isFullE2eeFeatureEnabledClient(
  settingsFlag?: boolean | null,
): boolean {
  if (settingsFlag === true) return true
  if (settingsFlag === false) return false
  if (process.env.NEXT_PUBLIC_FULL_E2EE_ENABLED === "true") return true
  if (process.env.NODE_ENV !== "production") return true
  return false
}