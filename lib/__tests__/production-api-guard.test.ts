import { afterEach, describe, expect, it } from "vitest"
import { isBillingDevSimulateEnabled, isNodeProductionBuild, isVercelProductionDeploy } from "@/lib/production-api-guard"

describe("production-api-guard", () => {
  const env = process.env

  afterEach(() => {
    process.env = env
  })

  describe("isVercelProductionDeploy", () => {
    it("is true only when VERCEL_ENV is production", () => {
      process.env = { ...env, VERCEL_ENV: "production" }
      expect(isVercelProductionDeploy()).toBe(true)
      process.env = { ...env, VERCEL_ENV: "preview" }
      expect(isVercelProductionDeploy()).toBe(false)
    })
  })

  describe("isNodeProductionBuild", () => {
    it("is true when NODE_ENV is production", () => {
      process.env = { ...env, NODE_ENV: "production" }
      expect(isNodeProductionBuild()).toBe(true)
      process.env = { ...env, NODE_ENV: "development" }
      expect(isNodeProductionBuild()).toBe(false)
    })
  })

  describe("isBillingDevSimulateEnabled", () => {
    it("is true only in local development", () => {
      process.env = { ...env, NODE_ENV: "development", VERCEL_ENV: undefined }
      expect(isBillingDevSimulateEnabled()).toBe(true)
    })

    it("is false when NODE_ENV is production even with E2E_TEST", () => {
      process.env = {
        ...env,
        NODE_ENV: "production",
        VERCEL_ENV: undefined,
        E2E_TEST: "true",
      }
      expect(isBillingDevSimulateEnabled()).toBe(false)
    })

    it("is false when VERCEL_ENV is production even in development NODE_ENV", () => {
      process.env = {
        ...env,
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        E2E_TEST: "true",
      }
      expect(isBillingDevSimulateEnabled()).toBe(false)
    })

    it("is false in test NODE_ENV", () => {
      process.env = { ...env, NODE_ENV: "test", VERCEL_ENV: undefined }
      expect(isBillingDevSimulateEnabled()).toBe(false)
    })
  })
})