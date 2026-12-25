/**
 * Runway / loan / sale client-encrypted JSON payloads (dual-read with legacy columns).
 */

import { Prisma } from "@prisma/client"
import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  validateClientEncryptedPayload,
} from "@/lib/client-encrypted-payload"
import type {
  EnvelopePriorityMap,
  PlannedLine,
  RunwayPlanValues,
  RunwayScenario,
} from "@/lib/runway-plan"

export const RUNWAY_PLAN_PUBLIC_FIELDS = [
  "phase",
  "horizonMonths",
  "dipResponse",
  "btcSharePreference",
  "borrowStance",
  "checkupOpenedMonthKey",
] as const

export interface RunwayPlanSecretPayload {
  quitDate: string | null
  runwayIncomeUsd: number
  livingBaselineOverrideUsd: number | null
  inflationRateYear: number
  stressPercent: number
  growthRateYear: number | null
  editedCashFloorUsd: number | null
  editedBorrowCapFraction: number | null
  cashOverrideUsd: number | null
  bitcoinOverrideSats: number | null
  plannedLines: PlannedLine[]
  scenarios: RunwayScenario[]
  envelopePriorities: EnvelopePriorityMap
}

export interface BtcLoanSecretPayload {
  label: string
  principalUsd: number
  aprFraction: number
  openedOn: string
  maturityOn: string
  collateralSats: number
  lenderSellPriceUsd: number
  payoffStyle: string
  maturityBillOverrideUsd: number | null
}

export interface PendingBtcSaleSecretPayload {
  sats: number
  markPriceUsd: number
  proceedsUsd: number | null
  linkedTransactionId: string | null
}

export function runwayPlanSecretsFromValues(
  values: Omit<RunwayPlanValues, "checkupOpenedMonthKey">,
): RunwayPlanSecretPayload {
  return {
    quitDate: values.quitDate,
    runwayIncomeUsd: values.runwayIncomeUsd,
    livingBaselineOverrideUsd: values.livingBaselineOverrideUsd,
    inflationRateYear: values.inflationRateYear,
    stressPercent: values.stressPercent,
    growthRateYear: values.growthRateYear,
    editedCashFloorUsd: values.editedCashFloorUsd,
    editedBorrowCapFraction: values.editedBorrowCapFraction,
    cashOverrideUsd: values.cashOverrideUsd,
    bitcoinOverrideSats: values.bitcoinOverrideSats,
    plannedLines: values.plannedLines,
    scenarios: values.scenarios,
    envelopePriorities: values.envelopePriorities,
  }
}

export function mergeRunwayPlanRowWithSecrets(
  row: {
    phase: string
    horizonMonths: number
    dipResponse: string
    btcSharePreference: string
    borrowStance: string
    checkupOpenedMonthKey: string | null
    quitDate: string | null
    runwayIncomeUsd: Prisma.Decimal
    livingBaselineOverrideUsd: Prisma.Decimal | null
    inflationRateYear: Prisma.Decimal
    stressPercent: Prisma.Decimal
    growthRateYear: Prisma.Decimal | null
    editedCashFloorUsd: Prisma.Decimal | null
    editedBorrowCapFraction: Prisma.Decimal | null
    cashOverrideUsd: Prisma.Decimal | null
    bitcoinOverrideSats: bigint | null
    plannedLines: Prisma.JsonValue
    scenarios: Prisma.JsonValue
    envelopePriorities: Prisma.JsonValue
    encryptionVersion: number
  },
  secrets?: RunwayPlanSecretPayload | null,
) {
  const dec = (v: Prisma.Decimal | null) => (v == null ? null : Number(v))
  const s =
    secrets ??
    ({
      quitDate: row.quitDate,
      runwayIncomeUsd: Number(row.runwayIncomeUsd),
      livingBaselineOverrideUsd: dec(row.livingBaselineOverrideUsd),
      inflationRateYear: Number(row.inflationRateYear),
      stressPercent: Number(row.stressPercent),
      growthRateYear: dec(row.growthRateYear),
      editedCashFloorUsd: dec(row.editedCashFloorUsd),
      editedBorrowCapFraction: dec(row.editedBorrowCapFraction),
      cashOverrideUsd: dec(row.cashOverrideUsd),
      bitcoinOverrideSats:
        row.bitcoinOverrideSats == null ? null : Number(row.bitcoinOverrideSats),
      plannedLines: (row.plannedLines ?? []) as unknown as PlannedLine[],
      scenarios: (row.scenarios ?? []) as unknown as RunwayScenario[],
      envelopePriorities: (row.envelopePriorities ?? {}) as unknown as EnvelopePriorityMap,
    } satisfies RunwayPlanSecretPayload)

  return {
    phase: row.phase,
    horizonMonths: row.horizonMonths,
    dipResponse: row.dipResponse,
    btcSharePreference: row.btcSharePreference,
    borrowStance: row.borrowStance,
    checkupOpenedMonthKey: row.checkupOpenedMonthKey,
    ...s,
    encryptionVersion: row.encryptionVersion,
  }
}

export function parseEncryptedPutBody(raw: Record<string, unknown>): {
  encryptionVersion: number
  encryptedPayload: string | null
} {
  const v = raw.encryptionVersion
  const enc = raw.encryptedPayload
  if (v === CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
    if (!validateClientEncryptedPayload(enc)) {
      throw new Error("INVALID_ENCRYPTED_PAYLOAD")
    }
    return { encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION, encryptedPayload: enc }
  }
  return { encryptionVersion: 0, encryptedPayload: null }
}

export function zeroedBtcLoanSensitivePrisma(): Prisma.BtcLoanUpdateInput {
  return {
    label: "",
    principalUsd: new Prisma.Decimal(0),
    apr: new Prisma.Decimal(0),
    openedOn: "1970-01-01",
    maturityOn: "1970-01-01",
    collateralSats: BigInt(0),
    lenderSellPriceUsd: new Prisma.Decimal(0),
    payoffStyle: "accrued",
    maturityBillOverrideUsd: null,
  }
}

export function zeroedPendingSaleSensitivePrisma(): Prisma.PendingBtcSaleUpdateInput {
  return {
    sats: BigInt(0),
    markPriceUsd: new Prisma.Decimal(0),
    proceedsUsd: null,
    linkedTransactionId: null,
  }
}

export function zeroedPendingSaleSensitiveCreate(): Pick<
  Prisma.PendingBtcSaleUncheckedCreateInput,
  "sats" | "markPriceUsd" | "proceedsUsd" | "linkedTransactionId"
> {
  return {
    sats: BigInt(0),
    markPriceUsd: new Prisma.Decimal(0),
    proceedsUsd: null,
    linkedTransactionId: null,
  }
}

export function zeroedBtcLoanSensitiveCreate(): Pick<
  Prisma.BtcLoanUncheckedCreateInput,
  | "label"
  | "principalUsd"
  | "apr"
  | "openedOn"
  | "maturityOn"
  | "collateralSats"
  | "lenderSellPriceUsd"
  | "payoffStyle"
  | "maturityBillOverrideUsd"
> {
  return {
    label: "",
    principalUsd: new Prisma.Decimal(0),
    apr: new Prisma.Decimal(0),
    openedOn: "1970-01-01",
    maturityOn: "1970-01-01",
    collateralSats: BigInt(0),
    lenderSellPriceUsd: new Prisma.Decimal(0),
    payoffStyle: "accrued",
    maturityBillOverrideUsd: null,
  }
}

export function zeroedRunwayPlanSensitiveCreate(): Pick<
  Prisma.RunwayPlanUncheckedCreateInput,
  | "quitDate"
  | "runwayIncomeUsd"
  | "livingBaselineOverrideUsd"
  | "inflationRateYear"
  | "stressPercent"
  | "growthRateYear"
  | "editedCashFloorUsd"
  | "editedBorrowCapFraction"
  | "cashOverrideUsd"
  | "bitcoinOverrideSats"
  | "plannedLines"
  | "scenarios"
  | "envelopePriorities"
> {
  return {
    quitDate: null,
    runwayIncomeUsd: new Prisma.Decimal(0),
    livingBaselineOverrideUsd: null,
    inflationRateYear: new Prisma.Decimal(0.05),
    stressPercent: new Prisma.Decimal(0.5),
    growthRateYear: null,
    editedCashFloorUsd: null,
    editedBorrowCapFraction: null,
    cashOverrideUsd: null,
    bitcoinOverrideSats: null,
    plannedLines: [] as Prisma.InputJsonValue,
    scenarios: [] as Prisma.InputJsonValue,
    envelopePriorities: {} as Prisma.InputJsonValue,
  }
}

export function zeroedRunwayPlanSensitivePrisma(): Pick<
  Prisma.RunwayPlanUpdateInput,
  | "quitDate"
  | "runwayIncomeUsd"
  | "livingBaselineOverrideUsd"
  | "inflationRateYear"
  | "stressPercent"
  | "growthRateYear"
  | "editedCashFloorUsd"
  | "editedBorrowCapFraction"
  | "cashOverrideUsd"
  | "bitcoinOverrideSats"
  | "plannedLines"
  | "scenarios"
  | "envelopePriorities"
> {
  return {
    quitDate: null,
    runwayIncomeUsd: new Prisma.Decimal(0),
    livingBaselineOverrideUsd: null,
    inflationRateYear: new Prisma.Decimal(0.05),
    stressPercent: new Prisma.Decimal(0.5),
    growthRateYear: null,
    editedCashFloorUsd: null,
    editedBorrowCapFraction: null,
    cashOverrideUsd: null,
    bitcoinOverrideSats: null,
    plannedLines: [] as Prisma.InputJsonValue,
    scenarios: [] as Prisma.InputJsonValue,
    envelopePriorities: {} as Prisma.InputJsonValue,
  }
}