import { parseLocalTransactionText } from "@/lib/local-transaction-text-parser"

export interface ParsedBankAlert {
  payee: string
  amount: number
  date: string
}

export function composeBankAlertText(input: {
  text?: string | null
  title?: string | null
  body?: string | null
}): string | null {
  const direct = input.text?.trim()
  if (direct) return direct
  const title = input.title?.trim() ?? ""
  const body = input.body?.trim() ?? ""
  if (!title && !body) return null
  if (title && body) return `${title}\n${body}`
  return title || body
}

/** Local deterministic bank alert parsing (no third-party AI). */
export function parseBankAlertTextSync(alertText: string): ParsedBankAlert | null {
  return parseLocalTransactionText(alertText)
}

export async function parseBankAlertText(alertText: string): Promise<ParsedBankAlert | null> {
  return parseBankAlertTextSync(alertText)
}