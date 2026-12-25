// @vitest-environment node
import { describe, expect, it } from "vitest"
import { assertRecoveryExportContainsNoSecrets } from "@/lib/recovery-export-opsec"

describe("recovery export OPSEC scanner", () => {
  it("allows harmless user text containing nsec substring", () => {
    const payload = JSON.stringify({
      budgeting: { envelopes: [{ name: "Insecure Bank" }] },
      runway: { btcLoans: [{ label: "unsecured loan" }] },
    })
    expect(() => assertRecoveryExportContainsNoSecrets(payload)).not.toThrow()
  })

  it("rejects forbidden property keys such as accessToken", () => {
    const payload = JSON.stringify({ plaid: { accessToken: "secret-value" } })
    expect(() => assertRecoveryExportContainsNoSecrets(payload)).toThrow(/accessToken/i)
  })

  it("rejects Bech32 nsec1 private keys in string values", () => {
    const nsec = "nsec1" + "0".repeat(58)
    const payload = JSON.stringify({ note: `backup ${nsec} end` })
    expect(() => assertRecoveryExportContainsNoSecrets(payload)).toThrow(/nsec/i)
  })
})