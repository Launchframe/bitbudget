import { NextRequest, NextResponse } from "next/server"
import { parseSmsTransactionBody } from "@/lib/sms-transaction-parser"
import { verifyTwilioWebhookSignature } from "@/lib/twilio-webhook-verify"

/**
 * When SMS ingestion creates `PendingTransaction` rows with `source: "sms"`, enforce
 * `assertPremiumTrialInboxAllowed(userId)` for premium-trial users (100/mo cap with email_forward).
 * User resolution from `From` is product-specific; this route currently does not persist SMS yet.
 */
export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const params: Record<string, string> = {}
  formData.forEach((v, k) => {
    if (typeof v === "string") params[k] = v
  })

  if (process.env.NODE_ENV === "production") {
    const authToken = process.env.TWILIO_AUTH_TOKEN
    const webhookUrl = process.env.TWILIO_SMS_WEBHOOK_URL?.trim()
    const sig = req.headers.get("X-Twilio-Signature")
    if (
      !authToken ||
      !webhookUrl ||
      !verifyTwilioWebhookSignature(authToken, sig, webhookUrl, params)
    ) {
      return new NextResponse("Forbidden", { status: 403 })
    }
  }

  const body = params.Body
  const from = params.From

  if (!body || !from) {
    return new NextResponse(
      '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
      {
        headers: { "Content-Type": "text/xml" },
      },
    )
  }

  try {
    const parsed = parseSmsTransactionBody(body)
    if (!parsed) {
      return twimlResponse()
    }

    return twimlResponse()
  } catch (err) {
    console.error("SMS webhook error:", err)
    return twimlResponse()
  }
}

function twimlResponse(): NextResponse {
  return new NextResponse(
    '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
    { headers: { "Content-Type": "text/xml" } },
  )
}