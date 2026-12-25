import { prisma } from "@/lib/db"

/** User opt-in for sending receipt images/text to a third-party AI provider (off by default). */
export async function userAllowsThirdPartyAiReceiptParsing(userId: string): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { thirdPartyAiReceiptParsingEnabled: true },
  })
  return row?.thirdPartyAiReceiptParsingEnabled === true
}

export const THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE =
  "Third-party AI receipt parsing is disabled. Enable it in Settings → Integrations if you want BitBudget to send receipt images or text to OpenAI for extraction."