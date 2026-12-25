import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { plaidClient } from "@/lib/plaid"
import { activateReferral } from "@/lib/referral"
import { plaidApiErrorMessage } from "@/lib/plaid-link-feedback"
import { premiumForbiddenResponse, requirePremiumOrTrialOrReferralBankLinkPending } from "@/lib/subscription"
import {
  assertPlaidLinkEncryptionPublicKey,
  InvalidEncryptionPublicKeyError,
  sealPlaidLabelForUser,
} from "@/lib/plaid-label-seal"
import { encryptServerSecret } from "@/lib/server-token-crypto"
import { EncryptionPublicKeyRequiredError } from "@/lib/transaction-tier-router"

function encryptionSetupResponse(message: string) {
  return NextResponse.json(
    { error: "encryption_setup_required", message },
    { status: 400 },
  )
}

export async function POST(req: NextRequest) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await requirePremiumOrTrialOrReferralBankLinkPending(userId))) {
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
    where: { id: userId },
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

    try {
      assertPlaidLinkEncryptionPublicKey(publicKeyHex)
    } catch (e) {
      if (e instanceof EncryptionPublicKeyRequiredError) {
        return encryptionSetupResponse(
          "Complete security setup before linking a bank with institution or account labels.",
        )
      }
      if (e instanceof InvalidEncryptionPublicKeyError) {
        return encryptionSetupResponse(
          "Your encryption setup is invalid. Re-run security setup, then try linking again.",
        )
      }
      throw e
    }

    let institutionName: string | null
    try {
      institutionName = sealPlaidLabelForUser(institution?.name, publicKeyHex)
    } catch (e) {
      if (e instanceof EncryptionPublicKeyRequiredError) {
        return encryptionSetupResponse(
          "Complete security setup before linking a bank with institution labels.",
        )
      }
      throw e
    }

    const sealedAccounts: {
      accountName: string
      mask: string | null
      type: string
    }[] = []

    for (const account of accountsResponse.data.accounts) {
      try {
        const accountName = sealPlaidLabelForUser(account.name, publicKeyHex) ?? "Account"
        const mask = sealPlaidLabelForUser(account.mask, publicKeyHex)
        sealedAccounts.push({
          accountName,
          mask,
          type: account.type,
        })
      } catch (e) {
        if (e instanceof EncryptionPublicKeyRequiredError) {
          return encryptionSetupResponse(
            "Complete security setup before linking a bank with account labels.",
          )
        }
        throw e
      }
    }

    await prisma.$transaction(async (tx) => {
      const plaidItem = await tx.plaidItem.create({
        data: {
          userId,
          plaidItemId: itemId,
          accessToken: encryptServerSecret(accessToken),
          institutionName,
        },
      })

      for (const account of sealedAccounts) {
        await tx.plaidAccount.create({
          data: {
            plaidItemId: plaidItem.id,
            accountName: account.accountName,
            mask: account.mask,
            type: account.type,
          },
        })
      }
    })

    const activation = await activateReferral(userId)
    return NextResponse.json({
      success: true,
      itemId,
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