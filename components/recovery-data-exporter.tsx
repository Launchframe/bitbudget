"use client"

import { useCallback, useMemo, useState } from "react"
import { Download, Loader2, ShieldAlert } from "lucide-react"
import { useApp } from "@/lib/app-context"
import {
  RECOVERY_EXPORT_CATEGORIES,
  RECOVERY_EXPORT_CATEGORY_LABELS,
  type RecoveryExportCategory,
} from "@/lib/recovery-export-categories"
import {
  createPassphraseWrappedRecoveryExport,
  decryptPortableRecoveryData,
  type RecoveryBundleEnvelope,
  validateRecoveryBundleEnvelope,
} from "@/lib/recovery-export"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { buildTransactionsCsv, type TransactionExportRow } from "@/lib/transaction-export"
import { formatUsdPrecise } from "@/lib/data"

function downloadBlob(filename: string, contents: string, mime: string) {
  const blob = new Blob([contents], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function downloadJson(filename: string, payload: unknown) {
  downloadBlob(filename, JSON.stringify(payload, null, 2), "application/json")
}

function stampDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export function RecoveryDataExporter() {
  const { getPrivacyKey } = useApp()
  const [selected, setSelected] = useState<Set<RecoveryExportCategory>>(
    () => new Set(RECOVERY_EXPORT_CATEGORIES),
  )
  const [allData, setAllData] = useState(true)
  const [passphraseEnabled, setPassphraseEnabled] = useState(false)
  const [exportPassphrase, setExportPassphrase] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [decryptedWarningOpen, setDecryptedWarningOpen] = useState(false)
  const [decryptedFormat, setDecryptedFormat] = useState<"json" | "csv">("json")

  const categoryList = useMemo(() => [...RECOVERY_EXPORT_CATEGORIES], [])

  const toggleCategory = useCallback(
    (category: RecoveryExportCategory, checked: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev)
        if (checked) next.add(category)
        else next.delete(category)
        const allSelected = RECOVERY_EXPORT_CATEGORIES.every((c) => next.has(c))
        setAllData(allSelected)
        return next
      })
    },
    [],
  )

  const setAllCategories = useCallback((checked: boolean) => {
    setAllData(checked)
    setSelected(checked ? new Set(RECOVERY_EXPORT_CATEGORIES) : new Set())
  }, [])

  const fetchBundle = useCallback(async (): Promise<RecoveryBundleEnvelope> => {
    const body = allData
      ? { all: true }
      : { categories: [...selected] }
    if (!allData && selected.size === 0) {
      throw new Error("Select at least one category to export")
    }
    const res = await fetch("/api/export/recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(err.error ?? "Export failed")
    }
    const json = (await res.json()) as unknown
    return validateRecoveryBundleEnvelope(json)
  }, [allData, selected])

  const handleEncryptedExport = useCallback(async () => {
    setError(null)
    setBusy(true)
    try {
      const bundle = await fetchBundle()
      let payload: unknown = bundle
      let filename = `bitbudget-recovery-bundle-${stampDate()}.json`
      if (passphraseEnabled) {
        if (exportPassphrase.length < 12) {
          throw new Error("Passphrase must be at least 12 characters")
        }
        payload = await createPassphraseWrappedRecoveryExport(bundle, exportPassphrase)
        filename = `bitbudget-recovery-bundle-wrapped-${stampDate()}.json`
      }
      downloadJson(filename, payload)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed")
    } finally {
      setBusy(false)
    }
  }, [exportPassphrase, fetchBundle, passphraseEnabled])

  const handleDecryptedExport = useCallback(async () => {
    setDecryptedWarningOpen(false)
    setError(null)
    const secretKey = getPrivacyKey()
    if (!secretKey) {
      setError("Unlock your privacy key before exporting decrypted data")
      return
    }
    setBusy(true)
    try {
      const bundle = await fetchBundle()
      const decrypted = await decryptPortableRecoveryData(bundle, secretKey)
      const stamp = stampDate()
      if (decryptedFormat === "csv" && decrypted.transactions?.length) {
        const envelopes = bundle.data.budgeting?.envelopes ?? []
        const envelopeNameById = new Map(
          envelopes.map((row) => {
            const r = row as { id: string; name: string }
            return [r.id, r.name] as const
          }),
        )
        const rows: TransactionExportRow[] = decrypted.transactions.map((t) => {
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
        downloadBlob(
          `bitbudget-recovery-decrypted-${stamp}.csv`,
          buildTransactionsCsv(rows),
          "text/csv",
        )
      } else {
        downloadJson(`bitbudget-recovery-decrypted-${stamp}.json`, {
          exportedAt: bundle.exportedAt,
          privacyTier: bundle.privacyTier,
          categories: bundle.categories,
          data: decrypted,
        })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Decrypted export failed")
    } finally {
      setBusy(false)
    }
  }, [decryptedFormat, fetchBundle, getPrivacyKey])

  return (
    <div className="p-6 bg-[#0D0D0D] rounded-2xl">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-lg bg-[#3B82F6]/10">
          <Download className="h-5 w-5 text-[#3B82F6]" />
        </div>
        <h3 className="text-lg font-semibold text-foreground">Recovery data export</h3>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Download a versioned recovery bundle that preserves ciphertext. Optional passphrase wrapping uses
        PBKDF2 + AES-GCM in your browser. Your private key or recovery seed is never embedded in the file.
      </p>

      <div className="flex items-start gap-3 mb-4 p-3 rounded-xl bg-[#1A1A1A] border border-[#333]">
        <Checkbox
          id="recovery-export-all-data"
          data-testid="recovery-export-all-data"
          checked={allData}
          onCheckedChange={(v) => setAllCategories(v === true)}
        />
        <div>
          <Label htmlFor="recovery-export-all-data" className="font-medium text-foreground cursor-pointer">
            All data (recommended)
          </Label>
          <p className="text-xs text-muted-foreground mt-1">
            Includes transactions, budgeting, runway, aliases, and connected bank labels.
          </p>
        </div>
      </div>

      <div className="grid gap-2 mb-4 sm:grid-cols-2">
        {categoryList.map((category) => (
          <div key={category} className="flex items-center gap-2">
            <Checkbox
              id={`recovery-cat-${category}`}
              data-testid={`recovery-category-${category}`}
              checked={selected.has(category)}
              onCheckedChange={(v) => toggleCategory(category, v === true)}
            />
            <Label htmlFor={`recovery-cat-${category}`} className="text-sm cursor-pointer">
              {RECOVERY_EXPORT_CATEGORY_LABELS[category]}
            </Label>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <Checkbox
          id="recovery-passphrase-wrap"
          checked={passphraseEnabled}
          onCheckedChange={(v) => setPassphraseEnabled(v === true)}
        />
        <Label htmlFor="recovery-passphrase-wrap" className="text-sm cursor-pointer">
          Passphrase-wrap encrypted bundle (optional)
        </Label>
      </div>
      {passphraseEnabled && (
        <div className="mb-4">
          <Label htmlFor="recovery-export-passphrase" className="text-xs text-muted-foreground">
            Export passphrase (12+ characters)
          </Label>
          <Input
            id="recovery-export-passphrase"
            type="password"
            autoComplete="new-password"
            value={exportPassphrase}
            onChange={(e) => setExportPassphrase(e.target.value)}
            className="mt-1 bg-[#1A1A1A] border-[#333]"
          />
        </div>
      )}

      {error && (
        <p className="text-sm text-red-400 mb-3" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEncryptedExport()}
          className="flex items-center justify-center gap-2 py-3 px-6 bg-[#1A1A1A] text-foreground rounded-xl text-sm font-medium hover:bg-[#222] transition-colors border border-[#333] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Encrypted recovery bundle (.json)
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="recovery-decrypted-format">
            Decrypted format
          </label>
          <select
            id="recovery-decrypted-format"
            value={decryptedFormat}
            onChange={(e) => setDecryptedFormat(e.target.value as "json" | "csv")}
            className="text-sm rounded-lg bg-[#1A1A1A] border border-[#333] px-2 py-1.5"
          >
            <option value="json">JSON (all selected categories)</option>
            <option value="csv">CSV (transactions only)</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => setDecryptedWarningOpen(true)}
            className="flex items-center justify-center gap-2 py-3 px-6 bg-[#1A1A1A] text-amber-400 rounded-xl text-sm font-medium hover:bg-amber-500/10 transition-colors border border-amber-500/30 disabled:opacity-50"
          >
            <ShieldAlert className="h-4 w-4" />
            Decrypted portable export
          </button>
        </div>
      </div>

      {decryptedWarningOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="recovery-decrypt-warning-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-w-md w-full rounded-2xl bg-[#141414] border border-amber-500/40 p-6 shadow-xl">
            <h4 id="recovery-decrypt-warning-title" className="text-lg font-semibold text-foreground mb-2">
              Readable financial data
            </h4>
            <p className="text-sm text-muted-foreground mb-4">
              The decrypted portable export is generated entirely in your browser, but the downloaded file
              contains readable financial data. Store it only somewhere you trust and never share it.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                className="px-4 py-2 text-sm rounded-lg border border-[#333]"
                onClick={() => setDecryptedWarningOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-4 py-2 text-sm rounded-lg bg-amber-600 text-white hover:bg-amber-700"
                onClick={() => void handleDecryptedExport()}
              >
                I understand — export
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}