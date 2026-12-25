/**
 * Prisma schema privacy audit: fields that may hold sensitive data in plaintext
 * must either be listed in CLIENT_ENCRYPTED_FIELDS or in PLAINTEXT_SENSITIVE_ALLOWLIST
 * with copy that also appears in lib/privacy-policy-content.ts.
 */

export const CLIENT_ENCRYPTED_FIELDS = new Set<string>([
  "Transaction.payee",
  "Transaction.notes",
  "RecurringTransaction.payee",
  "RecurringTransaction.notes",
  "RunwayJournalEntry.encryptedBody",
  "RunwayPlan.encryptedPayload",
  "BtcLoan.encryptedPayload",
  "PendingBtcSale.encryptedPayload",
  "EncryptedTransaction.encryptedPayload",
  "EncryptedPendingTransaction.encryptedPayload",
  "PendingStatementBatch.transactions",
  "PayeeDisplayAlias.sourceNormalized",
  "PayeeDisplayAlias.canonicalPayee",
  "TransactionShortcut.payee",
  "TransactionShortcut.label",
  "Envelope.name",
  "Tag.name",
  "Transaction.tags",
  "RecurringTransaction.tags",
  "User.encryptedPrivacyKey",
  "PendingStatementBatch.institutionName",
  "ShoppingGroup.encryptedMetadata",
  "ShoppingMember.encryptedAlias",
  "ShoppingMemberKey.wrappedKey",
  "ShoppingInvite.encryptedClaimantAlias",
  "ShoppingList.encryptedPayload",
  "ShoppingRequest.encryptedPayload",
  "ShoppingReceipt.encryptedPayload",
  "ShoppingEvent.encryptedPayload",
])

/** Plaintext sensitive columns intentionally disclosed in the privacy policy. */
export const PLAINTEXT_SENSITIVE_ALLOWLIST: ReadonlyArray<{
  model: string
  field: string
  /** Substring that must appear somewhere in the merged policy blobs. */
  policySnippet: string
}> = [
  {
    model: "PendingTransaction",
    field: "payee",
    policySnippet: "pending transaction",
  },
  {
    model: "PendingTransaction",
    field: "notes",
    policySnippet: "pending transaction",
  },
  {
    model: "PendingTransaction",
    field: "tags",
    policySnippet: "pending transaction",
  },
  {
    model: "PendingTransaction",
    field: "rawInput",
    policySnippet: "short snippets from a receipt",
  },
  {
    model: "PlaidItem",
    field: "institutionName",
    policySnippet: "Plaid item and account metadata",
  },
  {
    model: "PlaidAccount",
    field: "accountName",
    policySnippet: "Plaid item and account metadata",
  },
  {
    model: "PlaidAccount",
    field: "currentBalance",
    policySnippet: "Plaid item and account metadata",
  },
  {
    model: "PlaidAccount",
    field: "availableBalance",
    policySnippet: "Plaid item and account metadata",
  },
  {
    model: "ConnectedEmailAccount",
    field: "accessToken",
    policySnippet: "connected email",
  },
  {
    model: "ConnectedEmailAccount",
    field: "refreshToken",
    policySnippet: "connected email",
  },
  {
    model: "PlaidItem",
    field: "accessToken",
    policySnippet: "Plaid item and account metadata",
  },
  {
    model: "PendingSenderReview",
    field: "samplePayee",
    policySnippet: "receipt sender review",
  },
  {
    model: "ApprovedReceiptSender",
    field: "displayName",
    policySnippet: "admin-approved receipt sender",
  },
  {
    model: "ReferralCode",
    field: "label",
    policySnippet: "referral records",
  },
  {
    model: "SavingsGoal",
    field: "startBalance",
    policySnippet: "savings goals",
  },
  {
    model: "SavingsGoal",
    field: "endBalance",
    policySnippet: "savings goals",
  },
  {
    model: "User",
    field: "name",
    policySnippet: "display name",
  },
  {
    model: "CronRun",
    field: "name",
    policySnippet: "cron job names",
  },
]

/**
 * Field names (any model) that trigger a sensitivity check when stored as String/Text/Json.
 * `payeeHash` and similar non-reversible digests are excluded via EXCLUDED_FIELD_NAMES.
 */
export const SENSITIVE_FIELD_NAME_PATTERNS: ReadonlyArray<RegExp> = [
  /^payee$/i,
  /^notes$/i,
  /^label$/i,
  /^name$/i,
  /^tags$/i,
  /^rawInput$/i,
  /^samplePayee$/i,
  /^accountName$/i,
  /^institutionName$/i,
  /^displayName$/i,
  /Balance$/i,
  /^principalUsd$/i,
  /^proceedsUsd$/i,
  /^plannedLines$/i,
  /^scenarios$/i,
  /OverrideUsd$/i,
  /^runwayIncomeUsd$/i,
  /^maturityBillOverrideUsd$/i,
  /^lenderSellPriceUsd$/i,
  /^collateralSats$/i,
  /^bitcoinOverrideSats$/i,
  /^sats$/i,
  /^markPriceUsd$/i,
  /^transactions$/i,
  /^accessToken$/i,
  /^refreshToken$/i,
  /^apr$/i,
]

export const EXCLUDED_FIELD_NAMES = new Set([
  "nameHash",
  "sourceHash",
  "payeeHash",
  "encryptedBody",
  "encryptedMetadata",
  "encryptedAlias",
  "encryptedClaimantAlias",
  "encryptedPayload",
  "encryptedPrivacyKey",
  "wrappedKey",
])