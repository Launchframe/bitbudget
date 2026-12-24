import { z } from "zod"

const MAX_CONDITIONS = 32
const MAX_ACTIONS = 16
const MAX_FIELD_STRING = 512
const MAX_ACTION_PARAMS_BYTES = 8_192
const MIN_PRIORITY = -1_000_000
const MAX_PRIORITY = 1_000_000

const ruleConditionField = z.enum(["payee", "amount", "type", "source"])
const ruleConditionOp = z.enum(["eq", "contains", "starts_with", "regex", "gte", "lte"])

const conditionValueSchema = z.union([z.string().max(MAX_FIELD_STRING), z.number().finite()])

export const ruleConditionSchema = z.object({
  field: ruleConditionField,
  op: ruleConditionOp,
  value: conditionValueSchema,
})

const ruleActionType = z.enum([
  "exclude",
  "set_envelope",
  "add_tag",
  "rename_payee",
  "round_up_savings",
  "immediate_surplus_sweep",
  "savings_floor",
  "auto_confirm_recurring",
  "route_as_income",
  "redact_payee",
  "send_summary_email",
])

function paramsSizeOk(params: Record<string, unknown>): boolean {
  try {
    return JSON.stringify(params).length <= MAX_ACTION_PARAMS_BYTES
  } catch {
    return false
  }
}

export const ruleActionSchema = z.object({
  type: ruleActionType,
  params: z
    .record(z.string(), z.unknown())
    .refine(paramsSizeOk, { message: "action params too large" }),
})

export const ruleConditionsSchema = z
  .array(ruleConditionSchema)
  .max(MAX_CONDITIONS, { message: `conditions max ${MAX_CONDITIONS} items` })

export const ruleActionsSchema = z
  .array(ruleActionSchema)
  .max(MAX_ACTIONS, { message: `actions max ${MAX_ACTIONS} items` })

export const accountRulePrioritySchema = z
  .number()
  .int({ message: "priority must be an integer" })
  .finite()
  .min(MIN_PRIORITY)
  .max(MAX_PRIORITY)

export type ParsedRuleConditions = z.infer<typeof ruleConditionsSchema>
export type ParsedRuleActions = z.infer<typeof ruleActionsSchema>

export function parseRuleConditions(raw: unknown): ParsedRuleConditions | { error: string } {
  const result = ruleConditionsSchema.safeParse(raw)
  if (result.success) return result.data
  return { error: formatZodIssue(result.error) }
}

export function parseRuleActions(raw: unknown): ParsedRuleActions | { error: string } {
  const result = ruleActionsSchema.safeParse(raw)
  if (result.success) return result.data
  return { error: formatZodIssue(result.error) }
}

export function parseAccountRulePriority(
  raw: unknown,
  fallback = 0,
): number | { error: string } {
  if (raw === undefined || raw === null) return fallback
  const result = accountRulePrioritySchema.safeParse(raw)
  if (result.success) return result.data
  return { error: formatZodIssue(result.error) }
}

function formatZodIssue(err: z.ZodError): string {
  const first = err.issues[0]
  if (!first) return "Invalid rule payload"
  const path = first.path.length > 0 ? `${first.path.join(".")}: ` : ""
  return `${path}${first.message}`
}