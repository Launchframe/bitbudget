import { JSDOM } from "jsdom"
import { act, type ComponentProps } from "react"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { RecoveryDataExporter } from "@/components/recovery-data-exporter"
import { RECOVERY_EXPORT_CATEGORIES } from "@/lib/recovery-export-categories"

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  getPrivacyKey: vi.fn(() => null as Uint8Array | null),
  createObjectURL: vi.fn(() => "blob:fixture"),
  revokeObjectURL: vi.fn(),
}))

vi.mock("@/lib/app-context", () => ({
  useApp: () => ({ getPrivacyKey: mocks.getPrivacyKey }),
}))

vi.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({
    checked,
    onCheckedChange,
    id,
    ...props
  }: ComponentProps<"input"> & { onCheckedChange?: (v: boolean) => void }) => (
    <input
      type="checkbox"
      id={id}
      checked={!!checked}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      {...props}
    />
  ),
}))

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, ...props }: ComponentProps<"label">) => <label {...props}>{children}</label>,
}))

let dom: JSDOM

beforeAll(() => {
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" })
  vi.stubGlobal("window", dom.window)
  vi.stubGlobal("document", dom.window.document)
  vi.stubGlobal("navigator", dom.window.navigator)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("fetch", mocks.fetch)
  vi.stubGlobal("URL", dom.window.URL)
  dom.window.URL.createObjectURL = mocks.createObjectURL
  dom.window.URL.revokeObjectURL = mocks.revokeObjectURL
})
beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      formatVersion: 1,
      privacyTier: "standard",
      exportedAt: "2026-01-01T00:00:00.000Z",
      categories: ["transactions"],
      counts: { transactions: 0 },
      data: {},
      checksum: "ab".repeat(32),
    }),
  })
})
afterEach(cleanup)
afterAll(() => {
  dom.window.close()
  vi.unstubAllGlobals()
})

describe("RecoveryDataExporter", () => {
  it("renders every category checkbox and All data toggle selects all", async () => {
    const view = render(<RecoveryDataExporter />)
    for (const key of RECOVERY_EXPORT_CATEGORIES) {
      expect(view.getByTestId(`recovery-category-${key}`)).toBeInTheDocument()
    }
  const transactionsBox = view.getByTestId("recovery-category-transactions") as HTMLInputElement
    await act(async () => {
      fireEvent.click(transactionsBox)
    })
    expect(transactionsBox.checked).toBe(false)
    const allToggle = view.getByTestId("recovery-export-all-data")
    await act(async () => {
      fireEvent.click(allToggle)
    })
    for (const key of RECOVERY_EXPORT_CATEGORIES) {
      const box = view.getByTestId(`recovery-category-${key}`) as HTMLInputElement
      expect(box.checked).toBe(true)
    }
  })

  it("shows an explicit warning before decrypted portable export", async () => {
    const view = render(<RecoveryDataExporter />)
    const decryptedBtn = view.getByRole("button", { name: /decrypted portable export/i })
    await act(async () => {
      fireEvent.click(decryptedBtn)
    })
    const dialog = view.getByRole("alertdialog")
    expect(
      within(dialog).getByRole("heading", { name: /readable financial data/i }),
    ).toBeInTheDocument()
  })
})