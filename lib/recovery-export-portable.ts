import { formatUsdPrecise } from "@/lib/data"
import { buildTransactionsCsv, type TransactionExportRow } from "@/lib/transaction-export"
import type { RecoveryBundleEnvelope, RecoveryBundleData } from "@/lib/recovery-export"

export type DecryptedPortableFormat = "json" | "csv"

export function buildDecryptedPortableDownload(args: {
  format: DecryptedPortableFormat
  stamp: string
  bundle: Pick<RecoveryBundleEnvelope, "exportedAt" | "privacyTier" | "categories">
  decrypted: RecoveryBundleData
  envelopeNameById: Map<string, string>
}): { filename: string; mime: string; body: string } {
  const { format, stamp, bundle, decrypted, envelopeNameById } = args

  if (format === "csv") {
    const txnRows = decrypted.transactions ?? []
    const rows: TransactionExportRow[] = txnRows.map((row) => {
      const t = row as Record<string, unknown>
      const envelopeId = String(t.envelopeId ?? "")
      const tags = Array.isArray(t.tags)
        ? (t.tags as string[]).join("; ")
        : typeof t.tags === "string"
          ? t.tags
          : ""
      return {
        type: String(t.type ?? ""),
        date: String(t.date ?? "").slice(0, 10),
        payee: String(t.payee ?? ""),
        amountFormatted: formatUsdPrecise(Number(t.amount ?? 0)),
        notes: String(t.notes ?? ""),
        envelopeName: envelopeNameById.get(envelopeId) ?? "",
        tags,
      }
    })
    return {
      filename: `bitbudget-recovery-decrypted-${stamp}.csv`,
      mime: "text/csv",
      body: buildTransactionsCsv(rows),
    }
  }

  return {
    filename: `bitbudget-recovery-decrypted-${stamp}.json`,
    mime: "application/json",
    body: JSON.stringify(
      {
        exportedAt: bundle.exportedAt,
        privacyTier: bundle.privacyTier,
        categories: bundle.categories,
        data: decrypted,
      },
      null,
      2,
    ),
  }
}