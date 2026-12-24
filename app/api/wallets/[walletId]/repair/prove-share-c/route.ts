import { walletRoute, walletUser, requireWalletOrigin, walletBody } from "@/lib/wallet/server/http"
import { walletIdSchema } from "@/lib/wallet/server/schemas"
import { proveRepairShareC, repairShareCProveSchema } from "@/lib/wallet/server/share-c-proof"
import { testNetworkSchema } from "@/lib/wallet/server/config"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const bodySchema = repairShareCProveSchema.extend({ network: testNetworkSchema })

export async function POST(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    const origin = requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    const body = bodySchema.parse(await walletBody(request, bodySchema))
    const { network, ...prove } = body
    return proveRepairShareC(userId, walletId, origin, network, prove)
  })
}