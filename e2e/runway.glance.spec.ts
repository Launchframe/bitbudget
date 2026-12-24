import "./load-env"
import { test, expect, type Page, type Route } from "@playwright/test"
import { E2E_PREMIUM_USER_EMAIL } from "./fixtures/app-e2e-constants"
import { signInAppUser } from "./helpers/app-session"
import { fetchJsonInPage } from "./helpers/fetch-json"
import { walletWatchStorageKey } from "../lib/wallet-watch-store"
import { RUNWAY_PLAN_DEFAULTS } from "../lib/runway-plan"

const WATCH_ADDRESS = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"

function isBtcPriceRequest(url: URL): boolean {
  return url.pathname === "/api/btc-price" || url.pathname.startsWith("/api/btc-price/")
}

async function mockMempool(page: Page, satsByAddress: Record<string, number> = {}) {
  await page.route("https://mempool.space/api/**", async (route) => {
    const url = route.request().url()
    const match = url.match(/\/address\/([^/?]+)/)
    const address = match ? decodeURIComponent(match[1]) : ""
    if (url.includes("/txs")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      })
      return
    }
    const funded = satsByAddress[address] ?? 0
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        address,
        chain_stats: {
          funded_txo_sum: funded,
          spent_txo_sum: 0,
          funded_txo_count: funded > 0 ? 1 : 0,
          spent_txo_count: 0,
        },
        mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
      }),
    })
  })
}

/** Mutable spot price for the session. Set `spot.current = null` to simulate an outage. */
async function installBtcPriceMock(page: Page, spot: { current: number | null }) {
  const handler = async (route: Route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === "POST" || url.pathname.includes("backfill")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "complete", newPrices: {}, earliestDate: null }),
      })
      return
    }
    const currentPrice = spot.current
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        currentPrice,
        prices: currentPrice != null ? { "2026-01-01": currentPrice } : {},
      }),
    })
  }
  await page.route(isBtcPriceRequest, handler)
}

async function putConfiguredPlan(
  page: Page,
  patch: Record<string, unknown> = {},
): Promise<void> {
  const body = {
    ...RUNWAY_PLAN_DEFAULTS,
    phase: "buildup",
    quitDate: "2030-01-01",
    horizonMonths: 24,
    livingBaselineOverrideUsd: 4_000,
    runwayIncomeUsd: 0,
    cashOverrideUsd: null,
    bitcoinOverrideSats: null,
    plannedLines: [],
    scenarios: [],
    envelopePriorities: {},
    ...patch,
  }
  const { status, json } = await fetchJsonInPage(page, "/api/runway/plan", {
    method: "PUT",
    body,
  })
  expect(status, JSON.stringify(json)).toBe(200)
}

async function seedWatch(page: Page, userId: string, sats: number) {
  await page.evaluate(
    ({ key, address, sats: confirmedSats }) => {
      const payload = {
        version: 1,
        watches: [
          {
            id: "e2e-watch-1",
            label: "Wallet",
            role: "wallet",
            kind: "address",
            descriptor: address,
            confirmedSats,
            updatedAt: "2026-11-19T00:00:00.000Z",
          },
        ],
      }
      window.localStorage.setItem(key, JSON.stringify(payload))
    },
    { key: walletWatchStorageKey(userId), address: WATCH_ADDRESS, sats },
  )
}

test.describe("Runway glance regressions", () => {
  // The app registers /sw.js; a service worker can answer /api/btc-price and
  // bypass page.route. Block workers so the price mock stays authoritative.
  test.use({ serviceWorkers: "block" })

  test("empty holdings, zero watch, and unpriced bitcoin copy", async ({
    page,
    baseURL,
  }) => {
    const origin = baseURL?.replace(/\/$/, "") ?? "http://127.0.0.1:3100"
    await mockMempool(page)
    const spot: { current: number | null } = { current: 95_000 }
    await installBtcPriceMock(page, spot)

    const userId = await signInAppUser(page, origin, E2E_PREMIUM_USER_EMAIL)
    await putConfiguredPlan(page)

    await page.goto(`${origin}/#/runway`)
    await expect(page.getByText("Add your numbers")).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/Under a month/i)).toHaveCount(0)

    // A watched address at 0 sats answers the bitcoin side.
    await seedWatch(page, userId, 0)
    await page.reload()
    await page.goto(`${origin}/#/runway`)
    await expect(page.getByText("Add your cash").first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText("Add your bitcoin")).toHaveCount(0)
    await expect(page.getByText("Add your numbers")).toHaveCount(0)

    // Edit-totals asks only for the open side (cash). A watch answers bitcoin.
    await page.getByRole("button", { name: "Add what you have" }).click()
    await expect(page.getByLabel("Cash total (USD)")).toBeVisible({ timeout: 10_000 })
    await expect(page.getByLabel("Bitcoin total (BTC)")).toHaveCount(0)

    // Both sides answered; a missing spot price must not say "Under a month".
    await putConfiguredPlan(page, {
      cashOverrideUsd: 500,
      bitcoinOverrideSats: 50_000_000,
    })
    spot.current = null
    await page.reload()
    await page.goto(`${origin}/#/runway`)
    await expect(page.getByText("Waiting on a bitcoin price").first()).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText(/Under a month/i)).toHaveCount(0)
  })
})
