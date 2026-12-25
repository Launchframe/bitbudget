const FORBIDDEN_PROPERTY_KEYS = new Set([
  "accessToken",
  "refreshToken",
  "passwordHash",
  "encryptedPrivacyKey",
  "privacyKeySalt",
  "encryptedPrivateKey",
  "privateKey",
  "transactionsSyncCursor",
  "recoverySeed",
  "seedPhrase",
  "mnemonic",
  "nsec",
])

/** Bech32-encoded Nostr private keys (nsec1…). */
const NSEC_BECH32_RE = /\bnsec1[0-9a-z]{58}\b/i

function scanExportNode(node: unknown): void {
  if (node === null || typeof node !== "object") {
    return
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      scanExportNode(item)
    }
    return
  }
  for (const [key, value] of Object.entries(node)) {
    if (FORBIDDEN_PROPERTY_KEYS.has(key)) {
      throw new Error(`Recovery export would leak sensitive field marker: ${key}`)
    }
    if (typeof value === "string" && NSEC_BECH32_RE.test(value)) {
      throw new Error("Recovery export would leak sensitive field marker: nsec")
    }
    scanExportNode(value)
  }
}

export function assertRecoveryExportContainsNoSecrets(serialized: string): void {
  let parsed: unknown
  try {
    parsed = JSON.parse(serialized)
  } catch {
    throw new Error("Recovery export payload is not valid JSON")
  }
  scanExportNode(parsed)
}

export function recoveryExportSecretScanPassed(serialized: string): boolean {
  try {
    assertRecoveryExportContainsNoSecrets(serialized)
    return true
  } catch {
    return false
  }
}