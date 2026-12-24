import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { parseReceiptText } from "@/lib/receipt-parser"
import { matchEnvelope } from "@/lib/envelope-matcher"
import { routeTransaction, MAX_CONFIDENCE_WITHOUT_TOKEN } from "@/lib/confidence-router"
import {
  getSendGridInboundHeaders,
  isSendGridWebhookTimestampFresh,
  parseMultipartFormFieldsWithFiles,
  verifySendGridInboundWebhook,
} from "@/lib/sendgrid-inbound-verify"
import { assertPremiumTrialInboxAllowed, requirePremiumOrTrial } from "@/lib/subscription"
import { encryptFieldForUser } from "@/lib/server-encrypt"
import { ServerEncryptionRequiredError } from "@/lib/server-encryption-required"
import { isProductionEmailDeployment } from "@/lib/email-transport"
import { tryParseStatementCsv } from "@/lib/statement-csv"

const publicKeyEnv = process.env.SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || ""
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Expected multipart/form-data" },
        { status: 400 },
      )
    }

    const rawBody = Buffer.from(await req.arrayBuffer())

    if (publicKeyEnv?.trim()) {
      const { signature, timestamp } = getSendGridInboundHeaders(req)
      if (!signature || !timestamp) {
        return NextResponse.json(
          { error: "Missing SendGrid webhook signature headers" },
          { status: 401 },
        )
      }
      if (!isSendGridWebhookTimestampFresh(timestamp)) {
        return NextResponse.json(
          { error: "Invalid or expired webhook timestamp" },
          { status: 401 },
        )
      }
      if (
        !verifySendGridInboundWebhook(
          publicKeyEnv.trim(),
          timestamp,
          rawBody,
          signature,
        )
      ) {
        return NextResponse.json(
          { error: "Invalid webhook signature" },
          { status: 401 },
        )
      }
    } else if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        {
          error:
            "Inbound email signing not configured. Set SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY and enable a SendGrid Inbound Parse security policy.",
        },
        { status: 503 },
      )
    } else {
      console.warn(
        "[inbound-email] SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY not set; signature verification skipped (development only)",
      )
    }

    let fields: Record<string, string>
    let attachmentFiles: Awaited<ReturnType<typeof parseMultipartFormFieldsWithFiles>>["files"] = []
    try {
      const parsed = await parseMultipartFormFieldsWithFiles(rawBody, contentType)
      fields = parsed.fields
      attachmentFiles = parsed.files
    } catch (e) {
      console.error("inbound-email multipart parse:", e)
      return NextResponse.json(
        { error: "Could not parse multipart body" },
        { status: 400 },
      )
    }

    const from = fields.from
    const to = fields.to ?? fields.recipient ?? ""
    const text = fields.text ?? ""
    const subject = fields.subject ?? ""

    if (!from) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const recipientMatch = extractReceiptInboxToken(to)
    const senderEmail = extractEmail(from)
    const resolvedViaInboxToken = !!recipientMatch

    if (isProductionEmailDeployment() && !resolvedViaInboxToken) {
      return NextResponse.json(
        {
          error: "Forbidden",
          message:
            "Forward receipts to your personal BitBudget inbox address (receipts+token@…) from Settings.",
        },
        { status: 403 },
      )
    }

    const user = recipientMatch
      ? await prisma.user.findUnique({
          where: { receiptInboxToken: recipientMatch },
          select: { id: true, email: true },
        })
      : await prisma.user.findFirst({
          where: { email: senderEmail },
          select: { id: true, email: true },
        })
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }
    if (!(await requirePremiumOrTrial(user.id))) {
      return NextResponse.json(
        {
          error: "Forbidden",
          message: "Receipt inbox requires premium or an active premium trial",
        },
        { status: 403 },
      )
    }

    const cap = await assertPremiumTrialInboxAllowed(user.id)
    if (!cap.ok) {
      return NextResponse.json({ error: "Forbidden", message: cap.message }, { status: 403 })
    }

    // ── Statement attachment detection ──────────────────────────────────────────
    // Look for CSV or PDF attachments that look like bank statements.
    // If found, create a PendingStatementBatch for the user to review later.
    const csvAttachments = attachmentFiles.filter((f) =>
      f.filename.toLowerCase().endsWith(".csv") ||
      f.mimeType === "text/csv" ||
      f.mimeType === "application/csv"
    )
    for (const att of csvAttachments) {
      try {
        const text = att.data.toString("utf-8")
        const result = tryParseStatementCsv(text)
        if (result && result.transactions.length > 0) {
          const keyRow = await prisma.user.findUnique({
            where: { id: user.id },
            select: { publicKey: true },
          })
          if (!keyRow?.publicKey) {
            return NextResponse.json(
              {
                error: "Encryption not configured",
                message: "Complete security setup before forwarding statement attachments.",
              },
              { status: 403 },
            )
          }
          const encryptedTransactions = result.transactions.map((t) => {
            const payee = encryptFieldForUser(t.payee, keyRow.publicKey)
            if (!payee) throw new ServerEncryptionRequiredError()
            const notes = t.notes
              ? encryptFieldForUser(t.notes, keyRow.publicKey)
              : null
            if (t.notes && !notes) throw new ServerEncryptionRequiredError()
            return { ...t, payee, notes }
          })
          const dates = encryptedTransactions.map((t) => t.date).sort()
          await prisma.pendingStatementBatch.create({
            data: {
              userId: user.id,
              source: "email_statement",
              institutionName: result.institutionName ?? null,
              format: result.format,
              transactions: encryptedTransactions as unknown as never,
              dateFrom: dates[0] ?? null,
              dateTo: dates[dates.length - 1] ?? null,
              transactionCount: result.transactions.length,
            },
          })
          return NextResponse.json({
            success: true,
            route: "pending_statement_batch",
            transactionCount: result.transactions.length,
          })
        }
      } catch {
        // attachment wasn't a statement; continue to normal receipt flow
      }
    }

    // No statement attachment found — require text body for receipt parsing
    if (!text) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    let parsed
    try {
      parsed = await parseReceiptText(text)
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : String(err)
      if (errMessage.includes("429") || errMessage.includes("rate limit")) {
        return NextResponse.json(
          { error: "Receipt parsing is temporarily rate-limited. Try again in a minute." },
          { status: 503, headers: { "Retry-After": "60" } },
        )
      }
      return NextResponse.json({ error: "Could not parse receipt." }, { status: 422 })
    }

    if (!parsed.payee && !parsed.amount) {
      return NextResponse.json({ error: "No transaction data found" }, { status: 422 })
    }

    const amount = parseFloat(parsed.amount) || 0
    if (!(amount > 0) || !parsed.payee?.trim()) {
      return NextResponse.json(
        { error: "Valid payee and positive amount required" },
        { status: 422 },
      )
    }

    const date = parsed.date ? new Date(parsed.date) : new Date()
    const envelopeMatch = parsed.payee ? await matchEnvelope(user.id, parsed.payee) : null

    const matchedConfidence = envelopeMatch?.confidence ?? 0.3
    // Legacy sender-email routing cannot trust the From header; never auto-post live.
    const confidence = resolvedViaInboxToken
      ? matchedConfidence
      : Math.min(matchedConfidence, MAX_CONFIDENCE_WITHOUT_TOKEN)
    let result
    try {
      result = await routeTransaction(user.id, {
        payee: parsed.payee || "Unknown",
        amount,
        date,
        source: "email_forward",
        suggestedEnvelopeId: envelopeMatch?.envelopeId ?? null,
        confidence,
        rawInput: `Subject: ${subject}\n\n${text.slice(0, 500)}`,
      })
    } catch (routeErr) {
      if (routeErr instanceof ServerEncryptionRequiredError) {
        return NextResponse.json(
          {
            error: "Encryption not configured",
            message: "Complete security setup before forwarding receipts.",
          },
          { status: 403 },
        )
      }
      throw routeErr
    }

    const originalSender = extractOriginalSender(text, subject) || senderEmail
    await checkAndQueueSender(originalSender, amount)

    return NextResponse.json({ success: true, route: result.route, id: result.id })
  } catch (err) {
    if (err instanceof ServerEncryptionRequiredError) {
      return NextResponse.json(
        {
          error: "Encryption not configured",
          message: "Complete security setup before forwarding receipts.",
        },
        { status: 403 },
      )
    }
    console.error("inbound email error:", err)
    return NextResponse.json({ error: "Internal error" }, { status: 500 })
  }
}

function extractEmail(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/)
  return match ? match[1] : fromHeader.trim()
}

function extractReceiptInboxToken(toHeader: string): string | null {
  const match = toHeader.match(/receipts\+([a-f0-9]{32})@parse\.bitbudget\.io/i)
  return match ? match[1].toLowerCase() : null
}

function extractOriginalSender(text: string, subject: string): string | null {
  const fromMatch = text.match(
    /(?:^|\n)From:\s*.*?([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i,
  )
  if (fromMatch) return fromMatch[1]
  if (subject?.toLowerCase().startsWith("fwd:")) return null
  return null
}

async function checkAndQueueSender(senderAddress: string, sampleAmount: number): Promise<void> {
  const domain = senderAddress.split("@")[1]
  const domainPattern = domain ? `*@${domain}` : null

  const approved = await prisma.approvedReceiptSender.findFirst({
    where: {
      OR: [
        { senderPattern: senderAddress },
        ...(domainPattern ? [{ senderPattern: domainPattern }] : []),
      ],
    },
  })
  if (approved) return

  const existing = await prisma.pendingSenderReview.findFirst({
    where: { senderAddress, status: "pending" },
  })

  if (existing) {
    await prisma.pendingSenderReview.update({
      where: { id: existing.id },
      data: {
        occurrenceCount: { increment: 1 },
        lastSeenAt: new Date(),
      },
    })
  } else {
    await prisma.pendingSenderReview.create({
      data: {
        senderAddress,
        samplePayee: null,
        sampleAmount: sampleAmount || null,
      },
    })
  }
}
