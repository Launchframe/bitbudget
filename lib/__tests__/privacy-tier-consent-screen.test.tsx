import { JSDOM } from "jsdom"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { PrivacyTierConsentScreen } from "@/components/privacy-tier-consent-screen"
import { PlaidInTransitDisclosure } from "@/components/plaid-in-transit-disclosure"

describe("PrivacyTierConsentScreen", () => {
  it("renders both tier cards with plain-English trade-off disclosures", () => {
    const html = renderToStaticMarkup(
      <PrivacyTierConsentScreen
        selectedTier="standard"
        onSelectTier={() => {}}
        onSubmit={() => {}}
        submitting={false}
        fullE2eeFeatureEnabled
      />,
    )
    const document = new JSDOM(html).window.document

    expect(document.body.textContent).toMatch(/Full End-to-End Encrypted/i)
    expect(document.body.textContent).toMatch(/Maximum Privacy/i)
    expect(document.body.textContent).toMatch(/Standard Privacy/i)
    expect(document.body.textContent).toMatch(/Automated Convenience/i)

    expect(document.body.textContent).toMatch(/reports.*browser|browser.*reports/i)
    expect(document.body.textContent).toMatch(/email digest/i)
    expect(document.body.textContent).toMatch(/monthly rollovers/i)
    expect(document.body.textContent).toMatch(/recurring entries/i)

    expect(document.body.textContent).not.toMatch(/Plaid/i)
    expect(document.body.textContent).not.toMatch(/OpenAI/i)
  })

  it("hides Full E2EE when Stage 2 is disabled for this account", () => {
    const html = renderToStaticMarkup(
      <PrivacyTierConsentScreen
        selectedTier="standard"
        onSelectTier={() => {}}
        onSubmit={() => {}}
        submitting={false}
        fullE2eeFeatureEnabled={false}
      />,
    )
    const document = new JSDOM(html).window.document
    expect(document.body.textContent).toMatch(/Standard Privacy/i)
    expect(document.body.textContent).not.toMatch(/Full End-to-End Encrypted/i)
  })

  it("exposes an explicit continue control for persistence", () => {
    const onSubmit = vi.fn()
    const html = renderToStaticMarkup(
      <PrivacyTierConsentScreen
        selectedTier="full_e2ee"
        onSelectTier={() => {}}
        onSubmit={onSubmit}
        submitting={false}
        fullE2eeFeatureEnabled
      />,
    )
    const document = new JSDOM(html).window.document
    const button = document.querySelector('button[type="submit"]')
    expect(button).not.toBeNull()
    expect(button?.textContent).toMatch(/Continue|Confirm/i)
  })
})

describe("PlaidInTransitDisclosure", () => {
  it("states cleartext in-transit TLS and Full E2EE sealing behavior", () => {
    const html = renderToStaticMarkup(
      <PlaidInTransitDisclosure privacyTier="full_e2ee" variant="banner" />,
    )
    const text = new JSDOM(html).window.document.body.textContent ?? ""
    expect(text).toMatch(/Plaid/i)
    expect(text).toMatch(/cleartext/i)
    expect(text).toMatch(/TLS/i)
    expect(text).toMatch(/public key/i)
    expect(text).toMatch(/encrypted transaction tables/i)
  })
})