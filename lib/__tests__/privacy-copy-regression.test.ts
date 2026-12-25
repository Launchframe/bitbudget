// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  PRIVACY_ENCRYPTED_AT_REST,
  PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  PRIVACY_POLICY_INTRO,
} from "@/lib/privacy-policy-content"
import {
  isPrivacyTier,
  PRIVACY_TIER_LABELS,
  PRIVACY_TIER_FULL_E2EE,
  PRIVACY_TIER_STANDARD,
} from "@/lib/privacy-tier"

const REPO_ROOT = join(__dirname, "..", "..")

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === "__tests__") continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      collectSourceFiles(full, acc)
    } else if (/\.(tsx?|mdx)$/.test(entry)) {
      acc.push(full)
    }
  }
  return acc
}

const UI_COPY_ROOTS = [
  join(REPO_ROOT, "app"),
  join(REPO_ROOT, "components"),
  join(REPO_ROOT, "lib", "privacy-tier.ts"),
]

/** Stale or inaccurate claims that contradict client-encrypted names (standard tier). */
const FORBIDDEN_STALE_PHRASES: ReadonlyArray<RegExp> = [
  /envelope names, colors, icons, tags/i,
  /envelope names.*tags.*archive/i,
  /payees? (are|is) stored (in plaintext|unencrypted|in the clear)/i,
  /names? (are|is) stored (in plaintext|unencrypted|in the clear)/i,
  /not even we can read it(?!.*names)/i,
  /encrypted end-to-end(?!.*full)/i,
  /only you can read it\b/i,
]

const POLICY_BLOB = [
  PRIVACY_POLICY_INTRO,
  ...PRIVACY_ENCRYPTED_AT_REST,
  ...PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  PRIVACY_TIER_LABELS[PRIVACY_TIER_STANDARD].summary,
  PRIVACY_TIER_LABELS[PRIVACY_TIER_FULL_E2EE].summary,
].join("\n")

describe("privacy copy regression", () => {
  it("policy describes standard vs full_e2ee name encryption accurately", () => {
    expect(POLICY_BLOB).toMatch(/standard/i)
    expect(POLICY_BLOB).toMatch(/full.?end-to-end encryption|full_e2ee/i)
    expect(POLICY_BLOB).toMatch(/envelope names/i)
    expect(POLICY_BLOB).toMatch(/encrypted on your device/i)
    expect(POLICY_BLOB).not.toMatch(/envelope names, colors, icons, tags/)
  })

  it("privacy tiers export valid tier ids", () => {
    expect(isPrivacyTier("standard")).toBe(true)
    expect(isPrivacyTier("full_e2ee")).toBe(true)
  })

  it("UI/marketing/onboarding strings do not claim plaintext payee or envelope names", () => {
    const files: string[] = []
    for (const root of UI_COPY_ROOTS) {
      try {
        const st = statSync(root)
        if (st.isDirectory()) collectSourceFiles(root, files)
        else files.push(root)
      } catch {
        /* ignore */
      }
    }

    const violations: string[] = []
    for (const file of files) {
      const text = readFileSync(file, "utf8")
      for (const re of FORBIDDEN_STALE_PHRASES) {
        if (re.test(text)) {
          violations.push(`${file}: matched ${re}`)
        }
      }
    }
    expect(violations).toEqual([])
  })
})