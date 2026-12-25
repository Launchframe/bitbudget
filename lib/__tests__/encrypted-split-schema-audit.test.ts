// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  findEncryptedSplitTableViolations,
  loadDefaultSchemaText,
} from "@/lib/privacy-schema-audit"

describe("Encrypted* split tables schema audit", () => {
  it("allows only ciphertext + metadata columns on EncryptedTransaction / EncryptedPendingTransaction", () => {
    const schema = loadDefaultSchemaText()
    expect(findEncryptedSplitTableViolations(schema)).toEqual([])
  })
})