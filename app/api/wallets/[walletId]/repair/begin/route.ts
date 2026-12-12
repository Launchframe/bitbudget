import { walletRoute, walletUser, requireWalletOrigin, walletBody } from "@/lib/wallet/server/http"
import { walletIdSchema } from "@/lib/wallet/server/schemas"
import { beginShareRepair, repairBeginSchema } from "@/lib/wallet/server/share-repair"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Start lost-device recovery. Not tier-gated. Does not replace the co-signer share. */
export async function POST(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    const origin = requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    return beginShareRepair(userId, walletId, origin, await walletBody(request, repairBeginSchema))
  })
}
