import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { premiumForbiddenResponse, requirePremiumOrTrial } from "@/lib/subscription"
import { matchEnvelope } from "@/lib/envelope-matcher"
import { parseReceiptText } from "@/lib/receipt-parser"
import {
  RECEIPT_EXTRACTION_PROMPT,
  RECEIPT_EXTRACTION_MODEL_ID,
  RECEIPT_SCAN_MAX_BYTES,
  formatModelDisplayName,
  normalizeScanExtraction,
  resolveReceiptFileKind,
} from "@/lib/receipt-scan-validate"
import { isFoldStatementText, parseFoldPdfText } from "@/lib/fold-pdf-parser"
import { isE2eTestApiEnabled } from "@/lib/e2e-api-guard"
import { extractReceiptPdfText } from "@/lib/receipt-pdf-text"
import {
  THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE,
  userAllowsThirdPartyAiReceiptParsing,
} from "@/lib/third-party-ai-policy"

/** Native canvas + pdf-parse; must not run on Edge. */
export const runtime = "nodejs"

function openAiApiKey(): string | undefined {
  return process.env.OPENAI_API_KEY?.trim() || undefined
}

function httpStatusFromError(err: unknown): number | undefined {
  if (err !== null && typeof err === "object" && "status" in err) {
    const s = (err as { status: unknown }).status
    if (typeof s === "number" && s >= 100 && s < 600) return s
  }
  return undefined
}

interface ExtractionResult {
  payee: string
  amount: string
  date: string
  extractionConfidence: number
  model: string
  processingMs: number
}

/** Caller must ensure `apiKey` is set (POST handler checks env before calling). */
async function extractFromImage(
  base64: string,
  mimeType: string,
  apiKey: string,
): Promise<ExtractionResult> {
  const start = Date.now()
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: RECEIPT_EXTRACTION_MODEL_ID,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: RECEIPT_EXTRACTION_PROMPT },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
          ],
        },
      ],
      max_tokens: 200,
      temperature: 0,
    }),
  })
  const processingMs = Date.now() - start

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || `OpenAI API error: ${res.status}`)
  }

  const data = await res.json()
  const text = data.choices?.[0]?.message?.content?.trim() ?? ""
  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error("Could not parse model response")

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonMatch[0]) as unknown
  } catch {
    throw new Error("Invalid JSON in model response")
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Unexpected model response shape")
  }
  return {
    ...normalizeScanExtraction(parsed as Record<string, unknown>),
    model: RECEIPT_EXTRACTION_MODEL_ID,
    processingMs,
  }
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // JSON / empty probes (e.g. e2e fetchJsonInPage) are not multipart uploads.
  const contentType = req.headers.get("content-type") ?? ""
  if (!contentType.includes("multipart/form-data")) {
    if (!(await requirePremiumOrTrial(session.user.id))) {
      return premiumForbiddenResponse("Receipt scanning requires premium or an active premium trial")
    }
    return NextResponse.json({ error: "No file provided" }, { status: 400 })
  }

  try {
    const formData = await req.formData()
    const file = formData.get("file") as File | null
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 })
    }
    if (file.size > RECEIPT_SCAN_MAX_BYTES) {
      return NextResponse.json(
        { error: `File too large. Maximum size is ${RECEIPT_SCAN_MAX_BYTES / (1024 * 1024)} MB.` },
        { status: 413 },
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Empty file" }, { status: 400 })
    }
    const kind = resolveReceiptFileKind(buffer)
    if (!kind) {
      return NextResponse.json(
        { error: "Unrecognized file type. Upload a PDF or image (JPEG, PNG, WebP)." },
        { status: 400 },
      )
    }

    // ── PDF: check for Fold statement first (no premium / OpenAI needed) ──
    if (kind === "application/pdf") {
      let text = ""
      try {
        text = (await extractReceiptPdfText(buffer)).trim()
      } catch (extractErr) {
        // E2E fixtures may be minimal/invalid PDFs; fall through to deterministic mock receipt.
        if (!isE2eTestApiEnabled()) {
          if (await requirePremiumOrTrial(session.user.id)) {
            if (!(await userAllowsThirdPartyAiReceiptParsing(session.user.id))) {
              return NextResponse.json(
                { error: THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE },
                { status: 403 },
              )
            }
          }
          throw extractErr
        }
      }
      if (!text && !isE2eTestApiEnabled()) {
        return NextResponse.json({ error: "Could not extract text from PDF" }, { status: 422 })
      }

      if (text && isFoldStatementText(text)) {
        const stmtResult = parseFoldPdfText(text)
        if (stmtResult.transactions.length === 0) {
          return NextResponse.json(
            { error: "No transactions found in this statement PDF." },
            { status: 422 },
          )
        }
        return NextResponse.json({
          type: "statement",
          transactions: stmtResult.transactions,
          meta: stmtResult.meta,
          format: "fold_pdf",
        })
      }

      // Not a statement — fall through to receipt processing (requires premium + OpenAI)
      if (!(await requirePremiumOrTrial(session.user.id))) {
        return premiumForbiddenResponse("Receipt scanning requires premium or an active premium trial")
      }
      if (isE2eTestApiEnabled()) {
        return e2eMockReceiptResponse(session.user.id, {
          fileSizeBytes: buffer.length,
          inputType: "pdf",
        })
      }
      if (!(await userAllowsThirdPartyAiReceiptParsing(session.user.id))) {
        return NextResponse.json(
          { error: THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE },
          { status: 403 },
        )
      }
      const apiKey = openAiApiKey()
      if (!apiKey) {
        return NextResponse.json(
          { error: "Receipt scanning is not configured. Set OPENAI_API_KEY." },
          { status: 503 },
        )
      }
      if (!text) {
        return NextResponse.json({ error: "Could not extract text from PDF" }, { status: 422 })
      }
      const result = await parseReceiptText(text)
      return NextResponse.json(
        await buildReceiptResponse(session.user.id, result, { fileSizeBytes: buffer.length, inputType: "pdf" }),
      )
    }

    // ── Image: always receipt path (premium + OpenAI) ──
    if (!(await requirePremiumOrTrial(session.user.id))) {
      return premiumForbiddenResponse("Receipt scanning requires premium or an active premium trial")
    }
    if (isE2eTestApiEnabled()) {
      return e2eMockReceiptResponse(session.user.id, {
        fileSizeBytes: buffer.length,
        inputType: "photo",
      })
    }
    if (!(await userAllowsThirdPartyAiReceiptParsing(session.user.id))) {
      return NextResponse.json(
        { error: THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE },
        { status: 403 },
      )
    }
    const imageApiKey = openAiApiKey()
    if (!imageApiKey) {
      return NextResponse.json(
        { error: "Receipt scanning is not configured. Set OPENAI_API_KEY." },
        { status: 503 },
      )
    }

    if (kind === "image/heic") {
      return NextResponse.json(
        {
          error:
            "HEIC photos are not supported for scanning. Please use Take Photo (JPEG) or export the image as JPEG/PNG.",
        },
        { status: 400 },
      )
    }
    const base64 = buffer.toString("base64")
    const result = await extractFromImage(base64, kind, imageApiKey)
    return NextResponse.json(
      await buildReceiptResponse(session.user.id, result, { fileSizeBytes: buffer.length, inputType: "photo" }),
    )
  } catch (err) {
    console.error("receipt scan error:", err)
    const errorMessage = "Failed to scan receipt. Please try another image or PDF."
    let status = httpStatusFromError(err) ?? 500
    if (status === 500 && err instanceof Error) {
      const msg = err.message.toLowerCase()
      if (msg.includes("network") || msg.includes("timeout") || msg.includes("openai") || msg.includes("fetch")) {
        status = 502
      }
    }
    return NextResponse.json({ error: errorMessage }, { status })
  }
}

async function buildReceiptResponse(
  userId: string,
  result: ExtractionResult,
  opts: { fileSizeBytes: number; inputType: "pdf" | "photo" },
) {
  let suggestedEnvelopeId: string | null = null
  let suggestedEnvelopeName: string | null = null
  let envelopeMatchConfidence = 0

  if (result.payee) {
    const match = await matchEnvelope(userId, result.payee)
    if (match) {
      suggestedEnvelopeId = match.envelopeId
      envelopeMatchConfidence = match.confidence
      const envelope = await prisma.envelope.findUnique({
        where: { id: match.envelopeId },
        select: { name: true },
      })
      suggestedEnvelopeName = envelope?.name ?? null
    }
  }

  return {
    type: "receipt" as const,
    ...result,
    suggestedEnvelopeId,
    suggestedEnvelopeName,
    confidence: envelopeMatchConfidence,
    // Stats for nerds — safe to expose (no infra/hosting details)
    model: formatModelDisplayName(result.model),
    processingMs: result.processingMs,
    inputType: opts.inputType,
    fileSizeBytes: opts.fileSizeBytes,
    envelopeMatchConfidence: suggestedEnvelopeId ? envelopeMatchConfidence : null,
  }
}

/** Deterministic receipt scan for Playwright (see e2e/receipt-scan.prefill.spec.ts). */
const E2E_MOCK_RECEIPT_EXTRACTION: ExtractionResult = {
  payee: "Receipt Scan Café ZZ99",
  amount: "42.50",
  date: "2026-04-01",
  extractionConfidence: 0.92,
  model: RECEIPT_EXTRACTION_MODEL_ID,
  processingMs: 1240,
}

async function e2eMockReceiptResponse(
  userId: string,
  opts: { fileSizeBytes: number; inputType: "pdf" | "photo" },
) {
  return NextResponse.json(await buildReceiptResponse(userId, E2E_MOCK_RECEIPT_EXTRACTION, opts))
}
