// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  decryptPlaidAccountFields,
  decryptPlaidInstitutionTitle,
  formatPlaidAccountLabel,
  formatPlaidInstitutionTitle,
  plaidConnectSuccessMessage,
} from "@/lib/plaid-connection-labels"
import {
  deriveAsymmetricSeed,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
} from "@/lib/crypto"

beforeAll(async () => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("plaidConnectSuccessMessage", () => {
  it("uses singular copy for one account", () => {
    expect(plaidConnectSuccessMessage("Chase", 1)).toBe(
      "Your Chase account was successfully connected!",
    )
  })

  it("uses plural copy for multiple accounts", () => {
    expect(plaidConnectSuccessMessage("Chase", 2)).toBe(
      "Your Chase accounts were successfully connected!",
    )
  })

  it("falls back when institution name is empty", () => {
    expect(plaidConnectSuccessMessage("", 1)).toBe(
      "Your bank account was successfully connected!",
    )
  })
})

describe("formatPlaidAccountLabel", () => {
  it("includes mask when present", () => {
    expect(
      formatPlaidAccountLabel({
        accountName: "Checking",
        mask: "1234",
        type: "depository",
      }),
    ).toBe("Checking ••1234")
  })
})

describe("formatPlaidInstitutionTitle", () => {
  it("falls back for missing name", () => {
    expect(formatPlaidInstitutionTitle(null)).toBe("Connected bank")
  })
})

describe("decryptPlaid labels", () => {
  it("decrypts sealed institution and account labels when key is unlocked", async () => {
    const seed = await deriveAsymmetricSeed("plaid-labels", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const encInst = encryptFieldAsymmetric("Chase", publicKey)
    const encName = encryptFieldAsymmetric("Checking", publicKey)
    const encMask = encryptFieldAsymmetric("1234", publicKey)

    expect(decryptPlaidInstitutionTitle(encInst, secretKey)).toBe("Chase")
    const decrypted = decryptPlaidAccountFields(
      { accountName: encName, mask: encMask, type: "depository" },
      secretKey,
    )
    expect(formatPlaidAccountLabel(decrypted)).toBe("Checking ••1234")
  })

  it("falls back when locked or null", async () => {
    const seed = await deriveAsymmetricSeed("plaid-labels-locked", "salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const encInst = encryptFieldAsymmetric("Chase", publicKey)
    const encName = encryptFieldAsymmetric("Checking", publicKey)
    const encMask = encryptFieldAsymmetric("9999", publicKey)
    expect(decryptPlaidInstitutionTitle(encInst, null)).toBe("Connected bank")
    expect(
      formatPlaidAccountLabel(
        decryptPlaidAccountFields(
          { accountName: encName, mask: encMask, type: "depository" },
          null,
        ),
      ),
    ).toBe("Account")
  })
})
