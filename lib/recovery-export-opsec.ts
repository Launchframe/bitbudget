/** Substrings that must never appear in a recovery export JSON payload. */
export const FORBIDDEN_EXPORT_SECRET_MARKERS = [
  "accessToken",
  "refreshToken",
  "passwordHash",
  "encryptedPrivacyKey",
  "privacyKeySalt",
  '"privateKey"',
  "recoverySeed",
  "nsec",
] as const

export function assertRecoveryExportContainsNoSecrets(serialized: string): void {
  for (const marker of FORBIDDEN_EXPORT_SECRET_MARKERS) {
    if (serialized.includes(marker)) {
      throw new Error(`Recovery export would leak sensitive field marker: ${marker}`)
    }
  }
}

export function recoveryExportSecretScanPassed(serialized: string): boolean {
  try {
    assertRecoveryExportContainsNoSecrets(serialized)
    return true
  } catch {
    return false
  }
}