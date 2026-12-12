import { describe, expect, it } from "vitest"
import { openWrappedShare, resealDeviceShares } from "@/lib/wallet/backup-passkey"
import { wrapDeviceShare, type ShareCustodyContext } from "@/lib/wallet/client-custody"

const context: ShareCustodyContext = {
  accountId: "account-one", walletId: "wallet-one", participantId: "participant-one", role: "A",
  network: "signet", shareFormat: "frost-secp256k1-v1", groupPublicKeyHex: "02" + "ab".repeat(32),
  publicPackageHex: "1234567890abcdef", policy: { threshold: 2, participants: 3 },
  derivationContext: "public-derivation-context-v1",
}

describe("backup passkey share seal", () => {
  it("seals share A for both passkeys and still unwraps a passkey-only envelope", async () => {
    const share = Uint8Array.from([4, 19, 91, 28])
    const platform = { credentialId: "platform-credential", prfOutput: new Uint8Array(32).fill(7) }
    const backup = { credentialId: "backup-credential", prfOutput: new Uint8Array(32).fill(8) }
    const sealed = await resealDeviceShares({ share, passphrase: "correct horse", context, platform, backup })
    expect(sealed.deviceShare.passphraseSealed).toBe(true)
    expect(sealed.backupDeviceShare.credentialId).toBe("backup-credential")
    const opened = await openWrappedShare({
      envelope: sealed.backupDeviceShare, credentialId: backup.credentialId, prfOutput: backup.prfOutput, passphrase: "correct horse",
    })
    expect(opened).toEqual(share)
    await expect(openWrappedShare({
      envelope: sealed.deviceShare, credentialId: platform.credentialId, prfOutput: platform.prfOutput, passphrase: "wrong horse",
    })).rejects.toThrow("passphrase-rejected")
    const raw = await wrapDeviceShare({ share, context, credentialId: platform.credentialId, prfOutput: platform.prfOutput })
    expect(raw.passphraseSealed).toBeUndefined()
    expect(await openWrappedShare({ envelope: raw, credentialId: platform.credentialId, prfOutput: platform.prfOutput })).toEqual(share)
  })
})