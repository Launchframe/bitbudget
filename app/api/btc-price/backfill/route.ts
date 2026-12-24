import { NextRequest, NextResponse } from "next/server"
import { backfillBtcPrices } from "@/lib/btc-price"
import { authorizeAdminOrCron } from "@/lib/admin-or-cron"

export async function POST(req: NextRequest) {
  const denied = await authorizeAdminOrCron(req)
  if (denied) return denied

  try {
    const result = await backfillBtcPrices()
    return NextResponse.json(result)
  } catch (err) {
    console.error("[btc-price/backfill] Error:", err)
    return NextResponse.json({ error: "Backfill chunk failed" }, { status: 502 })
  }
}
