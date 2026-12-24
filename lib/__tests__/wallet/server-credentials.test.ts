import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto"
import { isoCBOR } from "@simplewebauthn/server/helpers"
import { verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from "@simplewebauthn/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { registrationOptions, registrationVerify, authenticationOptions, authenticationVerify, type PasskeyRegistration } from "@/lib/wallet/server/credentials"
import { registrationOptionsSchema } from "@/lib/wallet/server/schemas"

const db = vi.hoisted(() => ({
  walletCredential: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  walletChallenge: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  walletGrant: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  walletAccount: { findFirst: vi.fn(), updateMany: vi.fn() },
  walletCosigner: { findFirst: vi.fn(), updateMany: vi.fn() },
}))
vi.mock("@/lib/db", () => ({ prisma: { ...db, $transaction: async (action: (tx: typeof db) => unknown) => action(db) } }))
const origin = "https://wallet.example.test"
const rpId = "wallet.example.test"
const user = "synthetic-user"
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest()
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url")

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WALLET_WEBAUTHN_RP_ID", rpId)
  vi.stubEnv("WALLET_WEBAUTHN_ORIGINS", origin)
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", randomBytes(32).toString("base64"))
  db.walletCredential.findFirst.mockResolvedValue(null)
  db.walletChallenge.create.mockImplementation(async ({ data }) => ({ ...data, id: "challenge-id" }))
  db.walletChallenge.updateMany.mockResolvedValue({ count: 1 })
  db.walletCredential.updateMany.mockResolvedValue({ count: 1 })
  db.walletGrant.create.mockResolvedValue({ id: "grant-id", expiresAt: new Date(Date.now() + 60_000) })
  db.walletCosigner.findFirst.mockResolvedValue({ passphraseLockedUntil: null, passphraseFailCount: 0, passphraseWindowStart: null })
  db.walletCosigner.updateMany.mockResolvedValue({ count: 1 })
})
afterEach(() => vi.unstubAllEnvs())

async function registrationFixture(extra?: PasskeyRegistration) {
  const { options, challengeId } = await registrationOptions(user, "regtest", origin, extra)
  const calls = db.walletChallenge.create.mock.calls
  const challenge = { ...calls[calls.length - 1][0].data, id: challengeId }
  db.walletChallenge.findFirst.mockResolvedValue(challenge)
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const jwk = keys.publicKey.export({ format: "jwk" })
  const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([
    [1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))], [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
  ]))
  const credential = randomBytes(32)
  const length = Buffer.alloc(2)
  length.writeUInt16BE(credential.length)
  const authData = Buffer.concat([hash(rpId), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), length, credential, cose])
  const attestation = isoCBOR.encode(new Map<string, string | Uint8Array | Map<string, never>>([
    ["fmt", "none"], ["attStmt", new Map<string, never>()], ["authData", new Uint8Array(authData)],
  ]))
  expect(cose[0]).toBe(0xa5)
  expect(isoCBOR.decodeFirst<Map<string, unknown>>(attestation).get("authData")).toEqual(new Uint8Array(authData))
  expect(authData.readUInt16BE(53)).toBe(32)
  expect(authData[87]).toBe(0xa5)
  const response: RegistrationResponseJSON = {
    id: base64(credential), rawId: base64(credential), type: "public-key", authenticatorAttachment: "platform",
    clientExtensionResults: { credProps: { rk: true } },
    response: {
      clientDataJSON: base64(Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin, crossOrigin: false }))),
      attestationObject: base64(attestation), transports: ["internal"],
    },
  }
  expect((await verifyRegistrationResponse({ response, expectedChallenge: options.challenge, expectedOrigin: origin, expectedRPID: rpId, requireUserVerification: true })).verified).toBe(true)
  return { keys, response, challengeId, challenge }
}

async function authenticationFixture(walletId: string | null = null) {
  const fixture = await registrationFixture()
  await registrationVerify(user, "regtest", origin, fixture.challengeId, fixture.response)
  const credential = { ...db.walletCredential.create.mock.calls[0][0].data, id: "credential-row", revision: 0 }
  db.walletCredential.findFirst.mockResolvedValue(credential)
  db.walletCredential.findMany.mockResolvedValue([{ credentialId: credential.credentialId }])
  if (walletId) db.walletAccount.findFirst.mockResolvedValue({ id: walletId })
  const { options, challengeId } = await authenticationOptions(user, "regtest", origin, walletId)
  const calls = db.walletChallenge.create.mock.calls
  db.walletChallenge.findFirst.mockResolvedValue({ ...calls[calls.length - 1][0].data, id: challengeId })
  const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin, crossOrigin: false }))
  const counter = Buffer.alloc(4)
  counter.writeUInt32BE(1)
  const authenticator = Buffer.concat([hash(rpId), Buffer.from([0x05]), counter])
  const signature = sign("sha256", Buffer.concat([authenticator, hash(clientData)]), fixture.keys.privateKey)
  const response: AuthenticationResponseJSON = {
    id: credential.credentialId, rawId: credential.credentialId, type: "public-key", authenticatorAttachment: "platform",
    clientExtensionResults: {}, response: { clientDataJSON: base64(clientData), authenticatorData: base64(authenticator), signature: base64(signature), userHandle: credential.userHandle },
  }
  return { ...fixture, response, challengeId, credential }
}

describe("verified wallet WebAuthn ceremonies", () => {
  it("registers a structurally valid attestation and records a scoped one-use creation grant", async () => {
    const { response, challengeId } = await registrationFixture()
    expect(await registrationVerify(user, "regtest", origin, challengeId, response)).toMatchObject({ verified: true, grantId: "grant-id" })
    expect(db.walletCredential.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: user, credentialId: response.id, publicKey: expect.any(Buffer), counter: BigInt(0), rpId }) })
    expect(db.walletGrant.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: user, network: "regtest", operation: "create", walletId: null, lineage: null, digest: null }) }))
    db.walletChallenge.updateMany.mockResolvedValue({ count: 0 })
    await expect(registrationVerify(user, "regtest", origin, challengeId, response)).rejects.toThrow("challenge-rejected")
    expect(db.walletCredential.create).toHaveBeenCalledTimes(1)
  })

  it("verifies a real P-256 assertion signature and advances the credential revision atomically", async () => {
    const { response, challengeId } = await authenticationFixture()
    expect(await authenticationVerify(user, "regtest", origin, challengeId, response)).toMatchObject({ verified: true })
    expect(db.walletCredential.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ userId: user, counter: BigInt(0), revision: 0 }), data: expect.objectContaining({ counter: BigInt(1), revision: { increment: 1 } }) })
  })

  it("binds device-unlock assertions to the wallet without minting another creation grant", async () => {
    const walletId = "wallet-being-unlocked"
    const { response, challengeId } = await authenticationFixture(walletId)
    await authenticationVerify(user, "regtest", origin, challengeId, response, walletId)
    expect(db.walletChallenge.findFirst).toHaveBeenLastCalledWith({ where: expect.objectContaining({ userId: user, walletId, operation: "unlock", network: "regtest" }) })
    expect(db.walletGrant.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ operation: "unlock", walletId }) }))
    db.walletAccount.findFirst.mockResolvedValue(null)
    await expect(authenticationOptions(user, "regtest", origin, "another-wallet")).rejects.toThrow("wallet-not-found")
  })

  it("rejects tampered signatures rather than trusting a credential ID", async () => {
    const { response, challengeId } = await authenticationFixture()
    await expect(authenticationVerify(user, "regtest", origin, challengeId, { ...response, response: { ...response.response, signature: base64(randomBytes(70)) } })).rejects.toThrow("credential-rejected")
    expect(db.walletCredential.updateMany).not.toHaveBeenCalled()
  })

  it("rejects cross-origin ceremonies, expired challenges and missing ownership binding", async () => {
    const { response, challengeId, challenge } = await registrationFixture()
    const data = JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8"))
    await expect(registrationVerify(user, "regtest", origin, challengeId, { ...response, response: { ...response.response, clientDataJSON: base64(Buffer.from(JSON.stringify({ ...data, crossOrigin: true }))) } })).rejects.toThrow("credential-rejected")
    db.walletChallenge.findFirst.mockResolvedValue({ ...challenge, expiresAt: new Date(0) })
    await expect(registrationVerify(user, "regtest", origin, challengeId, response)).rejects.toThrow("credential-rejected")
    db.walletChallenge.findFirst.mockResolvedValue(null)
    await expect(registrationVerify("other-user", "regtest", origin, challengeId, response)).rejects.toThrow("challenge-rejected")
    expect(db.walletChallenge.findFirst).toHaveBeenLastCalledWith({ where: expect.objectContaining({ userId: "other-user", operation: "register", walletId: null, origin, rpId, consumedAt: null }) })
    expect(db.walletCredential.create).not.toHaveBeenCalled()
  })

  it("rejects a wrong user handle and a concurrently changed credential", async () => {
    const { response, challengeId } = await authenticationFixture()
    await expect(authenticationVerify(user, "regtest", origin, challengeId, { ...response, response: { ...response.response, userHandle: "wrong-handle" } })).rejects.toThrow("credential-rejected")
    db.walletCredential.updateMany.mockResolvedValue({ count: 0 })
    await expect(authenticationVerify(user, "regtest", origin, challengeId, response)).rejects.toThrow("credential-rejected")
    expect(db.walletGrant.create).toHaveBeenCalledTimes(1)
  })

  it("rejects a second active platform passkey and a backup that is not unlocked or armed", async () => {
    db.walletCredential.findFirst.mockResolvedValue({ id: "platform" })
    await expect(registrationOptions(user, "regtest", origin)).rejects.toThrow("credential-already-registered")
    const walletId = "11111111-1111-4111-8111-111111111111"
    db.walletCredential.findFirst.mockImplementation(async ({ where }) => where.role === "platform" ? { id: "platform" } : null)
    await expect(registrationOptions(user, "regtest", origin, { role: "backup", walletId })).rejects.toThrow("invalid-request")
    const grantId = "22222222-2222-4222-8222-222222222222"
    db.walletGrant.findFirst.mockResolvedValue({ id: grantId })
    db.walletAccount.findFirst.mockResolvedValue({ cosigner: { encryptionVersion: 1 } })
    await expect(registrationOptions(user, "regtest", origin, { role: "backup", grantId, walletId })).rejects.toThrow("passphrase-required")
    db.walletCredential.findFirst.mockResolvedValue(null)
    await expect(registrationOptions(user, "regtest", origin, { replace: true, grantId, walletId })).rejects.toThrow("registration-required")
  })

  it("records a degraded first passkey without asking for an unlock grant", async () => {
    expect(registrationOptionsSchema.parse({ network: "regtest" })).toMatchObject({ role: "platform", degraded: false, replace: false })
    await registrationOptions(user, "regtest", origin, { degraded: true })
    expect(db.walletChallenge.create).toHaveBeenCalledWith({ data: expect.objectContaining({ payloadHash: "degraded-platform" }) })
    expect(db.walletGrant.findFirst).not.toHaveBeenCalled()
  })

  it("asks authenticators only for passkeys that have not been revoked", async () => {
    await authenticationFixture()
    expect(db.walletCredential.findMany).toHaveBeenCalledWith({ where: expect.objectContaining({ revokedAt: null }), select: { credentialId: true } })
  })

  it("stores a backup passkey without minting a wallet-creation grant", async () => {
    const walletId = "11111111-1111-4111-8111-111111111111"
    const grantId = "22222222-2222-4222-8222-222222222222"
    db.walletCredential.findFirst.mockImplementation(async ({ where }) => where.role === "platform" ? { id: "platform" } : null)
    db.walletGrant.findFirst.mockResolvedValue({ id: grantId })
    db.walletGrant.updateMany.mockResolvedValue({ count: 1 })
    const publicPackage = randomBytes(32)
    const publicPackageHash = hash(publicPackage).toString("hex")
    const { sealShare } = await import("@/lib/wallet/spend-passphrase")
    const { wrapCosignerShare } = await import("@/lib/wallet/server/encryption")
    const sealed = await sealShare(Uint8Array.from([1, 2, 3, 4]), "correct horse", randomBytes(16))
    const encryptedShare = wrapCosignerShare(sealed, { userId: user, walletId, network: "regtest", publicPackageHash, purpose: "share" })
    db.walletAccount.findFirst.mockResolvedValue({ network: "regtest", publicPackage, cosigner: { encryptedShare, encryptionVersion: 2 } })
    const { response, challengeId } = await registrationFixture({ role: "backup", grantId, walletId })
    await expect(registrationVerify(user, "regtest", origin, challengeId, response, { passphrase: "wrong horse", walletId })).rejects.toThrow("passphrase-rejected")
    expect(db.walletCredential.create).not.toHaveBeenCalled()
    const issued = await registrationFixture({ role: "backup", grantId, walletId })
    const result = await registrationVerify(user, "regtest", origin, issued.challengeId, issued.response, { passphrase: "correct horse", walletId })
    expect(result).toMatchObject({ verified: true, grantId: null })
    expect(db.walletCredential.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "backup", degraded: false }) })
    expect(db.walletGrant.create).not.toHaveBeenCalled()
    expect(db.walletGrant.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: grantId, operation: "unlock", walletId, lineage: null, digest: null }),
      data: { consumedAt: expect.any(Date) },
    })
  })

  it("revokes the active platform passkey when it is replaced", async () => {
    const walletId = "11111111-1111-4111-8111-111111111111"
    const grantId = "22222222-2222-4222-8222-222222222222"
    db.walletCredential.findFirst.mockResolvedValue({ id: "platform" })
    db.walletGrant.findFirst.mockResolvedValue({ id: grantId })
    db.walletGrant.updateMany.mockResolvedValue({ count: 1 })
    const { response, challengeId } = await registrationFixture({ replace: true, grantId, walletId })
    const result = await registrationVerify(user, "regtest", origin, challengeId, response, { walletId })
    expect(result).toMatchObject({ verified: true, grantId: null })
    expect(db.walletCredential.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ userId: user, role: "platform", revokedAt: null }),
      data: { revokedAt: expect.any(Date) },
    })
    expect(db.walletCredential.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "platform", degraded: false }) })
    expect(db.walletGrant.create).not.toHaveBeenCalled()
  })

  it("enrolls a recovered device without minting a wallet-creation grant", async () => {
    const walletId = "11111111-1111-4111-8111-111111111111"
    const pendingShare = Buffer.from("pending-share")
    const pendingPublicPackage = Buffer.from("pending-package")
    db.walletAccount.findFirst.mockResolvedValue({ id: walletId, publicPackage: Buffer.from("current-package") })
    db.walletAccount.updateMany.mockResolvedValue({ count: 1 })
    db.walletCosigner.findFirst.mockResolvedValue({
      pendingShare, pendingPublicPackage,
      repairExpiresAt: new Date(Date.now() + 60_000),
      repairShareCVerifiedAt: new Date(),
    })
    db.walletCosigner.updateMany.mockResolvedValue({ count: 1 })
    const { response, challengeId } = await registrationFixture({ recover: true, walletId })
    const result = await registrationVerify(user, "regtest", origin, challengeId, response, { walletId })
    expect(result).toMatchObject({ verified: true, grantId: null })
    expect(db.walletChallenge.create).toHaveBeenCalledWith({ data: expect.objectContaining({ payloadHash: `recover:${walletId}` }) })
    expect(db.walletGrant.create).not.toHaveBeenCalled()
    expect(db.walletCredential.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "platform", degraded: false }) })
    expect(db.walletCosigner.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ walletId, pendingShare }),
      data: expect.objectContaining({ encryptedShare: pendingShare, pendingShare: null, pendingPublicPackage: null }),
    })
  })
})
