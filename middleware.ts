import { auth } from "@/lib/auth"
import { NextResponse } from "next/server"
import {
  API_CSP,
  applySecurityHeaders,
  buildAppCsp,
  generateCspNonce,
  isHttpsRequest,
} from "@/lib/csp"

const RESERVED_ROOT_SEGMENTS = new Set([
  "auth",
  "welcome",
  "landing",
  "privacy",
  "faq",
  "onboarding",
  "admin",
  "whitepapers",
  "ref",
  "offer",
  "dashboard",
])

export default auth((req) => {
  const { pathname } = req.nextUrl
  const isLoggedIn = !!req.auth
  const isDev = process.env.NODE_ENV !== "production"
  const isHttps = isHttpsRequest(req)

  const isAuthPage = pathname.startsWith("/auth")
  const pathSegments = pathname.split("/").filter(Boolean)
  const firstSegment = pathSegments[0] ?? ""
  const isPublicLanding =
    pathname.startsWith("/landing") ||
    pathname.startsWith("/welcome") ||
    pathname.startsWith("/privacy") ||
    pathname === "/faq" ||
    pathname.startsWith("/faq/") ||
    pathname === "/ref" ||
    pathname.startsWith("/ref/")
  const isPublicOfferSlug =
    firstSegment.length > 0 && !RESERVED_ROOT_SEGMENTS.has(firstSegment) && pathSegments.length === 1
  const isPublicOfferNested = pathname.startsWith("/offer/")
  const isApiRoute = pathname.startsWith("/api")
  const isPublicAsset = pathname.startsWith("/_next") || pathname.includes(".")

  if (isApiRoute) {
    const res = NextResponse.next()
    applySecurityHeaders(res.headers, { csp: API_CSP, isHttps, isDev })
    return res
  }

  if (isPublicAsset) return NextResponse.next()

  const nonce = generateCspNonce()
  const csp = buildAppCsp({ nonce, isDev, isHttps })

  const nextWithCsp = () => {
    const requestHeaders = new Headers(req.headers)
    requestHeaders.set("x-nonce", nonce)
    requestHeaders.set("content-security-policy", csp)
    const res = NextResponse.next({ request: { headers: requestHeaders } })
    applySecurityHeaders(res.headers, { csp, isHttps, isDev })
    return res
  }

  const redirectWithCsp = (url: URL) => {
    const res = NextResponse.redirect(url)
    applySecurityHeaders(res.headers, { csp, isHttps, isDev })
    return res
  }

  if (isPublicLanding || isPublicOfferSlug || isPublicOfferNested) {
    // Logged-in users may still open /welcome or /landing (e.g. re-read marketing copy).
    // Single-segment paths not in reserved set may be offer codes (validated in app/[slug]).
    return nextWithCsp()
  }

  if (!isLoggedIn && !isAuthPage) {
    const isReturningUser = req.cookies.has("bitbudget_visited")
    return redirectWithCsp(new URL(isReturningUser ? "/auth" : "/welcome", req.url))
  }

  if (isLoggedIn && isAuthPage) {
    return redirectWithCsp(new URL("/", req.url))
  }

  if (isLoggedIn && (pathname === "/dashboard" || pathname.startsWith("/dashboard/"))) {
    return redirectWithCsp(new URL("/", req.url))
  }

  return nextWithCsp()
})

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon-.*|apple-icon|placeholder-logo).*)"],
}
