/** Map receipt-scan route errors to HTTP status (avoid generic 500 for user-recoverable cases). */
export function receiptScanHttpStatus(err: unknown): number {
  if (!(err instanceof Error)) return 500
  const msg = err.message.toLowerCase()

  if (
    msg.includes("could not parse") ||
    msg.includes("invalid pdf") ||
    msg.includes("could not read this receipt") ||
    msg.includes("could not extract text")
  ) {
    return 422
  }

  if (
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("openai") ||
    msg.includes("fetch") ||
    msg.includes("rate limit")
  ) {
    return 502
  }

  return 500
}

export function pdfExtractionErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : ""
  if (/invalid pdf/i.test(raw)) {
    return "Could not read this PDF. The file may be corrupted, encrypted, or not a valid PDF."
  }
  return "Could not read this PDF. Try a CSV export from your bank, or a clearer receipt photo."
}