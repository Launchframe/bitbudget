import { NextRequest, NextResponse } from "next/server"
import { cronAuthFailureResponse } from "@/lib/cron-auth"
import { requireAdmin } from "@/lib/admin"

/** Authorize via `CRON_SECRET` bearer or admin session. Returns null when allowed. */
export async function authorizeAdminOrCron(req: NextRequest): Promise<NextResponse | null> {
  if (cronAuthFailureResponse(req.headers.get("authorization")) === null) {
    return null
  }
  const { error } = await requireAdmin()
  return error
}