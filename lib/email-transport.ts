import nodemailer from "nodemailer"

const GMAIL_USER = process.env.GMAIL_USER
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD

export function isProductionEmailDeployment(): boolean {
  if (process.env.VERCEL_ENV === "production") return true
  return process.env.NODE_ENV === "production" && process.env.E2E_TEST !== "true"
}

export function getEmailTransport() {
  if (GMAIL_USER && GMAIL_APP_PASSWORD) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
    })
  }
  return null
}

export class EmailTransportUnavailableError extends Error {
  constructor() {
    super("Email transport is not configured")
    this.name = "EmailTransportUnavailableError"
  }
}