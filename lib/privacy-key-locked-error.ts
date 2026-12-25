export class PrivacyKeyLockedError extends Error {
  constructor(message = "Unlock your privacy key to save encrypted data") {
    super(message)
    this.name = "PrivacyKeyLockedError"
  }
}