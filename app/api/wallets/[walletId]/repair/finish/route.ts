import { walletRoute, walletUser, requireWalletOrigin, walletBody } from "@/lib/wallet/server/http"
import { walletIdSchema } from "@/lib/wallet/server/schemas"
import { finishShareRepair, repairFinishSchema } from "@/lib/wallet/server/share-repair"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Store the refreshed co-signer share aside. Signing keeps the previous share until the new passkey is saved. */
export async function POST(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    const origin = requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    return finishShareRepair(userId, walletId, origin, await walletBody(request, repairFinishSchema))
  })
}
