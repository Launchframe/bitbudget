import { describe, expect, it } from "vitest"
import {
  normalizeEmailForReferralIdentity,
  referralIdentityCollision,
  utcMonthWindow,
} from "@/lib/referral-abuse"

describe("referral abuse helpers", () => {
  it("normalizes Gmail aliases and dots", () => {
    expect(normalizeEmailForReferralIdentity("Alice.Smith+ref@gmail.com")).toBe("alicesmith@gmail.com")
    expect(normalizeEmailForReferralIdentity("alice.smith@gmail.com")).toBe("alicesmith@gmail.com")
    expect(normalizeEmailForReferralIdentity("alice.smith@googlemail.com")).toBe("alicesmith@gmail.com")
    expect(normalizeEmailForReferralIdentity("user@work.example")).toBe("user@work.example")
  })

  it("treats googlemail.com and gmail.com as the same identity", () => {
    expect(
      referralIdentityCollision(
        { email: "alice@gmail.com", nostrPubkey: null },
        { email: "alice@googlemail.com", nostrPubkey: null },
      ),
    ).toBe(true)
  })

  it("detects same Gmail identity across +aliases", () => {
    const hit = referralIdentityCollision(
      { email: "founder@gmail.com", nostrPubkey: null },
      { email: "founder+sybil1@gmail.com", nostrPubkey: null },
    )
    expect(hit).toBe(true)
  })

  it("detects matching nostr pubkeys", () => {
    const pk = "a".repeat(64)
    expect(
      referralIdentityCollision(
        { email: null, nostrPubkey: pk },
        { email: "other@example.com", nostrPubkey: pk },
      ),
    ).toBe(true)
  })

  it("does not flag unrelated emails", () => {
    expect(
      referralIdentityCollision(
        { email: "a@example.com", nostrPubkey: null },
        { email: "b@example.com", nostrPubkey: null },
      ),
    ).toBe(false)
  })

  it("utcMonthWindow aligns to UTC month boundaries", () => {
    const now = new Date(Date.UTC(2026, 5, 15, 12, 0, 0))
    const { start, end } = utcMonthWindow(now)
    expect(start.toISOString()).toBe("2026-06-01T00:00:00.000Z")
    expect(end.toISOString()).toBe("2026-07-01T00:00:00.000Z")
  })
})