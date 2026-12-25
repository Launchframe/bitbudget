import crypto from "node:crypto"

function plaidImportHmacKey(userId: string): string {
  const secret = process.env.PLAID_IMPORT_HMAC_SECRET?.trim() || "bitbudget-plaid-import-dev-secret"
  return `${secret}:${userId}`
}

/** Per-user HMAC of Plaid transaction id — stored instead of cleartext ids. */
export function plaidTransactionIdDigest(userId: string, plaidTransactionId: string): string {
  return crypto
    .createHmac("sha256", plaidImportHmacKey(userId))
    .update(plaidTransactionId, "utf8")
    .digest("hex")
}