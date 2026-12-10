import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { JetBrains_Mono, Space_Grotesk } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import { SessionProvider } from "@/components/session-provider"
import { ReturningUserCookie } from "@/components/returning-user-cookie"
import { NostrProfileSync } from "@/components/nostr-profile-sync"
import { PlatformProvider } from "@/lib/platform-context"
import { ServiceWorkerRegister } from "@/components/service-worker-register"
import "./globals.css"

const spaceGrotesk = Space_Grotesk({ subsets: ["latin"] })
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
})

export const metadata: Metadata = {
  title: "BitBudget - Bitcoin Opportunity Cost Tracker",
  description:
    "Track your spending and analyze the opportunity cost of your purchases--in Bitcoin terms. Budget smarter by understanding what your dollars could have been worth.",
  applicationName: "BitBudget",
  appleWebApp: {
    capable: true,
    title: "BitBudget",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: { url: "/icon.svg", type: "image/svg+xml" },
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
}

export const viewport: Viewport = {
  themeColor: "#0D0D0D",
  colorScheme: "dark",
  userScalable: true,
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Opt into dynamic rendering so Next.js attaches the per-request CSP nonce
  // from middleware's Content-Security-Policy header to framework scripts.
  await headers()

  return (
    <html lang="en" className="dark">
      <body className={`${spaceGrotesk.className} ${jetbrainsMono.variable} antialiased`}>
        <SessionProvider>
          <ServiceWorkerRegister />
          <ReturningUserCookie />
          <NostrProfileSync />
          <PlatformProvider>{children}</PlatformProvider>
        </SessionProvider>
        <Analytics />
      </body>
    </html>
  )
}
