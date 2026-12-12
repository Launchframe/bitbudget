import { walletRoute, walletUser, requireWalletOrigin, walletBody } from "@/lib/wallet/server/http"
import { walletIdSchema } from "@/lib/wallet/server/schemas"
import { readWatchBundle, writeWatchBundle } from "@/lib/wallet/server/watch-bundle"
import { watchBundleWriteSchema } from "@/lib/wallet/watch-bundle"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Encrypted budget routing for one custody wallet. Not tier-gated: a lapsed
 * plan must still be able to read and update where receives land. The body
 * is ciphertext; this route never decrypts it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    return readWatchBundle(userId, walletId)
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ walletId: string }> }) {
  return walletRoute(async () => {
    const userId = await walletUser()
    requireWalletOrigin(request)
    const walletId = walletIdSchema.parse((await params).walletId)
    const body = await walletBody(request, watchBundleWriteSchema)
    return writeWatchBundle(userId, walletId, body.ciphertext, body.expectedRevision)
  })
}
