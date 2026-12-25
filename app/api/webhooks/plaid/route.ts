import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { plaidClient } from "@/lib/plaid"
import { ingestPlaidAddedTransaction } from "@/lib/plaid-account-sync"
import { plaidAccessTokenForApi } from "@/lib/plaid-access-token"
import crypto from "crypto"
import { activateReferral } from "@/lib/referral"
import { requirePremiumOrTrialOrReferralBankLinkPending } from "@/lib/subscription"
export async function POST(req: NextRequest) {
  const rawBody = await req.text()

  const signatureHeader =
    req.headers.get("Plaid-Verification") ??
    req.headers.get("PLAID-WEBHOOK-SIGNATURE")

  const secret = process.env.PLAID_WEBHOOK_SECRET

  if (!signatureHeader || !secret) {
    return NextResponse.json(
      { error: "Invalid Plaid webhook: missing signature or secret" },
      { status: 400 },
    )
  }

  const expectedHmac = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex")

  const received = Buffer.from(signatureHeader, "utf8")
  const expected = Buffer.from(expectedHmac, "utf8")

  if (
    received.length !== expected.length ||
    !crypto.timingSafeEqual(received, expected)
  ) {
    return NextResponse.json(
      { error: "Invalid Plaid webhook signature" },
      { status: 401 },
    )
  }

  const body = JSON.parse(rawBody) as {
    webhook_type?: string
    webhook_code?: string
    item_id?: string
  }
  const { webhook_type, webhook_code, item_id } = body

  if (webhook_type !== "TRANSACTIONS") {
    return NextResponse.json({ acknowledged: true })
  }

  if (webhook_code === "SYNC_UPDATES_AVAILABLE" && item_id) {
    const plaidItem = await prisma.plaidItem.findUnique({
      where: { plaidItemId: item_id },
      include: { user: { select: { id: true } } },
    })

    if (!plaidItem) {
      return NextResponse.json({ error: "Item not found" }, { status: 404 })
    }
    if (!(await requirePremiumOrTrialOrReferralBankLinkPending(plaidItem.user.id))) {
      return NextResponse.json({
        acknowledged: true,
        skipped: "premium_required",
      })
    }

    try {
      let cursor: string | undefined =
        plaidItem.transactionsSyncCursor ?? undefined
      let processed = 0

      for (;;) {
        const syncResponse = await plaidClient.transactionsSync({
          access_token: plaidAccessTokenForApi(plaidItem.accessToken),
          cursor: cursor ?? undefined,
        })

        const { added, has_more, next_cursor } = syncResponse.data

        for (const txn of added) {
          const outcome = await ingestPlaidAddedTransaction(plaidItem.user.id, txn)
          if (outcome === "duplicate") continue
          if (outcome === "routed") processed++
        }

        cursor = next_cursor
        await prisma.plaidItem.update({
          where: { id: plaidItem.id },
          data: { transactionsSyncCursor: cursor },
        })

        if (!has_more) break
      }

      if (processed > 0) {
        await activateReferral(plaidItem.user.id)
      }

      return NextResponse.json({ processed })
    } catch (err) {
      console.error("Plaid sync error:", err)
      return NextResponse.json(
        { error: "Sync failed" },
        { status: 500 },
      )
    }
  }

  return NextResponse.json({ acknowledged: true })
}
