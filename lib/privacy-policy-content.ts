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
  "Payee name mappings (import descriptors and your preferred payee labels) and transaction shortcuts (payee and optional shortcut label), encrypted in your browser like transaction payees. Older plaintext payee mappings from before encryption are upgraded to encrypted rows when you unlock or re-save them.",
  "Transactions created by server-side import or capture flows: payee and note text is encrypted with your account public key so only your signed-in client can decrypt it.",
  "Financial Runway journal entries: the server stores only ciphertext in encryptedBody and never decrypts it.",
  "Shared shopping list payloads (list metadata, aliases, receipts, and related fields) are encrypted for your group key before sync.",
  "Your privacy key on our servers is stored only as a wrapped ciphertext blob (passphrase/PIN-derived wrapping for email users; Nostr extension or local nsec wrapping for Nostr users). We do not store your raw Nostr secret key.",
] as const

export const PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW = [
  "Account identifiers: email address, Nostr public key (npub), OAuth provider account ids when linked, display name, and profile image URL.",
  "Budget structure and settings: monthly income, pay cadence, envelope names, colors, icons, tags, archive flags, display preferences, subscription tier, onboarding progress, reminder settings, and communication preferences.",
  "Transaction metadata needed to run the app: amount, date, type, envelope assignment, tags, import source, timestamps, recurring cadence, and optional Bitcoin opportunity-cost fields when you enable them.",
  "Payee envelope history uses an unsalted SHA-256 digest of the normalized payee name per account instead of storing your payee text for those mapping rows.",
  "Optional in-app surveys may store your comments and favorite/least-favorite feature answers in plaintext on our servers when you submit feedback.",
  "Integration and operations data when you opt in: Plaid item and account metadata (including institution and account names and stored balance snapshots), access tokens, connected email or SMS capture tokens, push subscription endpoints, import deduplication ids, referral records, sign-in codes, session records, admin audit logs, and cached Bitcoin/USD prices used for charts.",
  "Low-friction capture stores pending transaction review rows in plaintext on our servers (payee, notes, and short snippets from a receipt or email in rawInput) until you confirm or dismiss them, plus parser confidence, suggested envelope ids, and Plaid merchant category codes.",
  "Email statement review queues store statement metadata in plaintext on our servers (institution name and date range shown in your review inbox) until you confirm or dismiss the import; transaction payees and notes inside those batches are encrypted on our servers with your account public key before they are stored.",
  "Financial Runway plan settings (including planned line and scenario labels inside JSON fields, income and cash override amounts) and Bitcoin-backed loan labels and loan amount fields are stored in plaintext for forecasting features.",
  "Pending bitcoin sale records (proceeds and mark price) and admin-approved receipt sender display names are stored in plaintext for operations.",
  "Receipt sender review queue rows may include a sample payee string from an inbound message to help admins approve new senders.",
] as const

export const PRIVACY_BROWSER_STORAGE = [
  "sessionStorage holds short-lived onboarding progress, sign-in handoff flags, form drafts (for example new-transaction and income-importer drafts), and a temporary BTC price history cache used by the client.",
  "localStorage holds UX preferences (chart mode, dismissed hints, mobile input mode), optional encrypted nsec material for Nostr fallback sign-in, a time-limited cache of your unlocked privacy key hex (default seven days, so you are not prompted every visit), wallet watch descriptors you add locally, and shopping-invite handoff tokens across sign-in method changes.",
  "IndexedDB stores a per-account transaction cache of decrypted payee names and notes on your device after you unlock your privacy key. That cache is cleared when you sign out. Shared shopping list sync may keep ciphertext payloads in a separate browser cache until you unlock your group key.",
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
  "Premium capture features on our servers may call OpenAI when OPENAI_API_KEY is configured (receipt parsing, bank-alert parsing, envelope suggestions). Content sent is limited to what is required for that capture request.",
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
  "Optional features are opt-in: Plaid bank linking, email or SMS capture, receipt forwarding, push reminders, referrals, surveys, opportunity-cost mode, shared shopping lists, and wallet watch.",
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