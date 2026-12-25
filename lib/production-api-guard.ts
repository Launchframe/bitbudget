/**
 * Fail-closed guards for dev-only and E2E-only API behavior.
 * Production must not be bypassable via E2E_TEST or similar flags.
 */

export function isVercelProductionDeploy(): boolean {
  return process.env.VERCEL_ENV === "production"
}

export function isNodeProductionBuild(): boolean {
  return process.env.NODE_ENV === "production"
}

/**
 * Dev billing simulation (`/api/billing/dev-simulate-subscription`, dev checkout shortcut).
 * Enabled only in local `next dev` (NODE_ENV=development), never on production deploys.
 */
export function isBillingDevSimulateEnabled(): boolean {
  if (isVercelProductionDeploy()) return false
  if (isNodeProductionBuild()) return false
  return process.env.NODE_ENV === "development"
}