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

  it("flags forbidden plaintext columns including DateTime date", () => {
    const injected = `
model EncryptedTransaction {
  id String @id
  userId String
  encryptedPayload String
  encryptionVersion Int
  date DateTime
  amount Decimal
  payee String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
`
    const violations = findEncryptedSplitTableViolations(injected)
    const fields = violations.map((v) => v.field).sort()
    expect(fields).toEqual(["amount", "date", "payee"])
  })
})