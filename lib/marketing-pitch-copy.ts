/**
 * Shared public marketing copy for /landing (Bitcoin) and /welcome (vanilla).
 * Keep claims in one place so the two routes do not drift.
 */

export const MARKETING_SOURCE_REPO_URL = "https://github.com/Launchframe/bitbudget"

/** Founder-approved encryption feature card (Private tier today). */
export const MARKETING_ENCRYPTED_PAYEES_NOTES = {
  title: "Encrypted payees & notes",
  body: "Who you pay stays on your device until it is encrypted. Payees and notes are ciphertext on our servers; amounts, dates, and envelope assignments stay readable so your budget can add up.",
} as const

export const MARKETING_ENVELOPE_BUDGETING = {
  title: "Envelope budgeting",
  description:
    "Give every dollar a job. Rent, groceries, fun money — fund envelopes from your paycheck and see what is left before you swipe.",
} as const

/** Shared CTA / trust paragraph (MIT, free core, optional Premium). */
export const MARKETING_TRUST_PARAGRAPH =
  "Core envelope budgeting and payee/note encryption are free on bitbudget.io. Premium (optional) pays for Plaid bank sync and AI-assisted capture — never required to budget by hand."

export const MARKETING_TRUST_TAIL =
  "No ads. No selling your ledger. No cross-site ad trackers."

/** Footer suffix shared by both variants. */
export const MARKETING_FOOTER_SUFFIX =
  "Encrypted payees and notes. Premium optional for bank sync and capture."

export const MARKETING_CTA_BUTTON_LABEL = "Start free — core budgeting"

export const MARKETING_HEADER_GET_STARTED = "Get started"

export const MARKETING_BETA_BADGE = "Public beta on bitbudget.io"

export type MarketingPitchVariant = "btc" | "vanilla"

export type MarketingHowItWorksStep = {
  step: string
  title: string
  description: string
}

const HOW_BUDGET_SETUP: MarketingHowItWorksStep = {
  step: "2",
  title: "Set up your budget",
  description:
    "Enter your income, create envelopes for your spending categories, and allocate your paycheck.",
}

const HOW_LOG_TXNS: MarketingHowItWorksStep = {
  step: "3",
  title: "Log transactions",
  description: "Record expenses as they happen, or import your transaction history from a CSV.",
}

export const MARKETING_VARIANT_CONFIG: Record<
  MarketingPitchVariant,
  {
    onboardingSource: "btc" | "vanilla"
    logoVariant: "default" | "vanilla"
    footerLead: string
    crossPitchLink: { href: string; label: string }
    cta: { title: string; leadSentence: string | null }
    hero: {
      pitchSwitchBanner: { href: string; label: string } | null
      badge: { className: string; icon: "zap" | "pie"; label: string }
      subhead: string
      primaryCta: string
    }
    features: {
      highlight: { icon: "trending" | "bar-chart"; title: string; description: string; accentClass: string }
    }
    howItWorks: MarketingHowItWorksStep[]
  }
> = {
  btc: {
    onboardingSource: "btc",
    logoVariant: "default",
    footerLead: "Bitcoin opportunity-cost envelope budgeting. MIT-licensed.",
    crossPitchLink: {
      href: "/welcome",
      label: "Prefer budgeting without Bitcoin UI? →",
    },
    cta: {
      title: "Ready to see the true cost of spending?",
      leadSentence: "Join the Bitcoiners who are rethinking every purchase.",
    },
    hero: {
      pitchSwitchBanner: null,
      badge: {
        className: "bg-[#F7931A]/10 border-[#F7931A]/20 text-[#F7931A]",
        icon: "zap",
        label: "Powered by the Bitcoin standard",
      },
      subhead:
        "Log spending in dollars, then see what each purchase would be worth in Bitcoin today. Same private envelopes — with a sharper lens on what you are giving up to spend.",
      primaryCta: "Start tracking",
    },
    features: {
      highlight: {
        icon: "trending",
        title: "Bitcoin opportunity cost",
        description:
          "Every logged expense can show today's sats equivalent. It is not financial advice — it is a gut-check that makes tradeoffs obvious.",
        accentClass: "text-[#F7931A]",
      },
    },
    howItWorks: [
      {
        step: "1",
        title: "Sign in your way",
        description:
          "Nostr extension, email code, Google, or GitHub — then encrypt payees and notes before they sync.",
      },
      HOW_BUDGET_SETUP,
      HOW_LOG_TXNS,
      {
        step: "4",
        title: "See the opportunity cost",
        description:
          "Dashboard and transactions show opportunity cost when you want them. Turn the Bitcoin lens on or off in Settings.",
      },
    ],
  },
  vanilla: {
    onboardingSource: "vanilla",
    logoVariant: "vanilla",
    footerLead: "Envelope budgeting without the Bitcoin charts. MIT-licensed.",
    crossPitchLink: {
      href: "/landing",
      label: "Looking for the Bitcoin opportunity cost experience? →",
    },
    cta: {
      title: "Ready to take control of your finances?",
      leadSentence: null,
    },
    hero: {
      pitchSwitchBanner: {
        href: "/landing",
        label: "Bitcoin-first product — see opportunity cost in sats on the main pitch →",
      },
      badge: {
        className: "bg-[#3B82F6]/10 border-[#3B82F6]/20 text-[#3B82F6]",
        icon: "pie",
        label: "Vanilla view — no Bitcoin UI",
      },
      subhead:
        "Same encrypted ledger as the Bitcoin-first experience — just without sats and opportunity-cost UI. Built for people who want envelopes and privacy without the orange charts.",
      primaryCta: "Start budgeting",
    },
    features: {
      highlight: {
        icon: "bar-chart",
        title: "Spending insights",
        description:
          "Heatmaps and flows show where paychecks go. Spot drift early instead of reconciling surprises at month-end.",
        accentClass: "text-[#3B82F6]",
      },
    },
    howItWorks: [
      {
        step: "1",
        title: "Sign in securely",
        description:
          "Use your Nostr extension, email, Google, or GitHub. Payees and notes are encrypted on your device; amounts, dates, and categories stay visible so income and reports can be delivered to you.",
      },
      HOW_BUDGET_SETUP,
      HOW_LOG_TXNS,
      {
        step: "4",
        title: "Build better habits",
        description:
          "Review your spending trends and see where adjustments can help you save more and stress less.",
      },
    ],
  },
}
