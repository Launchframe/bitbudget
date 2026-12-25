/**
 * Validators & parsers for the Runway pending-sale API (slice B6).
 */

import { coerceDecimal12_2Input } from "@/lib/decimal-validation"
import { validateSats, type ParseResult } from "@/lib/btc-loan"
import type { PendingSaleStatus } from "@/lib/runway-refill"
import { bodyUsesClientEncryption } from "@/lib/client-encrypted-payload"

export const PENDING_SALE_STATUSES: readonly PendingSaleStatus[] = [
  "sent",
  "cash_on_the_way",
  "linked",
  "cancelled",
]

const PATCHABLE_STATUSES: readonly PendingSaleStatus[] = [
  "cash_on_the_way",
  "linked",
  "cancelled",
]

export interface PendingSaleCreateInput {
  sats: number
  markPriceUsd: number
}

export interface PendingSaleUpdateInput {
  status?: PendingSaleStatus
  proceedsUsd?: number | null
  linkedTransactionId?: string | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function validateStatus(value: unknown): ParseResult<PendingSaleStatus> {
  if (
    value === "sent" ||
    value === "cash_on_the_way" ||
    value === "linked" ||
    value === "cancelled"
  ) {
    return { ok: true, value }
  }
  return {
    ok: false,
    error: "Status must be one of: sent, cash_on_the_way, linked, cancelled",
  }
}

export function parsePendingSaleCreateStatus(raw: unknown): ParseResult<PendingSaleStatus> {
  if (!isPlainObject(raw) || !("status" in raw) || raw.status == null) {
    return { ok: true, value: "sent" }
  }
  const r = validateStatus(raw.status)
  if (!r.ok) return r
  if (r.value !== "sent") {
    return { ok: false, error: "A new sale must start with status sent" }
  }
  return r
}

export function parsePendingSaleCreateBody(
  raw: unknown,
): ParseResult<PendingSaleCreateInput> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "Expected a JSON object" }
  }

  if (bodyUsesClientEncryption(raw)) {
    const statusCheck = parsePendingSaleCreateStatus(raw)
    if (!statusCheck.ok) return statusCheck
    return { ok: true, value: { sats: 0, markPriceUsd: 0 } }
  }

  const statusCheck = parsePendingSaleCreateStatus(raw)
  if (!statusCheck.ok) return statusCheck

  const sats = validateSats(raw.sats, "Sats")
  if (!sats.ok) return sats
  if (sats.value <= 0) {
    return { ok: false, error: "A sale must move at least some bitcoin" }
  }

  const markPriceUsd = coerceDecimal12_2Input(raw.markPriceUsd, "Mark price")
  if (!markPriceUsd.ok) return markPriceUsd
  if (markPriceUsd.value <= 0) {
    return { ok: false, error: "Mark price must be greater than zero" }
  }

  return { ok: true, value: { sats: sats.value, markPriceUsd: markPriceUsd.value } }
}

export function parsePendingSaleUpdateBody(
  raw: unknown,
): ParseResult<PendingSaleUpdateInput> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "Expected a JSON object" }
  }

  const encrypted = bodyUsesClientEncryption(raw)
  const out: PendingSaleUpdateInput = {}

  if ("status" in raw) {
    const r = validateStatus(raw.status)
    if (!r.ok) return r
    if (!PATCHABLE_STATUSES.includes(r.value)) {
      return {
        ok: false,
        error: "A sale can only move to cash_on_the_way, linked, or cancelled",
      }
    }
    out.status = r.value
  }

  if (!encrypted) {
    if ("proceedsUsd" in raw) {
      if (raw.proceedsUsd == null) {
        out.proceedsUsd = null
      } else {
        const r = coerceDecimal12_2Input(raw.proceedsUsd, "Proceeds")
        if (!r.ok) return r
        out.proceedsUsd = r.value
      }
    }

    if ("linkedTransactionId" in raw) {
      if (raw.linkedTransactionId == null) {
        out.linkedTransactionId = null
      } else if (typeof raw.linkedTransactionId === "string") {
        const trimmed = raw.linkedTransactionId.trim()
        out.linkedTransactionId = trimmed === "" ? null : trimmed
      } else {
        return { ok: false, error: "Linked transaction id must be a string" }
      }
    }
  }

  if (Object.keys(out).length === 0 && !encrypted) {
    return { ok: false, error: "No updatable fields were provided" }
  }

  if (!encrypted) {
    if (out.proceedsUsd != null && out.proceedsUsd <= 0) {
      return { ok: false, error: "Proceeds must be greater than zero" }
    }
    if (out.status === "cash_on_the_way" && out.proceedsUsd == null) {
      return {
        ok: false,
        error: "Recording cash on the way needs the proceeds amount",
      }
    }
  }

  return { ok: true, value: out }
}

const SALE_TRANSITIONS: Record<PendingSaleStatus, readonly PendingSaleStatus[]> = {
  sent: ["cash_on_the_way", "cancelled"],
  cash_on_the_way: ["linked", "cancelled"],
  linked: [],
  cancelled: [],
}

function isPendingSaleStatus(value: string): value is PendingSaleStatus {
  return (
    value === "sent" ||
    value === "cash_on_the_way" ||
    value === "linked" ||
    value === "cancelled"
  )
}

export function pendingSaleUpdateError(
  current: { status: string; proceedsUsd: number | null },
  update: PendingSaleUpdateInput,
  opts?: { encrypted?: boolean },
): string | null {
  if (!isPendingSaleStatus(current.status)) {
    return "That sale can't be updated."
  }

  const nextStatus = update.status ?? current.status
  if (update.status !== undefined && update.status !== current.status) {
    if (!SALE_TRANSITIONS[current.status].includes(update.status)) {
      return "That sale can't move to that step from where it is."
    }
  }

  if (opts?.encrypted) {
    return null
  }

  const nextProceeds =
    update.proceedsUsd !== undefined ? update.proceedsUsd : current.proceedsUsd
  if (nextStatus === "cash_on_the_way" && !(nextProceeds != null && nextProceeds > 0)) {
    return "Recording cash on the way needs the proceeds amount."
  }

  return null
}