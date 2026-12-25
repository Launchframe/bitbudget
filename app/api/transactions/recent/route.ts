import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"
import { jsonTxnRow } from "@/lib/transaction-json"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { lastVisitedAt: true, privacyTier: true },
  })

  if (!user?.lastVisitedAt) {
    return NextResponse.json([])
  }

  const fullE2ee = userUsesFullE2eeTransactions(user.privacyTier)
  const sinceField = fullE2ee ? "updatedAt" : "createdAt"

  const transactions = await prisma.transaction.findMany({
    where: {
      userId: session.user.id,
      [sinceField]: { gt: user.lastVisitedAt },
      source: { not: "manual" },
    },
    orderBy: { [sinceField]: "desc" },
    include: { fundingBatch: { select: { periodKey: true, kind: true } } },
  })

  const formatted = transactions.map((t) => jsonTxnRow(t))

  return NextResponse.json(formatted)
}

export async function POST() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  await prisma.user.update({
    where: { id: session.user.id },
    data: { lastVisitedAt: new Date() },
  })

  return NextResponse.json({ success: true })
}
