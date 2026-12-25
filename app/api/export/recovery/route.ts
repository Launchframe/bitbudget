import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { normalizeRecoveryExportCategories } from "@/lib/recovery-export-categories"
import { buildRecoveryBundleForUser } from "@/lib/recovery-export-server"

export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed =
    body && typeof body === "object"
      ? normalizeRecoveryExportCategories(body as { categories?: unknown; all?: unknown })
      : { error: "Invalid request body" }

  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  try {
    const bundle = await buildRecoveryBundleForUser({
      userId: session.user.id,
      categories: parsed,
    })
    return NextResponse.json(bundle, {
      headers: { "Cache-Control": "private, no-store" },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Export failed"
    if (message === "User not found") {
      return NextResponse.json({ error: message }, { status: 404 })
    }
    if (message.startsWith("Recovery export would leak")) {
      return NextResponse.json(
        { error: "Export blocked for security" },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      )
    }
    return NextResponse.json(
      { error: "Export failed" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    )
  }
}