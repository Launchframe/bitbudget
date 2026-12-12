import { walletRoute, walletUser, requireWalletOrigin, walletBody } from "@/lib/wallet/server/http"
import { walletIdSchema } from "@/lib/wallet/server/schemas"
import { armSpendPassphrase, armSpendPassphraseSchema, readSpendPassphraseArmed } from "@/lib/wallet/server/spend-passphrase"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Whether share B is wrapped by a spending passphrase. Not tier-gated. */
export async function GET(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    requireWalletOrigin(request)
    return readSpendPassphraseArmed(userId, walletIdSchema.parse((await params).walletId))
  })
}

/**
 * Wrap share B with a spending passphrase the co-signer will require on every
 * send. Recovery stays available without it. The passphrase is used once and
 * not stored.
 */
export async function POST(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    const origin = requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    return armSpendPassphrase(userId, walletId, origin, await walletBody(request, armSpendPassphraseSchema))
  })
}
