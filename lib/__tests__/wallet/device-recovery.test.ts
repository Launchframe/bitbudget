import { beforeEach, describe, expect, it, vi } from "vitest"
import { hexToBytes } from "@/lib/wallet/public-data-tools"

const events: string[] = []
const walletId = "11111111-1111-4111-8111-111111111111"
const group = "ab".repeat(32)
const context = {
  accountId: "owner", walletId, network: "regtest" as const, shareFormat: "frost-secp256k1-tr-v3",
  groupPublicKeyHex: group, publicPackageHex: "cd".repeat(32), participantId: "3", role: "C" as const,
  policy: { threshold: 2 as const, participants: 3 as const }, derivationContext: "bitbudget-wallet-v1",
}

vi.mock("@/lib/wallet/recovery-package", () => ({
  parseRecoveryPackage: () => ({ context }),
  decryptRecoveryPackage: async () => ({ context, share: new Uint8Array(32), derivationSeed: new Uint8Array(32) }),
  createRecoveryPackage: async () => ({ version: 2 }),
  serializeRecoveryPackage: () => "{\"saved\":true}",
}))
vi.mock("@/lib/wallet/client-custody", () => ({
  wrapDeviceShare: async () => ({ kind: "device-share" }),
}))
vi.mock("@/lib/wallet/client-http", () => ({
  WalletClientError: class WalletClientError extends Error { constructor(code: string) { super(code) } },
  walletRequest: vi.fn(async (path: string) => {
    events.push(`request:${path}`)
    if (path.endsWith("/repair/challenge")) return { challengeId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", challengeHex: "11".repeat(32) }
    if (path.endsWith("/repair/prove-share-c")) return { shareCGrantId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }
    if (path.endsWith("/repair/begin")) return { deltaForCHex: "aa", refreshFromBHex: "cc" }
    if (path.endsWith("/repair/sigma")) return { sigmaBHex: "bb" }
    if (path.endsWith("/repair/finish")) return { refreshToAHex: "dd", refreshToCHex: "ee" }
    throw new Error(path)
  }),
}))
vi.mock("@/lib/wallet/browser-passkey", () => ({
  walletPasskey: vi.fn(async (_network: string, _has: boolean, _signal: unknown, _wallet: unknown, _sign: unknown, register: { beforeVerify: (id: string, prf: Uint8Array) => Promise<void> }) => {
    await register.beforeVerify("new-credential", new Uint8Array(32))
    events.push("verify")
    return { credentialId: "new-credential", prfOutput: new Uint8Array(32), grantId: null }
  }),
}))
vi.mock("@/lib/wallet/wallet-idb", () => ({
  openWalletCustodyStore: async () => ({
    getWallet: async () => ({ revision: 2, envelopes: { deviceShare: null, backupDeviceShare: null, pendingDeviceShare: { kind: "device-share" }, recoveryPackage: null } }),
    replaceEnvelopes: async () => { events.push("idb") },
    createWallet: async () => { events.push("create") },
    close() {},
  }),
}))

function share() {
  return {
    export_secret_share: () => new Uint8Array(32),
    public_package: () => new Uint8Array([3]),
    output_key: () => hexToBytes(group),
  }
}

describe("device recovery order", () => {
  beforeEach(() => { events.length = 0 })

  it("writes the new device envelope before the server stores the passkey", async () => {
    const { enrollRecoveredDevice } = await import("@/lib/wallet/device-recovery")
    const core = {
      WasmRepairHelper: class { delta_for() { return new Uint8Array([1]) } sigma() { return new Uint8Array([2]) } },
      repair_share_a: () => share(),
      WasmRefreshRound1: class { package() { return new Uint8Array([4]) } advance() { return { take_message: () => new Uint8Array([5]), finish: () => share() } } },
      sign_share_possession: () => new Uint8Array(64),
    }
    const result = await enrollRecoveredDevice({
      userId: "owner", walletId, fileText: "{}", recoveryPassword: "a-long-password", network: "regtest", core,
    })
    expect(result.recoveryFile).toBe("{\"saved\":true}")
    const pending = events.indexOf("idb")
    const verify = events.indexOf("verify")
    expect(pending).toBeGreaterThanOrEqual(0)
    expect(pending).toBeLessThan(verify)
    expect(events.filter(event => event.startsWith("request:")).every(event => events.indexOf(event) < verify)).toBe(true)
  })
})
