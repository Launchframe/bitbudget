export type PayeeAliasSaveErrorCode = "privacy_key_required" | "encryption_failed"

export class PayeeAliasSaveError extends Error {
  readonly code: PayeeAliasSaveErrorCode

  constructor(code: PayeeAliasSaveErrorCode) {
    const message =
      code === "privacy_key_required"
        ? "Unlock your data to save payee mappings."
        : "Could not encrypt payee mapping."
    super(message)
    this.name = "PayeeAliasSaveError"
    this.code = code
  }
}

export function isPayeeAliasSaveError(error: unknown): error is PayeeAliasSaveError {
  return error instanceof PayeeAliasSaveError
}

export type ShortcutSaveErrorCode = "privacy_key_required" | "encryption_failed" | "empty_payee"

export class ShortcutSaveError extends Error {
  readonly code: ShortcutSaveErrorCode

  constructor(code: ShortcutSaveErrorCode) {
    const messages: Record<ShortcutSaveErrorCode, string> = {
      privacy_key_required: "Unlock your data to save this shortcut.",
      encryption_failed: "Could not encrypt shortcut.",
      empty_payee: "Payee is required for a shortcut.",
    }
    super(messages[code])
    this.name = "ShortcutSaveError"
    this.code = code
  }
}

export function isShortcutSaveError(error: unknown): error is ShortcutSaveError {
  return error instanceof ShortcutSaveError
}