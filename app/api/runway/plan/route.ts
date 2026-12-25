import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import {
  mergeRunwayPlanRowWithSecrets,
  parseEncryptedPutBody,
  zeroedRunwayPlanSensitiveCreate,
  zeroedRunwayPlanSensitivePrisma,
} from "@/lib/runway-record-crypto"
import {
  assertRunwayWriteAllowed,
  loadRunwayEncryptionUser,
} from "@/lib/runway-server-write-guard"
import {
  parseRunwayPlanBody,
  planValuesForClientWrite,
  type EnvelopePriorityMap,
  type PlannedLine,
  type RunwayPlanValues,
  type RunwayScenario,
} from "@/lib/runway-plan"

/** GET creates a row; never let a shared cache store the plan. */
export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" }

function planResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_NO_STORE })
}

/** Shape of a persisted RunwayPlan row we care about for serialization. */
type RunwayPlanRow = {
  phase: string
  quitDate: string | null
  horizonMonths: number
  runwayIncomeUsd: Prisma.Decimal
  livingBaselineOverrideUsd: Prisma.Decimal | null
  inflationRateYear: Prisma.Decimal
  stressPercent: Prisma.Decimal
  growthRateYear: Prisma.Decimal | null
  dipResponse: string
  btcSharePreference: string
  borrowStance: string
  editedCashFloorUsd: Prisma.Decimal | null
  editedBorrowCapFraction: Prisma.Decimal | null
  cashOverrideUsd: Prisma.Decimal | null
  bitcoinOverrideSats: bigint | null
  plannedLines: Prisma.JsonValue
  scenarios: Prisma.JsonValue
  envelopePriorities: Prisma.JsonValue
  checkupOpenedMonthKey: string | null
  encryptedPayload: string | null
  encryptionVersion: number
  createdAt: Date
  updatedAt: Date
}

function serializePlan(row: RunwayPlanRow) {
  const merged = mergeRunwayPlanRowWithSecrets(row)
  const base = {
    phase: merged.phase,
    horizonMonths: merged.horizonMonths,
    dipResponse: merged.dipResponse,
    btcSharePreference: merged.btcSharePreference,
    borrowStance: merged.borrowStance,
    checkupOpenedMonthKey: merged.checkupOpenedMonthKey,
    encryptionVersion: row.encryptionVersion ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
  if (row.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION && row.encryptedPayload) {
    return { ...base, encryptedPayload: row.encryptedPayload }
  }
  return {
    ...base,
    quitDate: merged.quitDate,
    runwayIncomeUsd: merged.runwayIncomeUsd,
    livingBaselineOverrideUsd: merged.livingBaselineOverrideUsd,
    inflationRateYear: merged.inflationRateYear,
    stressPercent: merged.stressPercent,
    growthRateYear: merged.growthRateYear,
    editedCashFloorUsd: merged.editedCashFloorUsd,
    editedBorrowCapFraction: merged.editedBorrowCapFraction,
    cashOverrideUsd: merged.cashOverrideUsd,
    bitcoinOverrideSats: merged.bitcoinOverrideSats,
    plannedLines: merged.plannedLines as PlannedLine[],
    scenarios: merged.scenarios as RunwayScenario[],
    envelopePriorities: merged.envelopePriorities as EnvelopePriorityMap,
  }
}

/**
 * Map validated plan values to Prisma field values (Decimal / BigInt / Json).
 * Does not include `checkupOpenedMonthKey` — that column is server-owned.
 */
function toPrismaData(values: Omit<RunwayPlanValues, "checkupOpenedMonthKey">) {
  return {
    phase: values.phase,
    quitDate: values.quitDate,
    horizonMonths: values.horizonMonths,
    runwayIncomeUsd: new Prisma.Decimal(values.runwayIncomeUsd),
    livingBaselineOverrideUsd:
      values.livingBaselineOverrideUsd == null
        ? null
        : new Prisma.Decimal(values.livingBaselineOverrideUsd),
    inflationRateYear: new Prisma.Decimal(values.inflationRateYear),
    stressPercent: new Prisma.Decimal(values.stressPercent),
    growthRateYear:
      values.growthRateYear == null
        ? null
        : new Prisma.Decimal(values.growthRateYear),
    dipResponse: values.dipResponse,
    btcSharePreference: values.btcSharePreference,
    borrowStance: values.borrowStance,
    editedCashFloorUsd:
      values.editedCashFloorUsd == null
        ? null
        : new Prisma.Decimal(values.editedCashFloorUsd),
    editedBorrowCapFraction:
      values.editedBorrowCapFraction == null
        ? null
        : new Prisma.Decimal(values.editedBorrowCapFraction),
    cashOverrideUsd:
      values.cashOverrideUsd == null
        ? null
        : new Prisma.Decimal(values.cashOverrideUsd),
    bitcoinOverrideSats:
      values.bitcoinOverrideSats == null
        ? null
        : BigInt(values.bitcoinOverrideSats),
    plannedLines: values.plannedLines as unknown as Prisma.InputJsonValue,
    scenarios: values.scenarios as unknown as Prisma.InputJsonValue,
    envelopePriorities:
      values.envelopePriorities as unknown as Prisma.InputJsonValue,
  }
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return planResponse({ error: "Unauthorized" }, 401)
  }
  const userId = session.user.id

  const existing = await prisma.runwayPlan.findUnique({ where: { userId } })
  if (existing) {
    return planResponse(serializePlan(existing))
  }

  // Create an empty plan (schema defaults) so the client always has a row.
  // Concurrent first-time GETs can both miss above and race to create; the
  // unique `userId` constraint means one wins and the other throws P2002.
  // Treat that as a success and re-fetch the row the winner created.
  try {
    const created = await prisma.runwayPlan.create({ data: { userId } })
    return planResponse(serializePlan(created))
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const row = await prisma.runwayPlan.findUnique({ where: { userId } })
      if (row) return planResponse(serializePlan(row))
    }
    throw err
  }
}

/**
 * Replaces the whole plan. Omitted fields are stored as defaults
 * (`parseRunwayPlanBody`); send the full plan on every save.
 */
export async function PUT(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return planResponse({ error: "Unauthorized" }, 401)
  }
  const userId = session.user.id

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return planResponse({ error: "Invalid JSON body" }, 400)
  }

  const bodyObj =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null
  if (!bodyObj) {
    return planResponse({ error: "Invalid JSON body" }, 400)
  }

  const encryptionUser = await loadRunwayEncryptionUser(userId)
  const writeAllowed = assertRunwayWriteAllowed(encryptionUser, bodyObj)
  if (!writeAllowed.ok) {
    return planResponse({ error: writeAllowed.error }, writeAllowed.status)
  }

  let encryptedFields: ReturnType<typeof zeroedRunwayPlanSensitivePrisma> | null = null
  let encryptedCreateFields: ReturnType<typeof zeroedRunwayPlanSensitiveCreate> | null = null
  let encryptedPayload: string | null = null
  let encryptionVersion = 0
  try {
    const enc = parseEncryptedPutBody(bodyObj)
    encryptionVersion = enc.encryptionVersion
    encryptedPayload = enc.encryptedPayload
    if (encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
      encryptedFields = zeroedRunwayPlanSensitivePrisma()
      encryptedCreateFields = zeroedRunwayPlanSensitiveCreate()
    }
  } catch {
    return planResponse(
      {
        error:
          "Encrypted plan payload is invalid. Unlock the app and save again.",
      },
      400,
    )
  }

  const parsed = parseRunwayPlanBody(raw)
  if (!parsed.ok) {
    return planResponse({ error: parsed.error }, 400)
  }

  const publicData = toPrismaData(planValuesForClientWrite(parsed.value))
  const updateData: Prisma.RunwayPlanUpdateInput = {
    ...publicData,
    ...(encryptedFields ?? {}),
    encryptedPayload,
    encryptionVersion,
  }
  const createData: Prisma.RunwayPlanUncheckedCreateInput = {
    ...publicData,
    ...(encryptedCreateFields ?? {}),
    encryptedPayload,
    encryptionVersion,
    userId,
  }

  const saved = await prisma.runwayPlan.upsert({
    where: { userId },
    create: createData,
    update: updateData,
  })

  return planResponse(serializePlan(saved))
}
