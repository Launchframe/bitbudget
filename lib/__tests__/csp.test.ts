import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { API_CSP, buildAppCsp, generateCspNonce, HSTS_HEADER } from "@/lib/csp"
import middleware from "@/middleware"

vi.mock("@/lib/auth", () => ({ auth: (handler: unknown) => handler }))

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("CSP policy builder", () => {
  it("generates distinct 128-bit base64 nonces without HTML-escapable characters", () => {
    const a = generateCspNonce()
    const b = generateCspNonce()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9+/=]{22,24}$/)
    expect(a).not.toMatch(/[<>&"']/)
  })

  it("emits a strict production CSP with per-request nonce, wasm-unsafe-eval, and no unsafe-inline scripts", () => {
    const nonce = generateCspNonce()
    const csp = buildAppCsp({ nonce, isDev: false, isHttps: true })
    const directives = Object.fromEntries(csp.split("; ").map(part => {
      const [name, ...rest] = part.split(" ")
      return [name, rest.join(" ")]
    }))
    expect(directives["default-src"]).toBe("'self'")
    expect(directives["object-src"]).toBe("'none'")
    expect(directives["base-uri"]).toBe("'self'")
    expect(directives["frame-ancestors"]).toBe("'none'")
    expect(directives["form-action"]).toBe("'self'")
    expect(directives["script-src"]).toContain(`'nonce-${nonce}'`)
    expect(directives["script-src"]).toContain("'wasm-unsafe-eval'")
    expect(directives["script-src"]).not.toContain("'unsafe-inline'")
    expect(directives["script-src"]).not.toContain("'unsafe-eval'")
    expect(directives["worker-src"]).toBe("'self' blob:")
    expect(directives["frame-src"]).toContain("blob:")
    expect(directives["frame-src"]).toContain("https://cdn.plaid.com")
    expect(csp).toContain("upgrade-insecure-requests")
  })

  it("omits upgrade-insecure-requests on local HTTP even in production (e2e next start) and enables unsafe-eval only in dev", () => {
    const nonce = generateCspNonce()
    const prodHttp = buildAppCsp({ nonce, isDev: false, isHttps: false })
    expect(prodHttp).not.toContain("upgrade-insecure-requests")
    expect(prodHttp).not.toContain("'unsafe-eval'")

    const dev = buildAppCsp({ nonce, isDev: true, isHttps: false })
    expect(dev).toContain("'unsafe-eval'")
    expect(dev).not.toContain("upgrade-insecure-requests")
  })

  it("rejects malformed nonces", () => {
    expect(() => buildAppCsp({ nonce: "bad'nonce<script>", isDev: false, isHttps: true })).toThrow("Invalid CSP nonce")
  })
})

describe("middleware security headers", () => {
  it("attaches a unique per-request CSP nonce and security headers to HTML responses", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const first = await middleware(new NextRequest("https://bitbudget.test/faq"), {} as never)
    const second = await middleware(new NextRequest("https://bitbudget.test/faq"), {} as never)
    const csp1 = first?.headers.get("content-security-policy")
    const csp2 = second?.headers.get("content-security-policy")
    expect(csp1).toBeTruthy()
    expect(csp2).toBeTruthy()
    expect(csp1).not.toBe(csp2)
    expect(csp1).not.toContain("script-src 'unsafe-inline'")
    expect(first?.headers.get("x-frame-options")).toBe("DENY")
    expect(first?.headers.get("x-content-type-options")).toBe("nosniff")
    expect(first?.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin")
    expect(first?.headers.get("strict-transport-security")).toBe(HSTS_HEADER)
    // Next.js reads the request's content-security-policy header to stamp script nonces.
    expect(first?.headers.get("x-middleware-request-content-security-policy")).toBe(csp1)
    expect(first?.headers.get("x-middleware-request-x-nonce")).toMatch(/^[A-Za-z0-9+/=]{22,24}$/)
  })

  it("sets restrictive API CSP and security headers on /api/* routes without HSTS on HTTP", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const res = await middleware(new NextRequest("http://localhost:3100/api/wallets"), {} as never)
    expect(res?.headers.get("content-security-policy")).toBe(API_CSP)
    expect(res?.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res?.headers.get("x-frame-options")).toBe("DENY")
    expect(res?.headers.get("strict-transport-security")).toBeNull()
  })

  it("attaches CSP and security headers on auth redirects too", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const res = await middleware(new NextRequest("https://bitbudget.test/dashboard/settings"), {} as never)
    expect(res?.headers.get("location")).toBe("https://bitbudget.test/welcome")
    expect(res?.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    expect(res?.headers.get("x-frame-options")).toBe("DENY")
  })
})
