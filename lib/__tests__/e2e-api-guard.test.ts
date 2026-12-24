import { describe, expect, it, afterEach } from "vitest"
import { isE2eApiTokenValid, isE2eTestApiEnabled } from "@/lib/e2e-api-guard"

describe("isE2eTestApiEnabled", () => {
  const env = process.env

  afterEach(() => {
    process.env = env
  })

  it("is false when E2E_TEST is not true", () => {
    process.env = { ...env, E2E_TEST: "false", NODE_ENV: "test" }
    expect(isE2eTestApiEnabled()).toBe(false)
  })

  it("is true when NODE_ENV is production (next start) and E2E_TEST is set", () => {
    process.env = { ...env, E2E_TEST: "true", NODE_ENV: "production", VERCEL_ENV: undefined }
    expect(isE2eTestApiEnabled()).toBe(true)
  })

  it("is false when VERCEL_ENV is production", () => {
    process.env = { ...env, E2E_TEST: "true", NODE_ENV: "production", VERCEL_ENV: "production" }
    expect(isE2eTestApiEnabled()).toBe(false)
  })

  it("is true on Vercel preview with E2E_TEST", () => {
    process.env = { ...env, E2E_TEST: "true", NODE_ENV: "production", VERCEL_ENV: "preview" }
    expect(isE2eTestApiEnabled()).toBe(true)
  })
})

describe("isE2eApiTokenValid", () => {
  const env = process.env

  afterEach(() => {
    process.env = env
  })

  it("rejects when E2E APIs are enabled but E2E_API_TOKEN is unset", () => {
    process.env = { ...env, E2E_TEST: "true", E2E_API_TOKEN: undefined, VERCEL_ENV: undefined }
    const req = new Request("http://localhost", { headers: {} })
    expect(isE2eApiTokenValid(req)).toBe(false)
  })

  it("allows any request when E2E_API_TOKEN is unset and E2E APIs are disabled", () => {
    process.env = { ...env, E2E_TEST: "false", E2E_API_TOKEN: undefined }
    const req = new Request("http://localhost", { headers: {} })
    expect(isE2eApiTokenValid(req)).toBe(true)
  })

  it("requires matching x-e2e-api-token when E2E_API_TOKEN is set", () => {
    process.env = { ...env, E2E_API_TOKEN: "secret" }
    const ok = new Request("http://localhost", { headers: { "x-e2e-api-token": "secret" } })
    const bad = new Request("http://localhost", { headers: { "x-e2e-api-token": "wrong" } })
    expect(isE2eApiTokenValid(ok)).toBe(true)
    expect(isE2eApiTokenValid(bad)).toBe(false)
  })
})
