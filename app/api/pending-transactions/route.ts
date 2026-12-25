import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"
import { jsonEncryptedPendingRow } from "@/lib/transaction-json"
import { listEncryptedPendingForUser } from "@/lib/transaction-tier-router"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })

  if (userUsesFullE2eeTransactions(user?.privacyTier)) {
    const pending = await listEncryptedPendingForUser(session.user.id)
    return NextResponse.json(pending.map(jsonEncryptedPendingRow))
  }

  const pending = await prisma.pendingTransaction.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
  })

  const formatted = pending.map((p) => ({
    id: p.id,
    source: p.source,
    payee: p.payee,
    amount: p.amount,
    date: p.date.toISOString().split("T")[0],
    notes: p.notes ?? null,
    suggestedEnvelopeId: p.suggestedEnvelopeId ?? null,
    confidence: p.confidence,
    rawInput: p.rawInput ?? null,
    tags: p.tags ?? null,
    createdAt: p.createdAt.toISOString(),
  }))

  return NextResponse.json(formatted)
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const id = searchParams.get("id")

  if (!id) {
    return NextResponse.json({ error: "ID required" }, { status: 400 })
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { privacyTier: true },
  })

  if (userUsesFullE2eeTransactions(user?.privacyTier)) {
    const pending = await prisma.encryptedPendingTransaction.findFirst({
      where: { id, userId: session.user.id },
    })
    if (!pending) {
      return NextResponse.json({ error: "Pending transaction not found" }, { status: 404 })
    }
    await prisma.encryptedPendingTransaction.delete({ where: { id } })
    return NextResponse.json({ success: true })
  }

  const pending = await prisma.pendingTransaction.findFirst({
    where: { id, userId: session.user.id },
  })

  if (!pending) {
    return NextResponse.json({ error: "Pending transaction not found" }, { status: 404 })
  }

  await prisma.pendingTransaction.delete({ where: { id } })
  return NextResponse.json({ success: true })
}