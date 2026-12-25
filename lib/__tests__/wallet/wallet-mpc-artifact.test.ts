import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { loadWalletMpc } from "@/lib/wallet/server/mpc"

const pkgRoot = join(process.cwd(), "wallet-mpc", "pkg")

describe("wallet-mpc build artifacts (unit)", () => {
  it("exposes required pkg files for Next and Vitest imports", () => {
    for (const name of ["wallet_mpc.js", "wallet_mpc_bg.wasm", "wallet_mpc.d.ts"]) {
      expect(existsSync(join(pkgRoot, name))).toBe(true)
    }
  })
})

describe("wallet-mpc build artifacts (integration)", () => {
  it("loads compiled WASM and exports PR #199 possession helpers", async () => {
    const core = await loadWalletMpc()
    expect(typeof core.sign_share_possession).toBe("function")
    expect(typeof core.verify_share_possession).toBe("function")
    expect(core.WasmRepairHelper.prototype.export_state).toBeDefined()
    expect(core.WasmRepairHelper.restoreState).toBeDefined()
  })
})