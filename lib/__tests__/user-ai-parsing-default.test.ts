// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("User third-party AI receipt opt-in schema", () => {
  it("defaults thirdPartyAiReceiptParsingEnabled to false in prisma schema", () => {
    const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8")
    expect(schema).toMatch(/thirdPartyAiReceiptParsingEnabled\s+Boolean\s+@default\(false\)/)
  })

  it("includes privacyTierConsentedAt on User", () => {
    const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8")
    expect(schema).toMatch(/privacyTierConsentedAt\s+DateTime\?/)
  })
})