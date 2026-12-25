/**
 * Code-aligned privacy policy copy for /privacy.
 * Update this file when networking, storage, or third-party integrations change.
 */

export const PRIVACY_POLICY_LAST_UPDATED = "December 24, 2026"

export const PRIVACY_POLICY_INTRO =
  "BitBudget is envelope budgeting software with client-side encryption for sensitive text fields. This policy describes what the app actually stores, what leaves your browser, and which third parties can receive data when you use optional features."

export const PRIVACY_ENCRYPTED_AT_REST = [
  "Transaction payee names and transaction notes (encrypted in your browser before they are saved).",
  "Recurring rule payee names and notes (same client-side encryption).",
  "Payee name mappings (import descriptors and your preferred payee labels) and transaction shortcuts (payee and optional shortcut label), encrypted in your browser like transaction payees.",
  "Transactions created by server-side import or capture flows: payee and note text is encrypted with your account public key so only your signed-in client can decrypt it.",
  "Financial Runway journal entries: the server stores only ciphertext and never decrypts them.",
  "Financial Runway plans, bitcoin-backed loans, and pending bitcoin sales: sensitive fields are encrypted in your browser before save (encryptedPayload); legacy rows migrate on the next save after unlock.",
  "Full end-to-end encryption (full_e2ee) mode: transactions and pending bank imports are stored in dedicated EncryptedTransaction / EncryptedPendingTransaction tables with ciphertext only (no plaintext amount, date, payee, or category columns on the server).",
  "Plaid bank feeds deliver merchant names and amounts in cleartext over TLS to our servers; for full_e2ee accounts we encrypt that data immediately in memory with your account public key and never persist payee, amount, date, or category snippets in cleartext on disk.",
  "Shared shopping list payloads (list metadata, aliases, receipts, and related fields) are encrypted for your group key before sync.",
  "Your privacy key on our servers is stored only as a wrapped ciphertext blob (passphrase/PIN-derived wrapping for email users; Nostr extension or local nsec wrapping for Nostr users). We do not store your raw Nostr secret key.",
] as const

export const PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW = [
  "Account identifiers: email address, Nostr public key (npub), OAuth provider account ids when linked, display name, and profile image URL.",
  "Budget structure and settings: monthly income, pay cadence, envelope names, colors, icons, tags, archive flags, display preferences, subscription tier, onboarding progress, reminder settings, and communication preferences.",
  "Transaction metadata needed to run the app (standard privacy tier): amount, date, type, envelope assignment, tags, import source, timestamps, recurring cadence, optional Bitcoin opportunity-cost fields when you enable them, and savings goals balance snapshots. full_e2ee accounts store only ciphertext in EncryptedTransaction / EncryptedPendingTransaction tables.",
  "Integration and operations data when you opt in: Plaid item and account metadata (including institution and account names and stored balance snapshots), access tokens, connected email or SMS capture tokens, push subscription endpoints, import deduplication ids, referral records, survey responses, sign-in codes, session records, admin audit logs, cached Bitcoin/USD prices used for charts, and savings goal balance snapshots.",
  "Low-friction capture stores pending transaction review rows in plaintext on our servers (payee, notes, and short snippets from a receipt or email in rawInput) until you confirm or dismiss them, plus parser confidence, suggested envelope ids, and Plaid merchant category codes.",
  "Financial Runway plan details (income, cash and bitcoin overrides, planned lines, scenarios, envelope priorities), Bitcoin-backed loan details, and pending bitcoin sale amounts are stored as client-encrypted payloads; only non-sensitive runway status fields remain visible to the server.",
  "Admin-approved receipt sender display names are stored in plaintext for operations.",
  "Receipt sender review queue rows may include a sample payee string from an inbound message to help admins approve new senders.",
] as const

export const PRIVACY_BROWSER_STORAGE = [
  "sessionStorage holds short-lived onboarding progress, sign-in handoff flags, form drafts (for example new-transaction and income-importer drafts), and a temporary BTC price history cache used by the client.",
  "localStorage holds UX preferences (chart mode, dismissed hints, mobile input mode), optional encrypted nsec material for Nostr fallback sign-in, wallet watch descriptors you add locally, and shopping-invite handoff tokens across sign-in method changes.",
  "sessionStorage may mirror your unlocked privacy key for the current browser session only (cleared when the session ends); we do not store the raw privacy key in localStorage.",
  "IndexedDB caches your transaction list for faster loads. Decrypted payee and note text is kept in memory while you use the app; at rest the cache stores ciphertext. Sign out deletes the per-user IndexedDB database.",
  "A service worker is registered for installability and optional web push; it does not cache your budget data for offline use.",
] as const

export const PRIVACY_COOKIES = [
  "Authentication session cookies set by NextAuth after you sign in (required to stay logged in).",
  "bitbudget_visited, set after a successful sign-in so anonymous visitors who return are routed to the sign-in page instead of the marketing landing page.",
  "bitbudget_ref, set when you open a referral or offer link (typically up to 30 days) so onboarding can apply the invite.",
  "sidebar_state, used by the desktop sidebar component to remember expanded or collapsed state.",
] as const

export const PRIVACY_NETWORK_CALLS = [
  "First-party HTTPS requests to bitbudget.io (or your self-hosted origin) for the app shell, your budget API routes, and authentication.",
  "Vercel Web Analytics (via @vercel/analytics in the root layout) sends aggregate page-view style telemetry to Vercel when deployed there. We do not load Google Analytics, Meta Pixel, or similar ad-tech scripts.",
  "Sentry (when NEXT_PUBLIC_SENTRY_DSN or SENTRY_DSN is configured) receives scrubbed error and performance metadata from client, server, and edge runtimes. Our scrubbing removes payees, notes, tokens, and keys from payloads; budgeting transaction content is not intentionally sent.",
  "CoinGecko and CryptoCompare are called from our servers to fetch public Bitcoin/USD prices for opportunity-cost charts. Those requests do not include your personal budget data.",
  "When you enable wallet watch or runway address features, your browser calls a public Esplora API (default base: mempool.space) with Bitcoin addresses you enter, to load on-chain balance and activity.",
  "When you use a Nostr extension or nsec fallback, your browser may connect to public Nostr relays (for example relay.damus.io, nos.lol, relay.nostr.band, relay.primal.net) to load or publish profile metadata and to complete NIP-04 flows during sign-in.",
  "If you connect a bank account, we load Plaid Link from cdn.plaid.com and exchange tokens with Plaid servers through our backend.",
  "Bank push-notification forwarding and voice entry are parsed on our servers with local, deterministic parsers — we do not send those alerts or transcripts to OpenAI.",
  "Optional third-party AI receipt parsing (off by default) may call OpenAI when you enable it in Settings and OPENAI_API_KEY is configured on the server. Only receipt images or extracted receipt text you submit through that opt-in flow are sent; emailed receipts follow the same opt-in gate.",
  "Optional email receipt forwarding uses SendGrid inbound webhooks; optional SMS bank alerts use Twilio webhooks. Both hit our servers, not your browser.",
  "Sign-in with Google or GitHub redirects through those providers when enabled in the deployment environment.",
  "Transactional email (sign-in codes, notifications) is sent through Gmail SMTP when GMAIL_USER and GMAIL_APP_PASSWORD are configured.",
  "Web push uses your browser push service with VAPID keys configured on our servers; subscription endpoints are stored to deliver reminders you opt into.",
] as const

export const PRIVACY_USAGE = [
  "Run envelope budgeting, authentication, sync, optional bank and capture integrations, referrals, reminders, support, and account administration.",
  "Protect the service, investigate errors, and maintain reliability.",
  "Improve BitBudget using aggregate product analytics (Vercel Analytics) and privacy-preserving server logs. We do not sell your budgeting data and do not use cross-site ad tracking.",
] as const

export const PRIVACY_COMMUNICATIONS = [
  "We may email you or contact you on Nostr for product feedback, service announcements, or support. You can opt out of non-essential outreach using unsubscribe instructions or communication preferences in Settings when available.",
  "We still send transactional and security messages (sign-in codes, critical account notices) as needed to operate the service.",
] as const

export const PRIVACY_YOUR_CHOICES = [
  "Optional features are opt-in: Plaid bank linking, email or SMS capture, receipt forwarding, push reminders, referrals, surveys, opportunity-cost mode, shared shopping lists, and wallet watch. You can choose standard or full_e2ee privacy during onboarding or in Settings.",
  "Sign out to clear server session cookies; use device settings or in-app controls to clear local drafts and caches.",
  "Contact us for account data questions or feedback opt-outs using the support channel listed on bitbudget.io.",
] as const

/** Third-party domains the client or server may contact (for audit tests). */
export const PRIVACY_THIRD_PARTY_DOMAINS = [
  "vercel.com",
  "sentry.io",
  "coingecko.com",
  "cryptocompare.com",
  "mempool.space",
  "cdn.plaid.com",
  "plaid.com",
  "api.openai.com",
  "google.com",
  "github.com",
  "twilio.com",
  "sendgrid.com",
] as const