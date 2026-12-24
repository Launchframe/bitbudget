import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { fetchXbtPriceHistory, getCurrentXbtPrice } from "@/lib/xbt-price"

/** Match BTC’s CoinGecko free-tier window; Neoxa history is shorter today. */
const MAX_HISTORY_DAYS = 365
const DAYS_PARAM = /^\d+$/

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const days = searchParams.get("days")

  if (days !== null) {
    if (!DAYS_PARAM.test(days)) {
      return NextResponse.json(
        { error: `days must be an integer from 1 to ${MAX_HISTORY_DAYS}` },
        { status: 400 },
      )
    }
    const parsed = Number(days)
    if (parsed <= 0 || parsed > MAX_HISTORY_DAYS) {
      return NextResponse.json(
        { error: `days must be an integer from 1 to ${MAX_HISTORY_DAYS}` },
        { status: 400 },
      )
    }
    try {
      const result = await fetchXbtPriceHistory(parsed)
      return NextResponse.json(result)
    } catch (err) {
      console.error("[xbt-price] GET history failed:", err)
      return NextResponse.json({ error: "Failed to fetch XBT price history" }, { status: 500 })
    }
  }

  try {
    const price = await getCurrentXbtPrice()
    return NextResponse.json({ price })
  } catch (err) {
    console.error("[xbt-price] GET current price failed:", err)
    return NextResponse.json({ error: "Failed to fetch current XBT price" }, { status: 500 })
  }
}