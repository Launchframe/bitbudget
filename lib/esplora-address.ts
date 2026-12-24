/**
 * Client-only Esplora address lookup. The address is requested from the
 * browser. No BitBudget route accepts it.
 */

export const DEFAULT_ESPLORA_BASE = "https://mempool.space/api"

const ALLOWED_ESPLORA_HOSTS = new Set(["mempool.space"])

/** Mainnet txid hex (64 chars). Rejects storage-poisoning keys like `__proto__`. */
const BITCOIN_TXID_RE = /^[0-9a-f]{64}$/i

export function isValidBitcoinTxid(txid: string): boolean {
  return BITCOIN_TXID_RE.test(txid.trim())
}

/**
 * Esplora base URL for browser lookups. Production allows mempool.space only;
 * tests may use localhost or `*.test` hosts.
 */
export function resolveEsploraBaseUrl(baseUrl?: string): string {
  const base = (baseUrl ?? DEFAULT_ESPLORA_BASE).replace(/\/$/, "")
  const defaultBase = DEFAULT_ESPLORA_BASE.replace(/\/$/, "")
  if (base === defaultBase) return base

  let parsed: URL
  try {
    parsed = new URL(base.includes("://") ? base : `https://${base}`)
  } catch {
    throw new Error("Invalid Esplora base URL")
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Invalid Esplora base URL")
  }
  const host = parsed.hostname.toLowerCase()
  const testHost =
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true" ||
    typeof process.env.VITEST_WORKER_ID === "string"
  if (testHost && (host === "localhost" || host.endsWith(".test"))) {
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/$/, "")}`
  }
  if (!ALLOWED_ESPLORA_HOSTS.has(host)) {
    throw new Error("Esplora base URL not allowed")
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/$/, "")}`
}

const BASE58_ADDRESS = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/
const BECH32_ADDRESS = /^bc1[02-9ac-hj-np-z]{11,87}$/i

/** Bech32 is case-insensitive. Base58 addresses keep their original case. */
export function canonicalBitcoinAddress(value: string): string {
  const trimmed = value.trim()
  return trimmed.toLowerCase().startsWith("bc1") ? trimmed.toLowerCase() : trimmed
}

export function addressWatchError(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return "Enter an address."
  if (/\s/.test(trimmed)) {
    return "Paste one address. A seed is not accepted."
  }
  if (/^(xprv|yprv|zprv|tprv|uprv|vprv|xpub|ypub|zpub)/i.test(trimmed)) {
    return "Paste one address. A key is not accepted."
  }
  if (/^[5KL]/.test(trimmed) && trimmed.length >= 51 && trimmed.length <= 52) {
    return "Paste one address. A key is not accepted."
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return "Paste one address. A key is not accepted."
  }
  if (!BASE58_ADDRESS.test(trimmed) && !BECH32_ADDRESS.test(trimmed)) {
    return "That doesn't look like a bitcoin address."
  }
  return null
}

/**
 * What to show for a watched address. A row saved before a successful lookup
 * has no timestamp and must not read as a real zero balance.
 */
export function addressWatchAmountLabel(
  watch: { confirmedSats: number; updatedAt: string | null },
  checking: boolean,
  formatBalance: (sats: number) => string,
): string {
  const checked = typeof watch.updatedAt === "string" && watch.updatedAt.length > 0
  if (!checked && checking) return "Checking…"
  if (!checked) return "Not checked yet"
  return formatBalance(watch.confirmedSats)
}

/** One confirmed movement on an address. Positive nets were received. */
export interface AddressChainMovement {
  txid: string
  time: number | null
  netSats: number
}

/**
 * Confirmed activity for an address from an Esplora `/address/:addr/txs` body.
 * Unconfirmed rows are skipped. A row that does not move this address is skipped.
 * Bech32 matches either case. Base58 must match exactly. Newest confirmed rows
 * come first. This is history only: it is not income and not spending.
 */
export function chainMovementsFromEsploraTxs(
  address: string,
  body: unknown,
): AddressChainMovement[] {
  if (!Array.isArray(body)) return []
  const want = canonicalBitcoinAddress(address)
  const rows: AddressChainMovement[] = []
  for (const tx of body) {
    if (!tx || typeof tx !== "object") continue
    const record = tx as {
      txid?: unknown
      status?: { confirmed?: unknown; block_time?: unknown }
      vin?: unknown
      vout?: unknown
    }
    if (typeof record.txid !== "string" || !record.txid) continue
    if (record.status?.confirmed !== true) continue
    const blockTime = record.status.block_time
    const time = typeof blockTime === "number" && Number.isFinite(blockTime) ? blockTime : null
    let received = 0
    let spent = 0
    if (Array.isArray(record.vout)) {
      for (const out of record.vout) {
        if (outputAddress(out) === want) received += outputSats(out)
      }
    }
    if (Array.isArray(record.vin)) {
      for (const input of record.vin) {
        const prevout =
          input && typeof input === "object"
            ? (input as { prevout?: unknown }).prevout
            : null
        if (outputAddress(prevout) === want) spent += outputSats(prevout)
      }
    }
    const netSats = Math.round(received - spent)
    if (netSats === 0) continue
    rows.push({ txid: record.txid, time, netSats })
  }
  rows.sort((a, b) => (b.time ?? -1) - (a.time ?? -1))
  return rows
}

function outputAddress(out: unknown): string | null {
  if (!out || typeof out !== "object") return null
  const address = (out as { scriptpubkey_address?: unknown }).scriptpubkey_address
  return typeof address === "string" ? canonicalBitcoinAddress(address) : null
}

function outputSats(out: unknown): number {
  if (!out || typeof out !== "object") return 0
  const value = (out as { value?: unknown }).value
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return value
}

/** Whether an address has ever appeared on-chain (receive or spend). */
export function addressUsedFromEsploraBody(body: unknown): boolean | null {
  if (!body || typeof body !== "object") return null
  const chain = (body as { chain_stats?: unknown }).chain_stats
  if (!chain || typeof chain !== "object") return null
  const funded = (chain as { funded_txo_count?: unknown }).funded_txo_count
  const spent = (chain as { spent_txo_count?: unknown }).spent_txo_count
  if (typeof funded !== "number" || typeof spent !== "number") return null
  if (!Number.isFinite(funded) || !Number.isFinite(spent) || funded < 0 || spent < 0) return null
  return funded > 0 || spent > 0
}

/** Confirmed sats from an Esplora `/address/:addr` body. Mempool outs are ignored. */
export function confirmedSatsFromEsploraBody(body: unknown): number | null {
  if (!body || typeof body !== "object") return null
  const chain = (body as { chain_stats?: unknown }).chain_stats
  if (!chain || typeof chain !== "object") return null
  const funded = (chain as { funded_txo_sum?: unknown }).funded_txo_sum
  const spent = (chain as { spent_txo_sum?: unknown }).spent_txo_sum
  if (typeof funded !== "number" || typeof spent !== "number") return null
  if (!Number.isSafeInteger(funded) || !Number.isSafeInteger(spent)) return null
  if (funded < 0 || spent < 0) return null
  const delta = funded - spent
  if (!Number.isSafeInteger(delta)) return null
  return Math.max(0, delta)
}

function reportedEsploraAddress(body: unknown): string | null {
  if (!body || typeof body !== "object") return null
  const reported = (body as { address?: unknown }).address
  return typeof reported === "string" && reported.trim() ? reported : null
}

async function fetchEsploraAddressBody(
  address: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string },
): Promise<unknown> {
  const fetchFn = init?.fetchFn ?? fetch
  const base = resolveEsploraBaseUrl(init?.baseUrl)
  const lookup = canonicalBitcoinAddress(address)
  const response = await fetchFn(`${base}/address/${encodeURIComponent(lookup)}`, {
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  })
  if (!response.ok) {
    throw new Error("Address lookup failed")
  }
  const body: unknown = await response.json()
  const reported = reportedEsploraAddress(body)
  // A mismatched body must not credit a different address's balance.
  if (reported == null || canonicalBitcoinAddress(reported) !== lookup) {
    throw new Error("Address lookup failed")
  }
  return body
}

export async function fetchAddressUsed(
  address: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string },
): Promise<boolean> {
  const body = await fetchEsploraAddressBody(address, init)
  const used = addressUsedFromEsploraBody(body)
  if (used == null) throw new Error("Address lookup failed")
  return used
}

export async function fetchAddressConfirmedSats(
  address: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string },
): Promise<number> {
  const body = await fetchEsploraAddressBody(address, init)
  const sats = confirmedSatsFromEsploraBody(body)
  if (sats == null) throw new Error("Address lookup failed")
  return sats
}

/** Recent confirmed movements. The address is requested from the browser only. */
export async function fetchAddressChainMovements(
  address: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string },
): Promise<AddressChainMovement[]> {
  const fetchFn = init?.fetchFn ?? fetch
  const base = resolveEsploraBaseUrl(init?.baseUrl)
  const lookup = canonicalBitcoinAddress(address)
  const response = await fetchFn(`${base}/address/${encodeURIComponent(lookup)}/txs`, {
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  })
  if (!response.ok) {
    throw new Error("Address activity lookup failed")
  }
  const body: unknown = await response.json()
  if (!Array.isArray(body)) {
    throw new Error("Address activity lookup failed")
  }
  return chainMovementsFromEsploraTxs(lookup, body)
}
