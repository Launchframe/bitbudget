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
  CLIENT_ENCRYPTED_FIELDS,
  SERVER_ENCRYPTED_FIELDS,
} from "@/lib/privacy-schema-allowlist"
import {
  findAllowlistPolicyGaps,
  findEncryptedSplitTableViolations,
  findUnaccountedSensitiveFields,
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
  it("accounts for every sensitive String/Json column", () => {
    const schema = loadDefaultSchemaText()
    const violations = findUnaccountedSensitiveFields(schema)
    expect(violations).toEqual([])
  })

  it("Encrypted* split tables have no plaintext financial columns", () => {
    const schema = loadDefaultSchemaText()
    expect(findEncryptedSplitTableViolations(schema)).toEqual([])
  })

  it("requires allowlisted plaintext fields to appear in privacy policy copy", () => {
    const gaps = findAllowlistPolicyGaps(POLICY_BLOB)
    expect(gaps).toEqual([])
  })

  it("documents encrypted payee aliases and shortcuts", () => {
    expect(POLICY_BLOB).toMatch(/Payee name mappings/i)
    expect(POLICY_BLOB).toMatch(/transaction shortcuts/i)
  })

  it("classifies Plaid access tokens as server-encrypted, not client-encrypted", () => {
    expect(SERVER_ENCRYPTED_FIELDS.has("PlaidItem.accessToken")).toBe(true)
    expect(CLIENT_ENCRYPTED_FIELDS.has("PlaidItem.accessToken")).toBe(false)
  })
})