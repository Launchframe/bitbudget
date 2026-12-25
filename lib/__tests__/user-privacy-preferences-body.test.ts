// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: { user: { update: vi.fn() } },
}))

import { auth } from "@/lib/auth"
import { PATCH } from "@/app/api/user/privacy-preferences/route"

describe("PATCH /api/user/privacy-preferences body validation", () => {
  beforeEach(() => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never)
  })

  it("returns 400 for JSON null body", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "null",
      }) as never,
    )
    expect(res.status).toBe(400)
  })

  it("returns 400 for JSON array body", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "[]",
      }) as never,
    )
    expect(res.status).toBe(400)
  })
})