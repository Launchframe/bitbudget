import { describe, expect, it } from "vitest"
import {
  MARKETING_CTA_BUTTON_LABEL,
  MARKETING_ENCRYPTED_PAYEES_NOTES,
  MARKETING_TRUST_PARAGRAPH,
  MARKETING_VARIANT_CONFIG,
} from "@/lib/marketing-pitch-copy"

const OVERCLAIM_PATTERNS = [
  /not even we can read/i,
  /completely private/i,
  /encrypted end-to-end — only you can read it/i,
  /your financial data is encrypted before it leaves your browser/i,
]

describe("marketing pitch copy", () => {
  it("uses the same encryption card on both public pitches", () => {
    for (const variant of ["btc", "vanilla"] as const) {
      expect(MARKETING_VARIANT_CONFIG[variant].onboardingSource).toBeDefined()
    }
    expect(MARKETING_ENCRYPTED_PAYEES_NOTES.title).toBe("Encrypted payees & notes")
    expect(MARKETING_ENCRYPTED_PAYEES_NOTES.body).toContain(
      "Who you transact with is your business",
    )
    expect(MARKETING_ENCRYPTED_PAYEES_NOTES.body).toMatch(/amounts, dates, and categories stay visible/i)
  })

  it("does not claim whole-ledger secrecy or unqualified free access", () => {
    const blobs = [
      MARKETING_ENCRYPTED_PAYEES_NOTES.title,
      MARKETING_ENCRYPTED_PAYEES_NOTES.body,
      MARKETING_TRUST_PARAGRAPH,
      MARKETING_CTA_BUTTON_LABEL,
      MARKETING_VARIANT_CONFIG.btc.hero.primaryCta,
      MARKETING_VARIANT_CONFIG.vanilla.hero.primaryCta,
      ...MARKETING_VARIANT_CONFIG.btc.howItWorks.map((step) => step.description),
      ...MARKETING_VARIANT_CONFIG.vanilla.howItWorks.map((step) => step.description),
    ]
    for (const blob of blobs) {
      for (const pattern of OVERCLAIM_PATTERNS) {
        expect(blob).not.toMatch(pattern)
      }
    }
    expect(MARKETING_VARIANT_CONFIG.vanilla.hero.primaryCta).not.toMatch(/\bfree\b/i)
    expect(MARKETING_CTA_BUTTON_LABEL).toMatch(/core budgeting is free/i)
    expect(MARKETING_TRUST_PARAGRAPH).toMatch(/^Envelope budgeting and encryption are free/)
  })

  it("names Nostr on both public sign-in steps", () => {
    expect(MARKETING_VARIANT_CONFIG.btc.howItWorks[0]?.description).toMatch(/Nostr/)
    expect(MARKETING_VARIANT_CONFIG.vanilla.howItWorks[0]?.description).toMatch(/Nostr/)
  })
})
