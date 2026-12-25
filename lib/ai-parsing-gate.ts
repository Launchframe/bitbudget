import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"

const AI_PARSING_DISABLED_MESSAGE =
  "Optional AI receipt and voice parsing is disabled. Enable it under Settings → Data → Privacy & Security."

export async function aiParsingForbiddenResponse(userId: string): Promise<NextResponse | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { aiParsingEnabled: true },
  })
  if (!user?.aiParsingEnabled) {
    return NextResponse.json({ error: AI_PARSING_DISABLED_MESSAGE }, { status: 403 })
  }
  return null
}