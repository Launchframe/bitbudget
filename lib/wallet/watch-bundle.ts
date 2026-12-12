import { z } from "zod"

/**
 * The watch bundle is the encrypted budget-routing record for one custody
 * wallet. `encryptField` produces `iv:ciphertext`; the server stores that
 * string and a revision, and never decrypts it. `lastSyncAt` stays on the
 * device — it describes this browser's last scan, not the wallet.
 */

export const WATCH_BUNDLE_VERSION = 1
/** 12-byte IV plus a GCM payload. Caps the row well under the wallet body limit. */
export const watchBundleCiphertextSchema = z.string().regex(/^[0-9a-f]{24}:[0-9a-f]{32,8000}$/)

export const watchBundleReadSchema = z.object({
  revision: z.number().int().nonnegative(),
  ciphertext: watchBundleCiphertextSchema.nullable(),
  conflict: z.boolean(),
}).strict()

export const watchBundleWriteSchema = z.object({
  ciphertext: watchBundleCiphertextSchema,
  expectedRevision: z.number().int().nonnegative().max(1_000_000),
}).strict()

/** Routing fields only. The device-local last-sync time must not ride along. */
export function packWatchBundle(settings: {
  defaultEnvelopeId: string | null
  receiveMode: string
  explorerBaseUrl: string
  gapLimit: number
}): string {
  return JSON.stringify({
    version: WATCH_BUNDLE_VERSION,
    settings: {
      defaultEnvelopeId: settings.defaultEnvelopeId,
      receiveMode: settings.receiveMode,
      explorerBaseUrl: settings.explorerBaseUrl,
      gapLimit: settings.gapLimit,
    },
  })
}
