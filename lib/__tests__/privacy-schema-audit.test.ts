// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  PRIVACY_BROWSER_STORAGE,
  PRIVACY_COOKIES,
  PRIVACY_ENCRYPTED_AT_REST,
  PRIVACY_NETWORK_CALLS,
  PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  PRIVACY_USAGE,
} from "@/lib/privacy-policy-content"
import {
  findDisclosedFieldsWithoutPolicy,
  findSchemaClassificationGaps,
  loadDefaultSchemaText,
} from "@/lib/privacy-schema-audit"

const POLICY_BLOB = [
  ...PRIVACY_ENCRYPTED_AT_REST,
  ...PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  ...PRIVACY_BROWSER_STORAGE,
  ...PRIVACY_COOKIES,
  ...PRIVACY_NETWORK_CALLS,
  ...PRIVACY_USAGE,
].join("\n")

describe("prisma schema privacy audit", () => {
  it("classifies every String/Json column in schema.prisma", () => {
    const schema = loadDefaultSchemaText()
    expect(findSchemaClassificationGaps(schema)).toEqual([])
  })

  it("requires disclosed-plaintext fields to appear in privacy policy copy", () => {
    expect(findDisclosedFieldsWithoutPolicy(POLICY_BLOB)).toEqual([])
  })

  it("documents encrypted payee aliases and shortcuts", () => {
    expect(POLICY_BLOB).toMatch(/Payee name mappings/i)
    expect(POLICY_BLOB).toMatch(/transaction shortcuts/i)
  })

  it("documents IndexedDB transaction cache", () => {
    expect(PRIVACY_BROWSER_STORAGE.join(" ")).toMatch(/IndexedDB/i)
    expect(PRIVACY_BROWSER_STORAGE.join(" ")).toMatch(/decrypted payee/i)
  })
})