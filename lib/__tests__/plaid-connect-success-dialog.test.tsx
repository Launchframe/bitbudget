// @vitest-environment jsdom
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import {
  buildPlaidConnectSuccessPayload,
  looksLikeNonDisplayablePlaidSecret,
  plaidConnectSuccessHeadline,
  plaidConnectSuccessAccountLines,
} from "@/lib/plaid-connect-success-payload"
import { PlaidConnectSuccessDialog } from "@/components/plaid-connect-success-dialog"
import {
  deriveAsymmetricSeed,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
} from "@/lib/crypto"

vi.mock("@/components/success-particles", () => ({
  SuccessParticles: () => null,
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("@/components/ui/button", () => ({
  Button: (props: React.ComponentProps<"button">) => <button type="button" {...props} />,
}))

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("buildPlaidConnectSuccessPayload", () => {
  it("uses Link metadata plaintext and rejects ciphertext-shaped values", async () => {
    const seed = await deriveAsymmetricSeed("plaid-success-ui", "salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const sealedName = encryptFieldAsymmetric("Chase", publicKey)

    const fromMetadata = buildPlaidConnectSuccessPayload({
      institution: { name: "Chase" },
      accounts: [{ name: "Checking", mask: "1234", type: "depository" }],
    })
    expect(fromMetadata.institutionName).toBe("Chase")
    expect(plaidConnectSuccessAccountLines(fromMetadata)[0]).toBe("Checking ••1234")

    const fromCiphertext = buildPlaidConnectSuccessPayload({
      institution: { name: sealedName },
      accounts: [{ name: sealedName, mask: sealedName, type: "depository" }],
    })
    expect(fromCiphertext.institutionName).toBe("Connected institution")
    expect(plaidConnectSuccessAccountLines(fromCiphertext)[0]).toBe("Connected account")
    expect(looksLikeNonDisplayablePlaidSecret(sealedName)).toBe(true)
  })
})

describe("PlaidConnectSuccessDialog", () => {
  it("renders readable institution/account copy, never raw ciphertext", async () => {
    const seed = await deriveAsymmetricSeed("plaid-success-dialog", "salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const sealed = encryptFieldAsymmetric("Chase", publicKey)

    const payload = buildPlaidConnectSuccessPayload({
      institution: { name: "Chase" },
      accounts: [{ name: "Checking", mask: "5678", type: "depository" }],
    })

    render(<PlaidConnectSuccessDialog open onOpenChange={() => {}} payload={payload} />)

    expect(screen.getByText(/Your Chase account was successfully connected!/i)).toBeTruthy()
    expect(screen.getByText("Checking ••5678")).toBeTruthy()
    expect(screen.queryByText(new RegExp(sealed.slice(0, 12)))).toBeNull()

    const badPayload = buildPlaidConnectSuccessPayload({
      institution: { name: sealed },
      accounts: [{ name: sealed, mask: sealed, type: "depository" }],
    })
    expect(plaidConnectSuccessHeadline(badPayload)).toContain("Connected institution")
    expect(plaidConnectSuccessHeadline(badPayload)).not.toMatch(/egCAYKV|^[A-Za-z0-9+/]{20,}/)
  })
})