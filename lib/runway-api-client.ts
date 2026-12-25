"use client"

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  decryptClientPayload,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import {
  type BtcLoanSecretPayload,
  type PendingBtcSaleSecretPayload,
  runwayPlanSecretsFromValues,
  type RunwayPlanSecretPayload,
} from "@/lib/runway-record-crypto"
import type { RunwayPlanResponse } from "@/lib/runway-ui"

type ApiPlanRow = RunwayPlanResponse & {
  encryptedPayload?: string | null
  encryptionVersion?: number
}

export function hydrateRunwayPlanFromApi(
  row: ApiPlanRow,
  secretKey: Uint8Array | null,
): RunwayPlanResponse {
  if (
    row.encryptionVersion != null &&
    row.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    row.encryptedPayload &&
    secretKey
  ) {
    const secrets = decryptClientPayload<RunwayPlanSecretPayload>(
      row.encryptedPayload,
      secretKey,
    )
    const { encryptedPayload: _e, encryptionVersion: _v, ...publicFields } = row
    void _e
    void _v
    return { ...publicFields, ...secrets }
  }
  return row
}

export function buildEncryptedPlanPutBody(
  plan: RunwayPlanResponse,
  patch: Partial<RunwayPlanResponse>,
  publicKey: Uint8Array,
): Record<string, unknown> {
  const merged = { ...plan, ...patch }
  delete (merged as { createdAt?: string }).createdAt
  delete (merged as { updatedAt?: string }).updatedAt
  delete (merged as { checkupOpenedMonthKey?: string | null }).checkupOpenedMonthKey

  const secrets = runwayPlanSecretsFromValues(merged)
  return {
    ...merged,
    ...secrets,
    encryptedPayload: encryptClientPayload(secrets, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}

export function buildEncryptedLoanWriteBody(
  loan: BtcLoanSecretPayload & { status?: string },
  publicKey: Uint8Array,
): Record<string, unknown> {
  const secrets: BtcLoanSecretPayload = {
    label: loan.label,
    principalUsd: loan.principalUsd,
    aprFraction: loan.aprFraction,
    openedOn: loan.openedOn,
    maturityOn: loan.maturityOn,
    collateralSats: loan.collateralSats,
    lenderSellPriceUsd: loan.lenderSellPriceUsd,
    payoffStyle: loan.payoffStyle,
    maturityBillOverrideUsd: loan.maturityBillOverrideUsd,
  }
  return {
    ...loan,
    encryptedPayload: encryptClientPayload(secrets, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}

export function hydrateLoanFromApi<T extends { encryptionVersion?: number; encryptedPayload?: string | null }>(
  row: T,
  secretKey: Uint8Array | null,
): T {
  if (
    row.encryptionVersion != null &&
    row.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    row.encryptedPayload &&
    secretKey
  ) {
    const secrets = decryptClientPayload<BtcLoanSecretPayload>(row.encryptedPayload, secretKey)
    const { encryptedPayload: _e, encryptionVersion: _v, ...rest } = row as T & {
      encryptedPayload?: string
      encryptionVersion?: number
    }
    void _e
    void _v
    return { ...rest, ...secrets, apr: secrets.aprFraction } as T
  }
  return row
}

export function buildEncryptedSaleWriteBody(
  sale: PendingBtcSaleSecretPayload & { status?: string },
  publicKey: Uint8Array,
): Record<string, unknown> {
  return {
    ...sale,
    encryptedPayload: encryptClientPayload(sale, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}

export function hydrateSaleFromApi<T extends { encryptionVersion?: number; encryptedPayload?: string | null }>(
  row: T,
  secretKey: Uint8Array | null,
): T {
  if (
    row.encryptionVersion != null &&
    row.encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    row.encryptedPayload &&
    secretKey
  ) {
    const secrets = decryptClientPayload<PendingBtcSaleSecretPayload>(
      row.encryptedPayload,
      secretKey,
    )
    const { encryptedPayload: _e, encryptionVersion: _v, ...rest } = row as T & {
      encryptedPayload?: string
      encryptionVersion?: number
    }
    void _e
    void _v
    return { ...rest, ...secrets } as T
  }
  return row
}