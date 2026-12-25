import { describe, expect, it } from "vitest"
import { parseVoiceTranscriptLocal } from "@/lib/voice-transcript-parser"

describe("parseVoiceTranscriptLocal", () => {
  const envelopes = [{ id: "env_grocery", name: "Groceries" }]

  it("extracts payee, amount, and relative date without third parties", () => {
    const parsed = parseVoiceTranscriptLocal(
      "Coffee at Corner Cafe for $5 today",
      { clientToday: "2026-08-01", envelopes },
    )
    expect(parsed.amount).toBe(5)
    expect(parsed.payee.toLowerCase()).toContain("corner cafe")
    expect(parsed.date).toBe("2026-08-01")
  })

  it("matches envelope names locally", () => {
    const parsed = parseVoiceTranscriptLocal("Walmart 32.10 groceries", {
      clientToday: "2026-08-01",
      envelopes,
    })
    expect(parsed.envelopeId).toBe("env_grocery")
    expect(parsed.envelopeName).toBe("Groceries")
  })
})