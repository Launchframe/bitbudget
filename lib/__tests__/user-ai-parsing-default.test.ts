// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("User.aiParsingEnabled schema default", () => {
  it("defaults aiParsingEnabled to false in prisma schema", () => {
    const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8")
    expect(schema).toMatch(/aiParsingEnabled\s+Boolean\s+@default\(false\)/)
  })

  it("includes privacyTierConsentedAt on User", () => {
    const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8")
    expect(schema).toMatch(/privacyTierConsentedAt\s+DateTime\?/)
  })
})