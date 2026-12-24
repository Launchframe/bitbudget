// UI glue for the Financial Runway feature (B3).
//
// Pure helpers only — no React, no Prisma, no network. They turn a persisted
// plan (as returned by GET /api/runway/plan) plus resolved holdings into the
// numbers the Runway page and dashboard card render, and build the plain-English
// summary strings. Everything here is unit-testable.

import {
  computeRunwayNeed,
  type PlannedLine,
  type RunwayNeedResult,
  type RunwayScenario,
  type ScenarioMode,
} from "@/lib/runway-need"
import {
  computeRunwayGap,
  type RunwayGapResult,
  type RunwayGapScenarioInput,
} from "@/lib/runway-gap"
import {
  recommendBorrowCapFraction,
  resolveRiskAnswers,
  type BorrowStance,
  type BtcSharePreference,
  type DipResponse,
  type RiskAnswers,
} from "@/lib/runway-risk"
import { formatUsd } from "@/lib/data"
import { formatMonthsLeft } from "@/lib/runway-expense-impact"
import { MAX_BITCOIN_OVERRIDE_SATS } from "@/lib/runway-plan"

/** Set in sessionStorage when setup finishes for the first time this visit. */
export const RUNWAY_JUST_SETUP_KEY = "bitbudget-runway-just-setup"

const SATS_PER_BTC = 1e8
const DAYS_PER_MONTH = 365.25 / 12

/** JSON shape returned by GET /api/runway/plan (Decimals already numberified). */
export interface RunwayPlanResponse {
  phase: "buildup" | "runway"
  quitDate: string | null
  horizonMonths: number
  runwayIncomeUsd: number
  livingBaselineOverrideUsd: number | null
  inflationRateYear: number
  stressPercent: number
  growthRateYear: number | null
  dipResponse: DipResponse
  btcSharePreference: BtcSharePreference
  borrowStance: BorrowStance
  editedCashFloorUsd: number | null
  editedBorrowCapFraction: number | null
  cashOverrideUsd: number | null
  bitcoinOverrideSats: number | null
  plannedLines: PlannedLine[]
  scenarios: RunwayScenario[]
  envelopePriorities: Record<string, "essential" | "flexible">
  checkupOpenedMonthKey: string | null
  createdAt: string
  updatedAt: string
}

/** Risk answers pulled off a plan. */
export function planRiskAnswers(plan: RunwayPlanResponse): RiskAnswers {
  return resolveRiskAnswers({
    dipResponse: plan.dipResponse,
    btcSharePreference: plan.btcSharePreference,
    borrowStance: plan.borrowStance,
  })
}

/**
 * Whether the user has actually set up their runway, versus landing on a fresh
 * default row the API auto-creates. Completing setup always records the phase
 * ("runway") or a quit date (earning), plus a living-cost figure, so any of
 * those diverging from defaults marks the plan configured.
 */
export function isRunwayConfigured(plan: RunwayPlanResponse | null): boolean {
  if (!plan) return false
  return (
    plan.phase === "runway" ||
    plan.quitDate != null ||
    plan.livingBaselineOverrideUsd != null ||
    plan.runwayIncomeUsd > 0 ||
    plan.plannedLines.length > 0
  )
}

/** Whole months from `todayIso` until `quitDate` (never negative). */
export function monthsUntilQuit(
  quitDate: string | null,
  todayIso: string,
): number {
  if (!quitDate) return 0
  const quit = Date.parse(`${quitDate}T00:00:00.000Z`)
  const today = Date.parse(`${todayIso}T00:00:00.000Z`)
  if (!Number.isFinite(quit) || !Number.isFinite(today)) return 0
  const days = (quit - today) / (24 * 60 * 60 * 1000)
  if (days <= 0) return 0
  return Math.round(days / DAYS_PER_MONTH)
}

/**
 * Living costs to feed the need math: an explicit override wins; otherwise fall
 * back to the recent-spend insight; otherwise 0. Negative/NaN inputs are
 * treated as unset.
 */
export function resolveLivingBaselineUsd(
  plan: RunwayPlanResponse,
  insightMonthlyUsd: number | null | undefined,
): number {
  if (plan.livingBaselineOverrideUsd != null && plan.livingBaselineOverrideUsd >= 0) {
    return plan.livingBaselineOverrideUsd
  }
  if (
    insightMonthlyUsd != null &&
    Number.isFinite(insightMonthlyUsd) &&
    insightMonthlyUsd > 0
  ) {
    return Math.round(insightMonthlyUsd * 100) / 100
  }
  return 0
}

/** Cash the user "knows" they have: the typed override replaces the computed total. */
export function knownCashUsd(
  savingsUsd: number,
  discretionaryUsd: number,
  override: number | null,
): number {
  if (override != null && override >= 0) return override
  return Math.max(0, savingsUsd) + Math.max(0, discretionaryUsd)
}

/** Spendable sats the user "knows" they have: the typed override replaces the wallet total. */
export function knownBitcoinSats(
  walletSats: number,
  override: number | null,
): number {
  if (override != null && override >= 0) return Math.round(override)
  return Math.max(0, Math.round(walletSats))
}

/** Effective borrow cap: an explicit edit wins, else the risk-derived recommendation. */
export function effectiveBorrowCapFraction(plan: RunwayPlanResponse): number {
  if (plan.editedBorrowCapFraction != null && plan.editedBorrowCapFraction >= 0) {
    return plan.editedBorrowCapFraction
  }
  return recommendBorrowCapFraction(planRiskAnswers(plan))
}

/** Whether the borrow block should appear (borrowing is allowed at all). */
export function borrowingAllowed(plan: RunwayPlanResponse): boolean {
  return effectiveBorrowCapFraction(plan) > 0
}

/** Full month name for a `YYYY-MM` key, e.g. "2026-03" → "March". */
export function checkupMonthName(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!m) return monthKey
  const month = Number(m[2])
  if (month < 1 || month > 12) return monthKey
  const d = new Date(Date.UTC(Number(m[1]), month - 1, 1))
  return d.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })
}

/**
 * A monthly checkup is "ready" to prompt when the plan is set up and the user
 * has not yet opened this calendar month's checkup.
 */
export function isCheckupReady(
  plan: RunwayPlanResponse | null,
  currentMonthKey: string,
): boolean {
  if (!isRunwayConfigured(plan)) return false
  return plan!.checkupOpenedMonthKey !== currentMonthKey
}

/** Format a 0..1 share as a whole-percent string. */
export function formatSharePct(fraction: number): string {
  if (!Number.isFinite(fraction)) return "—"
  return `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`
}

/**
 * Format the liquidation-room percent for display. Unlike `formatSharePct`, a
 * negative value is NOT clamped to 0% — the price can be *below* the lender's
 * sell price, and hiding that breach as "0%" would misrepresent a loan that is
 * already liquidatable. Caps the upside at 100% but shows negatives (breach)
 * verbatim. `null`/non-finite → "—".
 */
export function formatLiquidationRoomPct(fraction: number | null | undefined): string {
  if (fraction == null || !Number.isFinite(fraction)) return "—"
  return `${Math.round(Math.min(1, fraction) * 100)}%`
}

/** Convert integer sats to a USD value at a spot price (0 when price unknown). */
export function satsToUsd(sats: number, btcPriceUsd: number): number {
  if (!Number.isFinite(sats) || btcPriceUsd <= 0) return 0
  return (sats / SATS_PER_BTC) * btcPriceUsd
}

/**
 * One-line, plain-language gap summary for the dashboard card and page header.
 * Separates the cash shortfall from the bitcoin shortfall so a bold bitcoin
 * target never hides a short cash floor.
 */
export function gapSummaryLine(
  cashGapUsd: number,
  bitcoinGapUsd: number,
): string {
  const cashShort = Number.isFinite(cashGapUsd) && cashGapUsd > 0.5
  const btcShort = !Number.isFinite(bitcoinGapUsd) || bitcoinGapUsd > 0.5

  if (!cashShort && !btcShort) {
    return "You're on track for the runway you planned."
  }
  const parts: string[] = []
  if (cashShort) parts.push(`${formatUsd(cashGapUsd)} more in cash`)
  if (btcShort) {
    parts.push(
      Number.isFinite(bitcoinGapUsd)
        ? `${formatUsd(bitcoinGapUsd)} more in bitcoin`
        : "more bitcoin",
    )
  }
  return `Still need ${parts.join(" and ")} to reach your runway.`
}

export type RunwayPrimaryAction = "add_holdings" | "refill_cushion" | "none"

export interface RunwayHoldingsInput {
  cashUsd: number
  bitcoinSats: number
  cashOverrideUsd: number | null
  bitcoinOverrideSats: number | null
  /**
   * Watched wallets answer the bitcoin side even at 0 sats. A missing spot
   * price must not be required for that answer.
   */
  watchCount?: number
}

export interface RunwayHoldingsStatus {
  /** Nothing typed, and envelope cash is still empty. A typed zero counts. */
  cashUnset: boolean
  /** Nothing typed, no sats, and no watched wallet. A typed zero counts. */
  bitcoinUnset: boolean
  /** Both sides still unanswered. */
  holdingsEmpty: boolean
}

/**
 * Which holdings the user has actually answered.
 *
 * Bitcoin is judged in sats, not dollars. A missing spot price makes the
 * dollar value 0 (`satsToUsd`), which must not read as "you have no bitcoin."
 * A watched wallet is an answer even when it currently holds 0 sats.
 */
export function runwayHoldingsStatus(input: RunwayHoldingsInput): RunwayHoldingsStatus {
  const cashUnset = input.cashOverrideUsd == null && input.cashUsd <= 0.5
  const bitcoinUnset =
    input.bitcoinOverrideSats == null &&
    input.bitcoinSats <= 0 &&
    (input.watchCount ?? 0) <= 0
  return {
    cashUnset,
    bitcoinUnset,
    holdingsEmpty: cashUnset && bitcoinUnset,
  }
}

/**
 * One obvious next step. An unanswered cash or bitcoin side wins over a
 * refill prompt — a missing total is not a cushion to refill.
 */
export function runwayPrimaryAction(input: {
  holdingsEmpty: boolean
  underFloor: boolean
  cashUnset?: boolean
  bitcoinUnset?: boolean
  /** Sats are on hand but there is no spot price, so a refill would be guesswork. */
  bitcoinUnpriced?: boolean
}): RunwayPrimaryAction {
  if (input.holdingsEmpty || input.cashUnset || input.bitcoinUnset) return "add_holdings"
  if (input.bitcoinUnpriced) return "none"
  if (input.underFloor) return "refill_cushion"
  return "none"
}

/**
 * Both sides look unanswered: nothing typed, and the budget/wallet totals are
 * still empty. A typed zero is an answer, not a missing one.
 *
 * Bitcoin is judged in sats. A missing spot price makes the dollar value 0
 * (`satsToUsd`), which must not read as "you have no bitcoin." A watched
 * wallet counts even at 0 sats.
 */
export function holdingsLookEmpty(input: RunwayHoldingsInput): boolean {
  return runwayHoldingsStatus(input).holdingsEmpty
}

/**
 * Last setup step asks for whichever side is still unanswered. A watched
 * wallet counts (even at 0 sats); a typed zero counts. One known side does
 * not hide the other.
 */
export function shouldPromptHoldings(input: {
  envelopeCashUsd: number
  walletSats: number
  cashOverrideUsd: number | null
  bitcoinOverrideSats: number | null
  watchCount?: number
}): boolean {
  const status = runwayHoldingsStatus({
    cashUsd: input.envelopeCashUsd,
    bitcoinSats: input.walletSats,
    cashOverrideUsd: input.cashOverrideUsd,
    bitcoinOverrideSats: input.bitcoinOverrideSats,
    watchCount: input.watchCount,
  })
  return status.cashUnset || status.bitcoinUnset
}

/**
 * Edit-totals asks for a typed bitcoin amount until a wallet is on the watch
 * list. A typed override stays editable so it can be changed or cleared.
 */
export function showBitcoinTotalField(input: {
  watchCount: number
  bitcoinOverrideSats: number | null
}): boolean {
  return input.watchCount <= 0 || input.bitcoinOverrideSats != null
}

/**
 * Cash should keep coming from Savings and envelopes. A typed cash total is
 * how the budget and the runway drift apart — so edit-totals only offers a
 * cash field when envelopes are empty (need an answer) or the user already
 * typed an override they may want to change or clear.
 */
export function showCashTotalField(input: {
  envelopeCashUsd: number
  cashOverrideUsd: number | null
}): boolean {
  return input.cashOverrideUsd != null || input.envelopeCashUsd <= 0.5
}

/**
 * Map plain-language what-if directions to stored scenario signs. Monthly
 * negative frees living cost; one-time positive is money in. Amounts are
 * treated as absolute so a typed minus does not flip the chosen direction.
 */
export function scenarioSignedDeltas(input: {
  monthlyAmount: number
  monthlyFrees: boolean
  oneTimeAmount: number
  oneTimeIn: boolean
}): { monthlyDeltaUsd: number; oneTimeUsd: number } {
  const monthlyAbs = Math.abs(
    Number.isFinite(input.monthlyAmount) ? input.monthlyAmount : 0,
  )
  const oneTimeAbs = Math.abs(
    Number.isFinite(input.oneTimeAmount) ? input.oneTimeAmount : 0,
  )
  // Zero stays +0 (not -0) so list copy and equality checks stay stable.
  return {
    monthlyDeltaUsd:
      monthlyAbs === 0 ? 0 : input.monthlyFrees ? -monthlyAbs : monthlyAbs,
    oneTimeUsd: oneTimeAbs === 0 ? 0 : input.oneTimeIn ? oneTimeAbs : -oneTimeAbs,
  }
}

/**
 * Large first line. Months the money lasts, not the quit-date countdown.
 * An empty plan, or bitcoin that cannot be priced yet, must not show a
 * months figure that treats those sats as worth $0.
 */
export function runwayMonthsHeadline(
  monthsLeft: number | null,
  options?: { holdingsEmpty?: boolean; bitcoinUnpriced?: boolean },
): string {
  if (options?.holdingsEmpty) return "Add your numbers"
  if (options?.bitcoinUnpriced) return "Waiting on a bitcoin price"
  const formatted = formatMonthsLeft(monthsLeft)
  if (formatted === "—") return "Add your numbers"
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

/**
 * One supporting sentence under the months headline.
 *
 * Today's cash cushion uses refill language only. A shortfall that future
 * savings are projected to fill is "by the time you step back" — never
 * "cushion covered" while cash is short today.
 */
export function runwayHeroDetail(input: {
  holdingsEmpty: boolean
  underFloor: boolean
  shortfallUsd: number
  projectedCashGapUsd: number
  projectedBitcoinGapUsd: number
  /** Plan phase is already "living off savings" — there is no future step-back date. */
  alreadySteppedBack: boolean
  /** Cash was never entered. Do not quote a shortfall that assumes $0. */
  cashUnset?: boolean
  /** Bitcoin was never entered and no wallet is watched. */
  bitcoinUnset?: boolean
  /** Sats are known, but a missing spot price would value them at $0. */
  bitcoinUnpriced?: boolean
}): string {
  if (input.holdingsEmpty || (input.cashUnset && input.bitcoinUnset)) {
    return "Add the cash and bitcoin you have today so this number means something."
  }
  if (input.cashUnset) {
    return "Add the cash you have today so the cushion is real."
  }
  if (input.bitcoinUnset) {
    return "Add the bitcoin you have today so this number includes it."
  }
  // A missing spot price must not hide a real cash shortfall. Keep the months
  // headline on "Waiting on a bitcoin price"; put today's cash sentence here.
  // Sell / borrow / rollover stay closed (primary action) until a price exists.
  if (input.underFloor) {
    return `Your cash cushion is ${formatUsd(input.shortfallUsd)} short today.`
  }
  if (input.bitcoinUnpriced) {
    return "Waiting on a bitcoin price"
  }
  const cashShort =
    Number.isFinite(input.projectedCashGapUsd) && input.projectedCashGapUsd > 0.5
  const bitcoinShort =
    !Number.isFinite(input.projectedBitcoinGapUsd) ||
    input.projectedBitcoinGapUsd > 0.5
  if (!cashShort && !bitcoinShort) {
    return input.alreadySteppedBack
      ? "You have enough set aside for the months you planned."
      : "You're on track for the date you picked."
  }
  const parts: string[] = []
  if (cashShort) parts.push(`${formatUsd(input.projectedCashGapUsd)} more cash`)
  if (bitcoinShort) {
    parts.push(
      Number.isFinite(input.projectedBitcoinGapUsd)
        ? `${formatUsd(input.projectedBitcoinGapUsd)} more bitcoin`
        : "more bitcoin",
    )
  }
  const short = parts.join(" and ")
  return input.alreadySteppedBack
    ? `For the months you planned, you're still short ${short}.`
    : `By the time you step back, you're still short ${short}.`
}

/**
 * Build a PUT /api/runway/plan body from the current plan plus a patch. The PUT
 * replaces the whole row, so unspecified fields must be echoed back to avoid
 * resetting them to defaults. Server-managed timestamps are dropped.
 */
export function buildPlanPutBody(
  plan: RunwayPlanResponse,
  patch: Partial<RunwayPlanResponse>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...plan, ...patch }
  delete merged.createdAt
  delete merged.updatedAt
  // Checkup month is written only by POST /api/runway/checkup/opened.
  delete merged.checkupOpenedMonthKey
  return merged
}

/**
 * Undo a patch when the matching save failed, but only for fields that still
 * hold the value we wrote. A newer edit that replaced one of those fields is
 * left alone.
 */
function writePlanField<K extends keyof RunwayPlanResponse>(
  target: RunwayPlanResponse,
  key: K,
  value: RunwayPlanResponse[K],
): void {
  target[key] = value
}

export function rollbackPlanPatch(
  latest: RunwayPlanResponse,
  baseline: RunwayPlanResponse,
  patch: Partial<RunwayPlanResponse>,
): RunwayPlanResponse {
  const applied = { ...baseline, ...patch }
  const next: RunwayPlanResponse = { ...latest }
  for (const key of Object.keys(patch) as (keyof RunwayPlanResponse)[]) {
    if (Object.is(latest[key], applied[key])) {
      writePlanField(next, key, baseline[key])
    }
  }
  return next
}

/**
 * Apply a successful PUT without clobbering a newer edit. When `latest` is
 * still the optimistic object, the server row wins. Otherwise only patched
 * fields that nobody else has replaced are taken from the server, and the
 * checkup month always follows the server (this PUT does not write it).
 */
export function mergeSavedPlan(
  latest: RunwayPlanResponse,
  optimistic: RunwayPlanResponse,
  saved: RunwayPlanResponse,
  patch: Partial<RunwayPlanResponse>,
): RunwayPlanResponse {
  if (latest === optimistic) return saved
  const next: RunwayPlanResponse = { ...latest }
  for (const key of Object.keys(patch) as (keyof RunwayPlanResponse)[]) {
    if (Object.is(latest[key], optimistic[key])) {
      writePlanField(next, key, saved[key])
    }
  }
  next.checkupOpenedMonthKey = saved.checkupOpenedMonthKey
  return next
}

/**
 * Totals to store when a pending sale is linked. A typed bitcoin total loses
 * the sold sats. Proceeds are added to the typed cash total, or to today's
 * envelope cash when the user was still following the budget — otherwise the
 * deposit drops out of the stack the moment "on the way" clears.
 */
export function holdingsAfterSaleLinked(
  plan: Pick<RunwayPlanResponse, "bitcoinOverrideSats" | "cashOverrideUsd">,
  sale: { sats: number; proceedsUsd: number | null },
  envelopeCashUsd: number,
): { bitcoinOverrideSats: number | null; cashOverrideUsd: number | null } {
  const nextBtc =
    plan.bitcoinOverrideSats != null
      ? Math.max(0, plan.bitcoinOverrideSats - Math.max(0, sale.sats))
      : plan.bitcoinOverrideSats
  const proceeds = sale.proceedsUsd ?? 0
  const nextCash =
    proceeds > 0
      ? (plan.cashOverrideUsd ?? Math.max(0, envelopeCashUsd)) + proceeds
      : plan.cashOverrideUsd
  return { bitcoinOverrideSats: nextBtc, cashOverrideUsd: nextCash }
}

/** Parse the "what you have today" editor. Blank means "follow the budget / no typed bitcoin". */
export function parseHoldingsOverrides(
  cashText: string,
  btcText: string,
):
  | { ok: true; cashOverrideUsd: number | null; bitcoinOverrideSats: number | null }
  | { ok: false; error: string } {
  const cash = cashText.trim()
  const btc = btcText.trim()
  let cashOverrideUsd: number | null = null
  if (cash !== "") {
    const n = Number(cash)
    if (!Number.isFinite(n) || n < 0) {
      return {
        ok: false,
        error: "Cash total can't be negative. Leave it blank to use your budget.",
      }
    }
    cashOverrideUsd = n
  }
  let bitcoinOverrideSats: number | null = null
  if (btc !== "") {
    const n = Number(btc)
    if (!Number.isFinite(n) || n < 0) {
      return {
        ok: false,
        error: "Bitcoin total can't be negative. Leave it blank if you don't want to type one.",
      }
    }
    const sats = Math.round(n * SATS_PER_BTC)
    if (sats > MAX_BITCOIN_OVERRIDE_SATS) {
      return {
        ok: false,
        error: "That bitcoin total is larger than all the bitcoin that exists.",
      }
    }
    bitcoinOverrideSats = sats
  }
  return { ok: true, cashOverrideUsd, bitcoinOverrideSats }
}

export interface RunwayComputationInput {
  plan: RunwayPlanResponse
  /** Resolved monthly living costs (see resolveLivingBaselineUsd). */
  livingBaselineUsd: number
  /** Envelope cash known today (savings + discretionary remaining). */
  envelopeCashUsd: number
  /** Spendable bitcoin known today, in integer sats. */
  walletSats: number
  /** Sats a lender holds across open loans (collateral). */
  lenderHeldSats: number
  /** Total amount due today across open loans, in USD. */
  amountDueUsd: number
  /** Spot bitcoin price in USD. */
  btcPriceUsd: number
  /** Today's calendar day, `YYYY-MM-DD`. */
  todayIso: string
  /** Which scenarios to apply to the headline need: "none" | "enabled" | ids. */
  scenarioMode: ScenarioMode
  /** Flat monthly net savings into the stack during buildup. */
  monthlySavingsUsd: number
  /** Extra dollars/month if flexible envelopes return to usual spending. */
  flexibleCutMonthlyUsd: number
  /** Sats in transit from open bitcoin sales (placeholder so value doesn't vanish). */
  bitcoinOnTheWaySats?: number
  /** Cash in transit from open bitcoin sales (proceeds known, not yet linked). */
  cashOnTheWayUsd?: number
  /** Sats reserved by open sales (`sent` + `cash_on_the_way`); see RunwayHoldingsInput. */
  reservedForSaleSats?: number
}

export interface RunwayComputation {
  need: RunwayNeedResult
  gap: RunwayGapResult
  monthsUntilQuit: number
}

/** Compose the need + gap math for the Runway page and card from one input. */
export function buildRunwayComputation(
  input: RunwayComputationInput,
): RunwayComputation {
  const { plan } = input
  const riskAnswers = planRiskAnswers(plan)

  const need = computeRunwayNeed({
    livingBaselineUsd: input.livingBaselineUsd,
    plannedLines: plan.plannedLines,
    scenarios: plan.scenarios,
    runwayIncomeUsd: plan.runwayIncomeUsd,
    horizonMonths: plan.horizonMonths,
    inflationRateYear: plan.inflationRateYear,
    stressPercent: plan.stressPercent,
    growthRateYear: plan.growthRateYear,
    riskAnswers,
    editedCashFloorUsd: plan.editedCashFloorUsd,
    editedBorrowCapFraction: plan.editedBorrowCapFraction,
    holdings: {
      envelopeCashUsd: input.envelopeCashUsd,
      walletSats: input.walletSats,
      cashOverrideUsd: plan.cashOverrideUsd,
      bitcoinOverrideSats: plan.bitcoinOverrideSats,
      lenderHeldSats: input.lenderHeldSats,
      amountDueUsd: input.amountDueUsd,
      bitcoinOnTheWaySats: input.bitcoinOnTheWaySats,
      cashOnTheWayUsd: input.cashOnTheWayUsd,
      reservedForSaleSats: input.reservedForSaleSats,
    },
    btcPriceUsd: input.btcPriceUsd,
    scenarioMode: input.scenarioMode,
  })

  const gapScenarios: RunwayGapScenarioInput[] = plan.scenarios.map((s) => ({
    id: s.id,
    label: s.label,
    monthlyDeltaUsd: s.monthlyDeltaUsd,
    oneTimeUsd: s.oneTimeUsd,
  }))

  const gap = computeRunwayGap({
    monthsUntilQuit: monthsUntilQuit(plan.quitDate, input.todayIso),
    monthlySavingsUsd: input.monthlySavingsUsd,
    flexibleCutMonthlyUsd: input.flexibleCutMonthlyUsd,
    btcPriceUsd: input.btcPriceUsd,
    cashUsd: need.cashUsd,
    spendableSats: need.spendableSats,
    cashRequiredUsd: need.cashFloorUsedUsd,
    requiredBitcoinSats: need.requiredBitcoinSatsSpot,
    scenarios: gapScenarios,
  })

  return { need, gap, monthsUntilQuit: gap.monthsUntilQuit }
}

/**
 * Dollar label for Runway. A non-finite bill (bad loan date or broken price)
 * is a dash, so the page never shows "$NaN".
 */
export function runwayMoneyLabel(amount: number | null | undefined): string {
  return typeof amount === "number" && Number.isFinite(amount) ? formatUsd(amount) : "—"
}
