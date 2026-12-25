/** Max plaintext length for user-visible label fields (payee alias, envelope name, etc.). */
export const PLAINTEXT_LABEL_MAX_LEN = 200

/** Max stored ciphertext length for sealed String columns. */
export const SEALED_LABEL_MAX_LEN = 2048

export function assertPlaintextLabelLength(plaintext: string, field: string): void {
  const len = plaintext.trim().length
  if (len > PLAINTEXT_LABEL_MAX_LEN) {
    throw new Error(`${field} must be at most ${PLAINTEXT_LABEL_MAX_LEN} characters`)
  }
}

export function assertSealedFieldLength(value: string, field: string): void {
  if (value.length > SEALED_LABEL_MAX_LEN) {
    throw new Error(`${field} ciphertext is too long`)
  }
}