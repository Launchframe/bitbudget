/** Thrown when sensitive server-side fields cannot be encrypted for a user. */
export class ServerEncryptionRequiredError extends Error {
  readonly code = "SERVER_ENCRYPTION_REQUIRED"

  constructor(message = "Encryption is not configured for this account") {
    super(message)
    this.name = "ServerEncryptionRequiredError"
  }
}