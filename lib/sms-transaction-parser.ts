import { parseLocalTransactionText } from "@/lib/local-transaction-text-parser"

export function parseSmsTransactionBody(
  smsBody: string,
): { payee: string; amount: number; date: string } | null {
  return parseLocalTransactionText(smsBody)
}