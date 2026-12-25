// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TransactionSuccessView } from "@/components/transaction-success-view"

vi.mock("@/components/success-particles", () => ({
  SuccessParticles: () => null,
}))

vi.mock("@/components/transaction-success-hero", () => ({
  TransactionSuccessHero: () => <div data-testid="hero" />,
}))

afterEach(() => {
  cleanup()
})

describe("TransactionSuccessView", () => {
  it("shows shortcut save warning on the success screen", () => {
    render(
      <TransactionSuccessView
        message="Saved!"
        payee="Coffee Shop"
        amount={4.5}
        opportunityCostEnabled={false}
        shortcutSaveMessage="Unlock your data to save this shortcut."
        onDone={() => {}}
      />,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "Unlock your data to save this shortcut.",
    )
  })

  it("omits shortcut warning when there is no message", () => {
    render(
      <TransactionSuccessView
        message="Saved!"
        payee="Coffee Shop"
        amount={4.5}
        opportunityCostEnabled={false}
        onDone={() => {}}
      />,
    )

    expect(screen.queryByRole("status")).toBeNull()
  })
})