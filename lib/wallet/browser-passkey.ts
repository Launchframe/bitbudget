import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server"
import { z } from "zod"
import { WalletClientError, walletRequest } from "@/lib/wallet/client-http"

const PRF_INPUT = new TextEncoder().encode("BitBudget/device-share/prf/v1")
const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")!.get!

function bufferLength(value: unknown): number | null {
  try { return arrayBufferByteLength.call(value) as number } catch { return null }
}
export class PasskeyEncryptionError extends WalletClientError {
  constructor(readonly reason: "browser-unavailable" | "not-supported" | "missing-output" | "invalid-output") {
    super("passkey-encryption-unavailable")
  }
}

const grantSchema = z.object({ verified: z.literal(true), grantId: z.string().uuid() })
const registrationGrantSchema = z.object({ verified: z.literal(true), grantId: z.string().uuid().nullable() })
const optionsEnvelope = z.object({ challengeId: z.string().uuid(), options: z.record(z.unknown()) })

export function decodeCredentialBytes(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 24_000) throw new WalletClientError("invalid-credential")
  const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(decoded, character => character.charCodeAt(0))
}

function encode(bytes: ArrayBuffer): string {
  if (bufferLength(bytes) === null) throw new WalletClientError("invalid-credential")
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function extractPrf(credential: PublicKeyCredential): Uint8Array<ArrayBuffer> | null {
  const extensions = credential.getClientExtensionResults() as AuthenticationExtensionsClientOutputs & {
    prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } }
  }
  if (extensions.prf?.enabled === false) throw new PasskeyEncryptionError("not-supported")
  const first = extensions.prf?.results?.first
  if (first === undefined) return null
  if (bufferLength(first) !== 32) throw new PasskeyEncryptionError("invalid-output")
  const result = new Uint8Array(first).slice()
  new Uint8Array(first).fill(0)
  return result
}

export function credentialJson(credential: PublicKeyCredential, registration: boolean) {
  if (credential.type !== "public-key" || encode(credential.rawId) !== credential.id) throw new WalletClientError("invalid-credential")
  const common = { id: credential.id, rawId: credential.id, type: "public-key" as const, clientExtensionResults: {} }
  if (registration) {
    const response = credential.response as AuthenticatorAttestationResponse
    if (bufferLength(response.attestationObject) === null) throw new WalletClientError("invalid-credential")
    return { ...common, response: { clientDataJSON: encode(response.clientDataJSON), attestationObject: encode(response.attestationObject) } }
  }
  const response = credential.response as AuthenticatorAssertionResponse
  if (bufferLength(response.signature) === null || bufferLength(response.authenticatorData) === null) throw new WalletClientError("invalid-credential")
  return { ...common, response: {
    clientDataJSON: encode(response.clientDataJSON), authenticatorData: encode(response.authenticatorData), signature: encode(response.signature),
    ...(response.userHandle ? { userHandle: encode(response.userHandle) } : {}),
  } }
}

function extensions(): AuthenticationExtensionsClientInputs {
  return { prf: { eval: { first: PRF_INPUT.slice().buffer } } } as AuthenticationExtensionsClientInputs
}

export interface PasskeySigningScope { lineage: "sha256d" | "blake2b"; digest: string }
export interface PasskeyArmScope { operation: "arm-passphrase"; digest: string }
export interface PasskeyRegisterScope {
  role?: "platform" | "backup"
  degraded?: boolean
  replace?: boolean
  recover?: boolean
  grantId?: string
  walletId?: string
  passphrase?: string
  attachment?: "platform" | "cross-platform"
  /** Runs after the authenticator returns a PRF secret and before the server stores the credential. */
  beforeVerify?: (credentialId: string, prfOutput: Uint8Array) => Promise<void>
}

function isArmScope(scope: PasskeySigningScope | PasskeyArmScope): scope is PasskeyArmScope {
  return "operation" in scope && scope.operation === "arm-passphrase"
}

/**
 * Run the passkey ceremony and return the PRF output plus a server grant.
 *  - no `walletId`: register (first time) or authenticate for wallet creation
 *  - `walletId`: authenticate to unlock an existing wallet (recovery, resume)
 *  - `walletId` + `sign`: authenticate to co-sign one spend request; the grant
 *    is bound to `sign.digest` so approval covers exactly that transaction.
 */
export async function walletPasskey(network: "signet" | "testnet4" | "regtest", hasCredential: boolean, signal?: AbortSignal, walletId?: string, sign?: PasskeySigningScope | PasskeyArmScope, register?: PasskeyRegisterScope) {
  if (walletId && !hasCredential) throw new WalletClientError("credential-rejected")
  if (sign && register) throw new WalletClientError("invalid-request")
  if (sign && (!walletId || !/^[0-9a-f]{64}$/.test(sign.digest))) throw new WalletClientError("invalid-signing-scope")
  const forceRegister = !walletId && !!register && (register.role === "backup" || register.replace === true || register.recover === true || register.degraded === true || register.attachment === "cross-platform")
  const operation = sign && walletId && isArmScope(sign)
    ? { network, operation: "arm-passphrase" as const, walletId, digest: sign.digest }
    : sign && walletId && !isArmScope(sign)
    ? { network, operation: "sign" as const, walletId, lineage: sign.lineage, digest: sign.digest }
    : walletId ? { network, operation: "unlock" as const, walletId } : { network, operation: "create" as const }
  if (typeof window === "undefined" || !window.isSecureContext || typeof PublicKeyCredential === "undefined" || !navigator.credentials?.create || !navigator.credentials?.get) {
    throw new PasskeyEncryptionError("browser-unavailable")
  }
  let prf: Uint8Array<ArrayBuffer> | null = null
  try {
    if (!hasCredential || forceRegister) {
      const registrationBody = register
        ? {
          network,
          ...(register.role ? { role: register.role } : {}),
          ...(register.degraded ? { degraded: true } : {}),
          ...(register.replace ? { replace: true } : {}),
          ...(register.recover ? { recover: true } : {}),
          ...(register.grantId ? { grantId: register.grantId } : {}),
          ...(register.walletId ? { walletId: register.walletId } : {}),
        }
        : { network }
      const envelope = optionsEnvelope.parse(await walletRequest("/api/wallets/credentials/registration/options", registrationBody, signal))
      const options = envelope.options as unknown as PublicKeyCredentialCreationOptionsJSON
      const credential = await navigator.credentials.create({ publicKey: {
        ...options, challenge: decodeCredentialBytes(options.challenge),
        user: { ...options.user, id: decodeCredentialBytes(options.user.id) },
        excludeCredentials: options.excludeCredentials?.map(item => ({ type: "public-key" as const, id: decodeCredentialBytes(item.id) })),
        authenticatorSelection: { ...options.authenticatorSelection, authenticatorAttachment: register?.attachment === "cross-platform" ? "cross-platform" : "platform", userVerification: "required", residentKey: "required" },
        extensions: extensions(),
      }, signal }) as PublicKeyCredential | null
      if (!credential) throw new WalletClientError("setup-cancelled")
      const prfEnabled = (credential.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: unknown } }).prf
      if (!prfEnabled || (prfEnabled.enabled !== true && !prfEnabled.results)) throw new PasskeyEncryptionError("not-supported")
      prf = extractPrf(credential)
      if (forceRegister && !prf) throw new PasskeyEncryptionError("missing-output")
      if (prf && register?.beforeVerify) await register.beforeVerify(credential.id, prf)
      const verifyBody = {
        network, challengeId: envelope.challengeId, response: credentialJson(credential, true),
        ...(register?.passphrase ? { passphrase: register.passphrase } : {}),
        ...(register?.walletId ? { walletId: register.walletId } : {}),
      }
      const grant = (register?.role === "backup" || register?.replace || register?.recover
        ? registrationGrantSchema
        : grantSchema).parse(await walletRequest("/api/wallets/credentials/registration/verify", verifyBody, signal))
      if (prf) return { credentialId: credential.id, prfOutput: prf, grantId: grant.grantId }
    }
    const envelope = optionsEnvelope.parse(await walletRequest("/api/wallets/credentials/authentication/options", operation, signal))
    const options = envelope.options as unknown as PublicKeyCredentialRequestOptionsJSON
    const credential = await navigator.credentials.get({ publicKey: {
      ...options, challenge: decodeCredentialBytes(options.challenge), userVerification: "required",
      allowCredentials: options.allowCredentials?.map(item => ({ type: "public-key" as const, id: decodeCredentialBytes(item.id) })),
      extensions: extensions(),
    }, signal }) as PublicKeyCredential | null
    if (!credential) throw new WalletClientError("setup-cancelled")
    prf = extractPrf(credential)
    if (!prf) throw new PasskeyEncryptionError("missing-output")
    const grant = grantSchema.parse(await walletRequest("/api/wallets/credentials/authentication/verify", { ...operation, challengeId: envelope.challengeId, response: credentialJson(credential, false) }, signal))
    return { credentialId: credential.id, prfOutput: prf, grantId: grant.grantId }
  } catch (error) {
    prf?.fill(0)
    if (error instanceof WalletClientError) throw error
    if (error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name)) throw new WalletClientError("setup-cancelled")
    throw new WalletClientError("passkey-ceremony-failed")
  }
}
