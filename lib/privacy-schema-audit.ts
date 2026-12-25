import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  DISCLOSED_FIELD_POLICY_SNIPPETS,
  SCHEMA_FIELD_CLASSIFICATION,
  type SchemaFieldKind,
} from "@/lib/privacy-schema-classification"

export interface SchemaFieldRef {
  model: string
  field: string
  type: string
}

const CLASSIFIED_TYPES = new Set(["String", "Json"])

export function parsePrismaSchemaFields(schemaText: string): SchemaFieldRef[] {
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
    if (!CLASSIFIED_TYPES.has(fieldType)) continue
    fields.push({ model: currentModel, field: fieldName, type: fieldType })
  }

  return fields
}

export function loadDefaultSchemaText(repoRoot = process.cwd()): string {
  return readFileSync(join(repoRoot, "prisma", "schema.prisma"), "utf8")
}

export interface SchemaClassificationGap {
  key: string
  reason: string
}

export function findSchemaClassificationGaps(schemaText: string): SchemaClassificationGap[] {
  const parsed = parsePrismaSchemaFields(schemaText)
  const parsedKeys = new Set(parsed.map((p) => `${p.model}.${p.field}`))
  const classifiedKeys = new Set(Object.keys(SCHEMA_FIELD_CLASSIFICATION))
  const gaps: SchemaClassificationGap[] = []

  for (const key of parsedKeys) {
    if (!classifiedKeys.has(key)) {
      gaps.push({ key, reason: "missing classification entry" })
    }
  }
  for (const key of classifiedKeys) {
    if (!parsedKeys.has(key)) {
      gaps.push({ key, reason: "stale classification entry (field removed from schema)" })
    }
  }

  return gaps
}

export function findDisclosedFieldsWithoutPolicy(policyBlobText: string): string[] {
  const lower = policyBlobText.toLowerCase()
  const missing: string[] = []
  for (const [key, kind] of Object.entries(SCHEMA_FIELD_CLASSIFICATION)) {
    if (kind !== "disclosed-plaintext") continue
    const snippet = DISCLOSED_FIELD_POLICY_SNIPPETS[key]
    if (!snippet) {
      missing.push(`${key} → missing DISCLOSED_FIELD_POLICY_SNIPPETS entry`)
      continue
    }
    if (!lower.includes(snippet.toLowerCase())) {
      missing.push(`${key} → policy missing snippet: ${snippet}`)
    }
  }
  return missing
}

export function classifySchemaField(model: string, field: string): SchemaFieldKind | undefined {
  return SCHEMA_FIELD_CLASSIFICATION[`${model}.${field}`]
}