import { describe, expect, it } from "vitest"
import {
  PRIVACY_BROWSER_STORAGE,
  PRIVACY_COOKIES,
  PRIVACY_ENCRYPTED_AT_REST,
  PRIVACY_NETWORK_CALLS,
  PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  PRIVACY_POLICY_LAST_UPDATED,
  PRIVACY_THIRD_PARTY_DOMAINS,
  PRIVACY_USAGE,
} from "@/lib/privacy-policy-content"

const ALL_BLOBS = [
  ...PRIVACY_ENCRYPTED_AT_REST,
  ...PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  ...PRIVACY_BROWSER_STORAGE,
  ...PRIVACY_COOKIES,
  ...PRIVACY_NETWORK_CALLS,
  ...PRIVACY_USAGE,
].join("\n")

describe("privacy policy content", () => {
  it("uses the current last-updated date", () => {
    expect(PRIVACY_POLICY_LAST_UPDATED).toBe("December 24, 2026")
  })

  it("documents major integrations found in code", () => {
    expect(ALL_BLOBS).toMatch(/Vercel Analytics/i)
    expect(ALL_BLOBS).toMatch(/Sentry/i)
    expect(ALL_BLOBS).toMatch(/Plaid/i)
    expect(ALL_BLOBS).toMatch(/OpenAI/i)
    expect(ALL_BLOBS).toMatch(/CoinGecko/i)
    expect(ALL_BLOBS).toMatch(/mempool\.space|Esplora/i)
    expect(ALL_BLOBS).toMatch(/Nostr relay/i)
    expect(ALL_BLOBS).toMatch(/bitbudget_ref/)
    expect(ALL_BLOBS).toMatch(/privacy key/i)
  })

  it("does not claim ad-tech or selling user data", () => {
    expect(PRIVACY_NETWORK_CALLS.join(" ")).toMatch(/do not load Google Analytics/i)
    expect(PRIVACY_USAGE.join(" ")).toMatch(/do not sell/i)
    expect(PRIVACY_USAGE.join(" ")).not.toMatch(/sell your personal information/i)
  })

  it("lists audit domains for unexpected drift checks", () => {
    for (const domain of PRIVACY_THIRD_PARTY_DOMAINS) {
      expect(domain.length).toBeGreaterThan(3)
    }
    expect(PRIVACY_THIRD_PARTY_DOMAINS).toContain("cdn.plaid.com")
    expect(PRIVACY_THIRD_PARTY_DOMAINS).toContain("sentry.io")
  })
})