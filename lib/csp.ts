/**
 * Content-Security-Policy and baseline HTTP security headers.
 *
 * Pure helpers shared by `middleware.ts` and `next.config.mjs` so the policy
 * can be unit-tested independently of the Next.js runtime.
 */

export const API_CSP = "default-src 'none'; frame-ancestors 'none'"

export const HSTS_HEADER = "max-age=63072000; includeSubDomains"

export const BASELINE_SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera is used for receipt capture; microphone for voice transaction entry.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
]

/**
 * Generate a 128-bit cryptographic nonce encoded as standard base64.
 * Compatible with Edge, Node.js, and Next.js `getScriptNonceFromHeader` (no HTML escape chars).
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

export interface BuildAppCspOptions {
  nonce: string
  isDev: boolean
  isHttps: boolean
}

/**
 * Build the per-request Content-Security-Policy for HTML pages.
 *
 * - No `'unsafe-inline'` in `script-src`: Next.js stamps the per-request nonce
 *   onto all framework hydration scripts when `RootLayout` reads `headers()`.
 * - `'wasm-unsafe-eval'` is required for `wallet_mpc_bg.wasm`.
 * - `'unsafe-eval'` is enabled only in development (Next.js HMR / React Refresh).
 * - `worker-src 'self' blob:` allows `/sw.js` and Turbopack blob Web Workers.
 * - `frame-src 'self' blob: https://cdn.plaid.com` allows PDF receipt previews and Plaid Link.
 * - `connect-src` allows HTTPS and WSS for user-configured Esplora explorers,
 *   Electrum bridges, Nostr relays, Sentry, Plaid, and Vercel Analytics.
 */
export function buildAppCsp({ nonce, isDev, isHttps }: BuildAppCspOptions): string {
  if (!/^[A-Za-z0-9+/=-]{16,128}$/.test(nonce)) {
    throw new Error("Invalid CSP nonce")
  }

  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'wasm-unsafe-eval'",
    "https://cdn.plaid.com",
    "https://va.vercel-scripts.com",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ")

  const connectSrc = isDev
    ? "'self' https: wss: http: ws:"
    : "'self' https: wss: http://127.0.0.1:* http://localhost:*"

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-src 'self' blob: https://cdn.plaid.com",
    `connect-src ${connectSrc}`,
    "manifest-src 'self'",
    "media-src 'self' blob:",
  ]

  if (isHttps && !isDev) {
    directives.push("upgrade-insecure-requests")
  }

  return directives.join("; ")
}

export function isHttpsRequest(req: { nextUrl: { protocol: string }; headers: { get(name: string): string | null } }): boolean {
  if (req.nextUrl.protocol === "https:") return true
  const forwarded = req.headers.get("x-forwarded-proto")
  if (!forwarded) return false
  return forwarded.split(",")[0]?.trim().toLowerCase() === "https"
}

export function applySecurityHeaders(
  headers: Headers,
  options: { csp: string; isHttps: boolean; isDev: boolean },
): void {
  headers.set("Content-Security-Policy", options.csp)
  for (const { key, value } of BASELINE_SECURITY_HEADERS) {
    headers.set(key, value)
  }
  if (options.isHttps && !options.isDev) {
    headers.set("Strict-Transport-Security", HSTS_HEADER)
  }
}
