import { isFoldStatementText } from "@/lib/fold-pdf-parser"

/**
 * When extracted PDF text looks like a multi-row bank statement we do not parse
 * (only Fold statement PDFs are supported server-side), return user-facing guidance.
 */
export function unsupportedStatementPdfMessage(text: string): string | null {
  if (!text.trim() || isFoldStatementText(text)) return null

  if (
    /Posting\s+Date/i.test(text) &&
    /Description/i.test(text) &&
    /(Amount|Balance)/i.test(text)
  ) {
    return (
      "This PDF looks like a Chase-style bank statement. Export a CSV from your bank " +
      "and upload it here, or use Scan Receipt for a single receipt."
    )
  }

  if (/\bCoinbase\b/i.test(text) && /\b(Deposit|Withdrawal|Send|Receive)\b/i.test(text)) {
    return (
      "This PDF looks like Coinbase account history. Download a CSV from Coinbase " +
      "and upload that file instead."
    )
  }

  const looksLikeStatement =
    text.length > 6_000 &&
    /\b(statement|account activity|transaction history)\b/i.test(text) &&
    /\b(balance|opening|closing)\b/i.test(text)

  if (looksLikeStatement) {
    return (
      "This PDF looks like a full bank statement, not a single receipt. " +
      "Export a CSV from your bank, or upload a Fold statement PDF."
    )
  }

  return null
}