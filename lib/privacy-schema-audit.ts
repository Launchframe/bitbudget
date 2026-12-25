import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  CLIENT_ENCRYPTED_FIELDS,
  EXCLUDED_FIELD_NAMES,
  PLAINTEXT_SENSITIVE_ALLOWLIST,
  SENSITIVE_FIELD_NAME_PATTERNS,
} from "@/lib/privacy-schema-allowlist"

export interface SchemaFieldRef {
  model: string
  field: string
  type: string
}

const SENSITIVE_TYPES = new Set(["String", "Json", "Decimal", "BigInt", "Int", "Float"])

/** All Prisma scalar types for ciphertext-only table audit. */
const PRISMA_SCALAR_TYPES = new Set([
  "String",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "Boolean",
  "DateTime",
  "Json",
  "Bytes",
])

/** Models that store sensitive scalars in `encryptedPayload`; legacy columns are migration-only. */
const CLIENT_PAYLOAD_MODELS = new Set(["RunwayPlan", "BtcLoan", "PendingBtcSale"])

/** Server-side AEAD at rest (not client `encryptedPayload`). */
export const SERVER_ENCRYPTED_AT_REST_FIELDS = new Set([
  "ConnectedEmailAccount.accessToken",
  "ConnectedEmailAccount.refreshToken",
])

/** Legacy columns kept for migration; new writes must not populate them. */
const DEPRECATED_NULL_ONLY_SENSITIVE_FIELDS = new Set([
  "PendingSenderReview.samplePayee",
  "PendingSenderReview.sampleAmount",
])

/** Ciphertext-only tables — must not expose plaintext financial String/Json columns. */
export const ENCRYPTED_SPLIT_TABLE_MODELS = new Set([
  "EncryptedTransaction",
  "EncryptedPendingTransaction",
])

const ENCRYPTED_SPLIT_ALLOWED_SCALAR_FIELDS = new Set([
  "id",
  "userId",
  "encryptedPayload",
  "encryptionVersion",
  "createdAt",
  "updatedAt",
])

function isLegacyPayloadShadowField(model: string, field: string): boolean {
  if (!CLIENT_PAYLOAD_MODELS.has(model)) return false
  if (field === "encryptedPayload" || field === "encryptionVersion") return false
  return isSensitiveSchemaField(field)
}

function parsePrismaModelScalarFields(
  schemaText: string,
  typeFilter: Set<string>,
): SchemaFieldRef[] {
  const fields: SchemaFieldRef[] = []
  let currentModel: string | null = null

  for (const line of schemaText.split("\n")) {
    const trimmed = line.trim()
    const modelMatch = /^model\s+(\w+)\s*\{/.exec(trimmed)
    if (modelMatch) {
      currentModel = modelMatch[1]
      continue
    }
    if (trimmed === "}" && currentModel) {
      currentModel = null
      continue
    }
    if (!currentModel || trimmed.startsWith("@@") || trimmed.startsWith("//")) continue
    if (trimmed.startsWith("///")) continue

    const fieldMatch = /^(\w+)\s+(\w+(\?)?)/.exec(trimmed)
    if (!fieldMatch) continue
    const fieldName = fieldMatch[1]
    let fieldType = fieldMatch[2]
    if (fieldType.endsWith("?")) fieldType = fieldType.slice(0, -1)
    if (!typeFilter.has(fieldType)) continue
    fields.push({ model: currentModel, field: fieldName, type: fieldType })
  }

  return fields
}

export function parsePrismaSchemaScalarFields(schemaText: string): SchemaFieldRef[] {
  return parsePrismaModelScalarFields(schemaText, PRISMA_SCALAR_TYPES)
}

export function parsePrismaSchemaFields(schemaText: string): SchemaFieldRef[] {
  return parsePrismaModelScalarFields(schemaText, SENSITIVE_TYPES)
}

export function isSensitiveSchemaField(fieldName: string): boolean {
  if (EXCLUDED_FIELD_NAMES.has(fieldName)) return false
  return SENSITIVE_FIELD_NAME_PATTERNS.some((re) => re.test(fieldName))
}

export function loadDefaultSchemaText(repoRoot = process.cwd()): string {
  return readFileSync(join(repoRoot, "prisma", "schema.prisma"), "utf8")
}

export function findEncryptedSplitTableViolations(schemaText: string): SchemaFieldRef[] {
  const violations: SchemaFieldRef[] = []
  for (const ref of parsePrismaSchemaScalarFields(schemaText)) {
    if (!ENCRYPTED_SPLIT_TABLE_MODELS.has(ref.model)) continue
    if (ENCRYPTED_SPLIT_ALLOWED_SCALAR_FIELDS.has(ref.field)) continue
    violations.push(ref)
  }
  return violations
}

export function findUnaccountedSensitiveFields(
  schemaText: string,
): SchemaFieldRef[] {
  const allowPlain = new Set(
    PLAINTEXT_SENSITIVE_ALLOWLIST.map((e) => `${e.model}.${e.field}`),
  )
  const violations: SchemaFieldRef[] = []

  for (const ref of parsePrismaSchemaFields(schemaText)) {
    if (ENCRYPTED_SPLIT_TABLE_MODELS.has(ref.model)) continue
    if (!isSensitiveSchemaField(ref.field)) continue
    if (isLegacyPayloadShadowField(ref.model, ref.field)) continue
    const key = `${ref.model}.${ref.field}`
    if (DEPRECATED_NULL_ONLY_SENSITIVE_FIELDS.has(key)) continue
    if (CLIENT_ENCRYPTED_FIELDS.has(key)) continue
    if (SERVER_ENCRYPTED_AT_REST_FIELDS.has(key)) continue
    if (allowPlain.has(key)) continue
    violations.push(ref)
  }

  return violations
}

export function findAllowlistPolicyGaps(policyBlobText: string): string[] {
  const gaps: string[] = []
  const lower = policyBlobText.toLowerCase()
  for (const entry of PLAINTEXT_SENSITIVE_ALLOWLIST) {
    if (!lower.includes(entry.policySnippet.toLowerCase())) {
      gaps.push(`${entry.model}.${entry.field} → missing policy snippet: ${entry.policySnippet}`)
    }
  }
  return gaps
}