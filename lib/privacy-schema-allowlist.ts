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
  "PayeeDisplayAlias.sourceNormalized",
  "PayeeDisplayAlias.canonicalPayee",
  "TransactionShortcut.payee",
  "TransactionShortcut.label",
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
    model: "BtcLoan",
    field: "label",
    policySnippet: "Bitcoin-backed loan labels",
  },
  {
    model: "BtcLoan",
    field: "principalUsd",
    policySnippet: "Bitcoin-backed loan labels",
  },
  {
    model: "BtcLoan",
    field: "lenderSellPriceUsd",
    policySnippet: "Bitcoin-backed loan labels",
  },
  {
    model: "BtcLoan",
    field: "maturityBillOverrideUsd",
    policySnippet: "Bitcoin-backed loan labels",
  },
  {
    model: "PendingBtcSale",
    field: "proceedsUsd",
    policySnippet: "pending bitcoin sale",
  },
  {
    model: "PendingBtcSale",
    field: "markPriceUsd",
    policySnippet: "pending bitcoin sale",
  },
  {
    model: "RunwayPlan",
    field: "plannedLines",
    policySnippet: "Financial Runway plan",
  },
  {
    model: "RunwayPlan",
    field: "scenarios",
    policySnippet: "Financial Runway plan",
  },
  {
    model: "RunwayPlan",
    field: "runwayIncomeUsd",
    policySnippet: "Financial Runway plan",
  },
  {
    model: "RunwayPlan",
    field: "livingBaselineOverrideUsd",
    policySnippet: "Financial Runway plan",
  },
  {
    model: "RunwayPlan",
    field: "editedCashFloorUsd",
    policySnippet: "Financial Runway plan",
  },
  {
    model: "RunwayPlan",
    field: "cashOverrideUsd",
    policySnippet: "Financial Runway plan",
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
]

/**
 * Field names (any model) that trigger a sensitivity check when stored as String/Text/Json.
 * `payeeHash` and similar non-reversible digests are excluded via EXCLUDED_FIELD_NAMES.
 */
export const SENSITIVE_FIELD_NAME_PATTERNS: ReadonlyArray<RegExp> = [
  /^payee$/i,
  /^notes$/i,
  /^label$/i,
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
]

export const EXCLUDED_FIELD_NAMES = new Set([
  "payeeHash",
  "encryptedBody",
  "encryptedMetadata",
  "encryptedAlias",
  "encryptedClaimantAlias",
  "encryptedPayload",
  "encryptedPrivacyKey",
  "wrappedKey",
])