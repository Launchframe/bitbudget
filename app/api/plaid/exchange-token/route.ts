import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { plaidClient } from "@/lib/plaid"
import { activateReferral } from "@/lib/referral"
import { plaidApiErrorMessage } from "@/lib/plaid-link-feedback"
import { premiumForbiddenResponse, requirePremiumOrTrialOrReferralBankLinkPending } from "@/lib/subscription"
import { sealPlaidLabelForUser } from "@/lib/plaid-label-seal"
import { encryptServerSecret } from "@/lib/server-token-crypto"
import { EncryptionPublicKeyRequiredError } from "@/lib/transaction-tier-router"

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await requirePremiumOrTrialOrReferralBankLinkPending(session.user.id))) {
    return premiumForbiddenResponse("Bank sync requires premium, trial, or a pending referral bank link")
  }

  const { public_token, institution } = (await req.json()) as {
    public_token?: string
    institution?: { name?: string }
  }
  if (!public_token) {
    return NextResponse.json(
      { error: "public_token required" },
      { status: 400 },
    )
  }
  if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SECRET) {
    return NextResponse.json(
      { error: "Plaid is not configured" },
      { status: 503 },
    )
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { publicKey: true },
  })
  const publicKeyHex = user?.publicKey?.trim() ?? null

  try {
    const exchangeResponse =
      await plaidClient.itemPublicTokenExchange({ public_token })
    const accessToken = exchangeResponse.data.access_token
    const itemId = exchangeResponse.data.item_id

    const accountsResponse = await plaidClient.accountsGet({
      access_token: accessToken,
    })

    let institutionName: string | null
    try {
      institutionName = sealPlaidLabelForUser(institution?.name, publicKeyHex)
    } catch (e) {
      if (e instanceof EncryptionPublicKeyRequiredError) {
        return NextResponse.json(
          {
            error: "encryption_setup_required",
            message:
              "Complete security setup before linking a bank with institution labels.",
          },
          { status: 400 },
        )
      }
      throw e
    }

    const plaidItem = await prisma.plaidItem.create({
      data: {
        userId: session.user.id,
        plaidItemId: itemId,
        accessToken: encryptServerSecret(accessToken),
        institutionName,
      },
    })

    const accounts = []
    for (const account of accountsResponse.data.accounts) {
      let accountName: string
      let mask: string | null
      try {
        accountName = sealPlaidLabelForUser(account.name, publicKeyHex) ?? "Account"
        mask = sealPlaidLabelForUser(account.mask, publicKeyHex)
      } catch (e) {
        if (e instanceof EncryptionPublicKeyRequiredError) {
          return NextResponse.json(
            {
              error: "encryption_setup_required",
              message:
                "Complete security setup before linking a bank with account labels.",
            },
            { status: 400 },
          )
        }
        throw e
      }

      await prisma.plaidAccount.create({
        data: {
          plaidItemId: plaidItem.id,
          accountName,
          mask,
          type: account.type,
        },
      })

      accounts.push({
        accountName,
        mask,
        type: account.type,
      })
    }

    const activation = await activateReferral(session.user.id)
    return NextResponse.json({
      success: true,
      itemId,
      institutionName,
      accounts,
      referralActivated: activation.didActivate,
      referralTrialMonths: activation.refereeTrialMonths,
    })
  } catch (err) {
    console.error("Plaid exchange error:", err)
    const message = plaidApiErrorMessage(err)
    return NextResponse.json(
      { error: message ?? "Failed to exchange token", message: message ?? undefined },
      { status: message ? 400 : 500 },
    )
  }
}