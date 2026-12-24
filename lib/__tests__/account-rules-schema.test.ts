import { describe, expect, it } from "vitest"
import {
  parseAccountRulePriority,
  parseRuleActions,
  parseRuleConditions,
} from "@/lib/account-rules-schema"

describe("parseRuleConditions", () => {
  it("accepts valid conditions", () => {
    const parsed = parseRuleConditions([
      { field: "payee", op: "contains", value: "TRANSFER" },
      { field: "amount", op: "gte", value: 10 },
    ])
    expect(parsed).toEqual([
      { field: "payee", op: "contains", value: "TRANSFER" },
      { field: "amount", op: "gte", value: 10 },
    ])
  })

  it("rejects unknown fields and oversize arrays", () => {
    expect(parseRuleConditions([{ field: "memo", op: "eq", value: "x" }])).toHaveProperty("error")
    expect(parseRuleConditions("not-array")).toHaveProperty("error")
    const many = Array.from({ length: 33 }, () => ({
      field: "payee" as const,
      op: "eq" as const,
      value: "a",
    }))
    expect(parseRuleConditions(many)).toHaveProperty("error")
  })
})

describe("parseRuleActions", () => {
  it("accepts valid actions with params", () => {
    expect(parseRuleActions([{ type: "exclude", params: {} }])).toEqual([
      { type: "exclude", params: {} },
    ])
  })

  it("rejects invalid action types", () => {
    expect(parseRuleActions([{ type: "hack", params: {} }])).toHaveProperty("error")
  })
})

describe("parseAccountRulePriority", () => {
  it("uses fallback when omitted", () => {
    expect(parseAccountRulePriority(undefined)).toBe(0)
  })

  it("requires a finite integer in range", () => {
    expect(parseAccountRulePriority(3)).toBe(3)
    expect(parseAccountRulePriority(1.5)).toHaveProperty("error")
    expect(parseAccountRulePriority(Number.NaN)).toHaveProperty("error")
    expect(parseAccountRulePriority(2_000_000)).toHaveProperty("error")
  })
})