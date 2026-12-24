import { Configuration, PlaidApi, PlaidEnvironments } from "plaid"

/** Values for `PLAID_ENV` — maps to Plaid dashboard environments (not Node `NODE_ENV`). */
export type PlaidEnvName = "production" | "sandbox" | "development"

function trimEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/** Active Plaid environment from `PLAID_ENV` (defaults to sandbox). */
export function getPlaidEnv(): PlaidEnvName {
  const raw = (process.env.PLAID_ENV ?? "sandbox").trim().toLowerCase()
  if (raw === "production") return "production"
  if (raw === "development") return "development"
  return "sandbox"
}

function plaidBasePath(env: PlaidEnvName): string {
  if (env === "sandbox") return PlaidEnvironments.sandbox
  // Production and Development both call https://production.plaid.com (distinct secrets).
  return PlaidEnvironments.production
}

/** `PLAID_CLIENT_ID` when set. */
export function getPlaidClientId(): string | undefined {
  return trimEnv(process.env.PLAID_CLIENT_ID)
}

/**
 * Secret for the active `PLAID_ENV`.
 * Falls back to legacy `PLAID_SECRET` during env var rollout.
 */
export function getPlaidSecret(): string | undefined {
  const env = getPlaidEnv()
  const legacy = trimEnv(process.env.PLAID_SECRET)
  if (env === "production") {
    return trimEnv(process.env.PLAID_SECRET_PRODUCTION) ?? legacy
  }
  if (env === "development") {
    return trimEnv(process.env.PLAID_SECRET_DEVELOPMENT) ?? legacy
  }
  return trimEnv(process.env.PLAID_SECRET_SANDBOX) ?? legacy
}

/** True when both client id and environment-specific secret are present. */
export function isPlaidConfigured(): boolean {
  return Boolean(getPlaidClientId() && getPlaidSecret())
}

let cachedClient: PlaidApi | undefined
let cachedClientKey = ""

export function getPlaidClient(): PlaidApi {
  const clientId = getPlaidClientId() ?? ""
  const secret = getPlaidSecret() ?? ""
  const basePath = plaidBasePath(getPlaidEnv())
  const cacheKey = `${basePath}\0${clientId}\0${secret}`
  if (cachedClient && cachedClientKey === cacheKey) {
    return cachedClient
  }
  const config = new Configuration({
    basePath,
    baseOptions: {
      headers: {
        "PLAID-CLIENT-ID": clientId,
        "PLAID-SECRET": secret,
      },
    },
  })
  cachedClient = new PlaidApi(config)
  cachedClientKey = cacheKey
  return cachedClient
}

/** Lazily constructed Plaid API client (does not throw when creds are missing). */
export const plaidClient = new Proxy({} as PlaidApi, {
  get(_target, prop) {
    const client = getPlaidClient()
    const value = Reflect.get(client, prop, client)
    return typeof value === "function" ? value.bind(client) : value
  },
})