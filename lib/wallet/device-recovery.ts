import { bytesToHex, hexToBytes } from "@/lib/wallet/public-data-tools"
import { parseRecoveryPackage, decryptRecoveryPackage, createRecoveryPackage, serializeRecoveryPackage } from "@/lib/wallet/recovery-package"
import { walletPublicContext, wrapDeviceShare, type ShareCustodyContext } from "@/lib/wallet/client-custody"
import { walletPasskey } from "@/lib/wallet/browser-passkey"
import { WalletClientError, walletRequest } from "@/lib/wallet/client-http"
import { openWalletCustodyStore } from "@/lib/wallet/wallet-idb"
import type { WalletTestNetwork } from "@/lib/wallet/server/config"

interface RepairShare {
  export_secret_share(): Uint8Array
  public_package(): Uint8Array
  output_key(): Uint8Array
}
interface RefreshRound {
  package(): Uint8Array
  advance(one: number, packageOne: Uint8Array, two: number, packageTwo: Uint8Array): {
    take_message(id: number): Uint8Array
    finish(share: Uint8Array, publicPackage: Uint8Array, one: number, packageOne: Uint8Array, two: number, packageTwo: Uint8Array): RepairShare
  }
}
/** The browser WASM surface this flow needs. Tests pass a fake; the app passes the built package. */
export interface DeviceRecoveryCore {
  WasmRepairHelper: new (id: number, share: Uint8Array, publicPackage: Uint8Array) => {
    delta_for(peer: number): Uint8Array
    sigma(peer: number, delta: Uint8Array): Uint8Array
  }
  repair_share_a(publicPackage: Uint8Array, sigmaB: Uint8Array, sigmaC: Uint8Array): RepairShare
  WasmRefreshRound1: new (id: number) => RefreshRound
}

/**
 * Enroll this browser with the recovery file. The group key stays the same.
 * The old device passkey stops working when the new one is saved.
 */
export async function enrollRecoveredDevice(input: {
  userId: string
  walletId: string
  fileText: string
  recoveryPassword: string
  passphrase?: string
  network: WalletTestNetwork
  core: DeviceRecoveryCore
  signal?: AbortSignal
}): Promise<{ walletId: string; recoveryFile: string }> {
  const parsed = parseRecoveryPackage(JSON.parse(input.fileText) as unknown)
  const opened = await decryptRecoveryPackage({
    envelope: parsed, expectedContext: parsed.context, password: input.recoveryPassword,
  })
  if (opened.context.role !== "C" || opened.context.participantId !== "3" || opened.context.walletId !== input.walletId || opened.context.accountId !== input.userId || opened.context.network !== input.network) {
    throw new WalletClientError("wallet-not-found")
  }
  const publicPackage = hexToBytes(opened.context.publicPackageHex)
  const helper = new input.core.WasmRepairHelper(3, opened.share, publicPackage)
  const delta = helper.delta_for(2)
  const refreshA = new input.core.WasmRefreshRound1(1)
  const refreshC = new input.core.WasmRefreshRound1(3)
  const packageA = refreshA.package()
  const packageC = refreshC.package()
  const started = await walletRequest(
    `/api/wallets/${opened.context.walletId}/repair/begin`, {
      deltaFromCHex: bytesToHex(delta), refreshFromAHex: bytesToHex(packageA), refreshFromCHex: bytesToHex(packageC),
      ...(input.passphrase ? { passphrase: input.passphrase } : {}),
    },
  )
  const startedBody = started as { deltaForCHex?: unknown; sigmaBHex?: unknown; refreshFromBHex?: unknown }
  if (typeof startedBody.deltaForCHex !== "string" || typeof startedBody.sigmaBHex !== "string" || typeof startedBody.refreshFromBHex !== "string") {
    throw new WalletClientError("wallet-service-unavailable")
  }
  const sigmaC = helper.sigma(2, hexToBytes(startedBody.deltaForCHex))
  const repaired = input.core.repair_share_a(publicPackage, hexToBytes(startedBody.sigmaBHex), sigmaC)
  if (bytesToHex(repaired.output_key()) !== opened.context.groupPublicKeyHex) throw new WalletClientError("group-key-changed")
  const fromB = hexToBytes(startedBody.refreshFromBHex)
  const roundA = refreshA.advance(2, fromB, 3, packageC)
  const roundC = refreshC.advance(1, packageA, 2, fromB)
  const finished = await walletRequest(
    `/api/wallets/${opened.context.walletId}/repair/finish`, {
      round2FromAHex: bytesToHex(roundA.take_message(2)), round2FromCHex: bytesToHex(roundC.take_message(2)),
      ...(input.passphrase ? { passphrase: input.passphrase } : {}),
    },
  )
  const finishedBody = finished as { refreshToAHex?: unknown; refreshToCHex?: unknown }
  if (typeof finishedBody.refreshToAHex !== "string" || typeof finishedBody.refreshToCHex !== "string") {
    throw new WalletClientError("wallet-service-unavailable")
  }
  const nextA = roundA.finish(repaired.export_secret_share(), publicPackage, 2, hexToBytes(finishedBody.refreshToAHex), 3, roundC.take_message(1))
  const nextC = roundC.finish(opened.share, publicPackage, 1, roundA.take_message(3), 2, hexToBytes(finishedBody.refreshToCHex))
  if (bytesToHex(nextA.output_key()) !== opened.context.groupPublicKeyHex) throw new WalletClientError("group-key-changed")
  const nextPublic = bytesToHex(nextA.public_package())
  const contextA: ShareCustodyContext = { ...opened.context, participantId: "1", role: "A", publicPackageHex: nextPublic }
  const contextC: ShareCustodyContext = { ...opened.context, publicPackageHex: nextPublic }
  const secretA = nextA.export_secret_share()
  const secretC = nextC.export_secret_share()
  const recovery = await createRecoveryPackage({
    share: secretC, context: contextC, password: input.recoveryPassword, derivationSeed: opened.derivationSeed,
  })
  secretC.fill(0)
  opened.share.fill(0)
  opened.derivationSeed?.fill(0)
  let wrapped: Awaited<ReturnType<typeof wrapDeviceShare>> | null = null
  let wrotePending = false
  const passkey = await walletPasskey(input.network, true, input.signal, undefined, undefined, {
    recover: true, walletId: opened.context.walletId, attachment: "platform",
    beforeVerify: async (credentialId, prfOutput) => {
      wrapped = await wrapDeviceShare({ share: secretA, context: contextA, credentialId, prfOutput })
      const store = await openWalletCustodyStore(input.userId)
      try {
        const current = await store.getWallet(opened.context.walletId)
        if (!current) return
        await store.replaceEnvelopes(opened.context.walletId, current.revision, { ...current.envelopes, pendingDeviceShare: wrapped })
        wrotePending = true
      } finally { store.close() }
    },
  })
  secretA.fill(0)
  if (!wrapped) throw new WalletClientError("passkey-encryption-unavailable")
  if (passkey.grantId !== null) throw new WalletClientError("grant-rejected")
  const store = await openWalletCustodyStore(input.userId)
  try {
    if (wrotePending) {
      const current = await store.getWallet(opened.context.walletId)
      if (!current?.envelopes.pendingDeviceShare) throw new WalletClientError("wallet-state-changed")
      await store.replaceEnvelopes(opened.context.walletId, current.revision, {
        ...current.envelopes, deviceShare: current.envelopes.pendingDeviceShare, pendingDeviceShare: null,
      })
    } else {
      await store.createWallet({
        context: walletPublicContext(contextA),
        envelopes: { deviceShare: wrapped, recoveryShare: null, optionalDeviceExport: null, backupDeviceShare: null, pendingDeviceShare: null },
      })
    }
  } finally { store.close() }
  return { walletId: opened.context.walletId, recoveryFile: serializeRecoveryPackage(recovery) }
}
