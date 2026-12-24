import type { Metadata } from "next"
import Link from "next/link"
import { Cookie, Database, Globe, LockKeyhole, Mail, ShieldCheck } from "lucide-react"
import { BitbudgetLogo } from "@/components/bitbudget-logo"
import {
  PRIVACY_BROWSER_STORAGE,
  PRIVACY_COOKIES,
  PRIVACY_COMMUNICATIONS,
  PRIVACY_ENCRYPTED_AT_REST,
  PRIVACY_NETWORK_CALLS,
  PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW,
  PRIVACY_POLICY_INTRO,
  PRIVACY_POLICY_LAST_UPDATED,
  PRIVACY_USAGE,
  PRIVACY_YOUR_CHOICES,
} from "@/lib/privacy-policy-content"

export const metadata: Metadata = {
  title: "Privacy Policy | BitBudget",
  description:
    "What BitBudget encrypts, stores, sends to third parties, and keeps in your browser — written to match the open-source app behavior.",
}

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-50 border-b border-[#1F1F1F] bg-background/80 backdrop-blur-[120px]">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/landing" aria-label="BitBudget home">
            <BitbudgetLogo />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/landing"
              className="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline"
            >
              Back to home
            </Link>
            <Link
              href="/auth"
              className="rounded-xl bg-[#F7931A] px-4 py-2 text-sm font-semibold text-[#0D0D0D] transition-colors hover:bg-[#F7931A]/90 sm:px-5"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-4 pb-20 pt-12 sm:px-6 md:pb-28 md:pt-20">
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-[#22C55E]/20 bg-[#22C55E]/10 px-4 py-1.5 text-xs font-medium text-[#22C55E]">
          <ShieldCheck className="h-3.5 w-3.5" />
          Matches what the code does
        </div>

        <div className="max-w-3xl">
          <p className="mb-3 text-sm text-muted-foreground">Last updated: {PRIVACY_POLICY_LAST_UPDATED}</p>
          <h1 className="mb-5 text-3xl font-bold leading-tight tracking-tight sm:text-4xl md:text-5xl">
            BitBudget privacy policy
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground md:text-lg">{PRIVACY_POLICY_INTRO}</p>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-12 md:grid-cols-4 md:gap-5">
          <SummaryCard
            icon={<LockKeyhole className="h-5 w-5 text-[#22C55E]" />}
            title="Encrypted text"
            description="Payees, notes, shopping payloads, and journal bodies are ciphertext on our servers."
          />
          <SummaryCard
            icon={<Database className="h-5 w-5 text-[#3B82F6]" />}
            title="Visible metadata"
            description="Amounts, dates, envelopes, and settings stay readable so the app can sync and report."
          />
          <SummaryCard
            icon={<Cookie className="h-5 w-5 text-[#F7931A]" />}
            title="Cookies & storage"
            description="Session cookies plus local drafts and optional key cache — listed in detail below."
          />
          <SummaryCard
            icon={<Globe className="h-5 w-5 text-[#8B5CF6]" />}
            title="Network calls"
            description="First-party API by default; third parties only for auth, prices, Plaid, capture, or errors."
          />
        </div>

        <div className="mt-12 space-y-6 md:space-y-8">
          <PolicySection title="Encrypted before we store it">
            <p>Your browser encrypts sensitive text with keys derived from your passphrase, PIN, or Nostr setup:</p>
            <PolicyList items={PRIVACY_ENCRYPTED_AT_REST} />
            <p>
              Nostr browser extensions handle signing and NIP-04 wrapping where available. If you paste an nsec, it is
              encrypted locally before being saved in browser storage.
            </p>
          </PolicySection>

          <PolicySection title="Stored but not hidden from BitBudget servers">
            <p>
              We protect this data with application, database, and hosting controls, but our servers can read it to
              authenticate you, sync your budget, run optional integrations, and render summaries:
            </p>
            <PolicyList items={PRIVACY_NOT_ENCRYPTED_FROM_SERVER_VIEW} />
          </PolicySection>

          <PolicySection title="Your browser: local storage and service worker">
            <PolicyList items={PRIVACY_BROWSER_STORAGE} />
          </PolicySection>

          <PolicySection title="Cookies">
            <PolicyList items={PRIVACY_COOKIES} />
          </PolicySection>

          <PolicySection title="Network requests and third parties">
            <p>
              The app is designed to talk to our origin first. The following are the main external calls and scripts
              we found in the codebase:
            </p>
            <PolicyList items={PRIVACY_NETWORK_CALLS} />
            <p className="rounded-xl border border-[#F7931A]/30 bg-[#F7931A]/5 px-4 py-3 text-sm text-foreground">
              <strong className="font-semibold">Audit note:</strong> We do not embed Google Analytics, Meta Pixel,
              Hotjar, or other cross-site ad trackers. If your browser or a network inspector shows unexpected calls
              while using BitBudget, please report them — that would be a bug.
            </p>
          </PolicySection>

          <PolicySection title="How we use information">
            <PolicyList items={PRIVACY_USAGE} />
          </PolicySection>

          <PolicySection title="Email, Nostr, and feedback">
            <PolicyList items={PRIVACY_COMMUNICATIONS} />
          </PolicySection>

          <PolicySection title="Your choices">
            <PolicyList items={PRIVACY_YOUR_CHOICES} />
          </PolicySection>

          <PolicySection title="Open source">
            <p>
              BitBudget is{" "}
              <a
                href="https://github.com/Launchframe/bitbudget"
                className="text-foreground underline decoration-[#F7931A]/50 underline-offset-2 hover:decoration-[#F7931A]"
                rel="noopener noreferrer"
              >
                MIT-licensed on GitHub
              </a>
              . You can verify encryption, network calls, and storage behavior in the source if you self-host or review
              our deployment.
            </p>
          </PolicySection>
        </div>

        <div className="mt-12 flex flex-col items-center gap-4 rounded-2xl border border-[#1F1F1F] bg-[#0D0D0D] p-8 text-center">
          <Mail className="h-8 w-8 text-[#F7931A]" aria-hidden />
          <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
            Questions about this policy or your data? Reach out through the support contact on{" "}
            <a href="https://bitbudget.io" className="text-foreground underline underline-offset-2">
              bitbudget.io
            </a>
            .
          </p>
          <Link
            href="/auth"
            className="inline-flex rounded-xl bg-[#F7931A] px-6 py-3 text-sm font-semibold text-[#0D0D0D] hover:bg-[#F7931A]/90"
          >
            Sign in to BitBudget
          </Link>
        </div>
      </section>
    </main>
  )
}

function SummaryCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode
  title: string
  description: string
}) {
  return (
    <div className="rounded-2xl border border-[#1F1F1F] bg-[#0D0D0D] p-5 md:p-6">
      <div className="mb-3 w-fit rounded-xl bg-[#1A1A1A] p-2.5">{icon}</div>
      <h3 className="mb-1.5 text-base font-semibold">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}

function PolicySection({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="rounded-3xl border border-[#1F1F1F] bg-[#0D0D0D] p-5 sm:p-6 md:p-8">
      <h2 className="mb-4 text-xl font-bold sm:text-2xl">{title}</h2>
      <div className="space-y-4 text-sm leading-relaxed text-muted-foreground sm:text-base">{children}</div>
    </section>
  )
}

function PolicyList({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3">
          <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F7931A]" aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}