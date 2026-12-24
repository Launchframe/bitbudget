// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/xbt-price", () => ({
  fetchXbtPriceHistory: vi.fn(),
  getCurrentXbtPrice: vi.fn(),
}))

import { auth } from "@/lib/auth"
import { fetchXbtPriceHistory, getCurrentXbtPrice } from "@/lib/xbt-price"
import { GET } from "@/app/api/xbt-price/route"

const userId = "user_xbt"

function getRequest(query = "") {
  return new NextRequest(`http://localhost/api/xbt-price${query}`)
}

describe("GET /api/xbt-price", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(getCurrentXbtPrice).mockResolvedValue(225)
    vi.mocked(fetchXbtPriceHistory).mockResolvedValue({ prices: {}, currentPrice: 225 })
  })

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const res = await GET(getRequest())
    expect(res.status).toBe(401)
  })

  it("rejects non-numeric days suffixes like 10abc", async () => {
    const res = await GET(getRequest("?days=10abc"))
    expect(res.status).toBe(400)
    expect(fetchXbtPriceHistory).not.toHaveBeenCalled()
  })

  it("rejects out-of-range days", async () => {
    const res = await GET(getRequest("?days=0"))
    expect(res.status).toBe(400)
    const res2 = await GET(getRequest("?days=500"))
    expect(res2.status).toBe(400)
  })

  it("returns history when days is valid", async () => {
    const res = await GET(getRequest("?days=30"))
    expect(res.status).toBe(200)
    expect(fetchXbtPriceHistory).toHaveBeenCalledWith(30)
  })

  it("returns 500 when history fetch throws", async () => {
    vi.mocked(fetchXbtPriceHistory).mockRejectedValue(new Error("db down"))
    const res = await GET(getRequest("?days=30"))
    expect(res.status).toBe(500)
    const json = (await res.json()) as { error: string }
    expect(json.error).toMatch(/history/i)
  })

  it("returns current price when days is omitted", async () => {
    const res = await GET(getRequest())
    expect(res.status).toBe(200)
    const json = (await res.json()) as { price: number }
    expect(json.price).toBe(225)
  })

  it("returns 500 when current price fetch throws", async () => {
    vi.mocked(getCurrentXbtPrice).mockRejectedValue(new Error("neoxa"))
    const res = await GET(getRequest())
    expect(res.status).toBe(500)
  })
})