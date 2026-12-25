// @vitest-environment node
import { describe, expect, it } from "vitest"
import { payeeMatchHashesForUser } from "@/lib/payee-hash"
import { payeeMatchHashesForUserClient } from "@/lib/payee-digest-client"

describe("payee-digest-client", () => {
  it("matches server payeeMatchHashesForUser digests", async () => {
    const pubkey = "ab".repeat(32)
    const payee = "AMZN MKTP US*books"
    const server = payeeMatchHashesForUser(payee, pubkey)
    const client = await payeeMatchHashesForUserClient(payee, pubkey)
    expect([...client].sort()).toEqual([...server].sort())
  })
})