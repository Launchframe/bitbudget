import { describe, expect, it } from "vitest"
import { newTransactionDialogMessagesAfterReset } from "@/lib/new-transaction-dialog-messages"

describe("newTransactionDialogMessagesAfterReset", () => {
  it("clears shortcut and alias save messages used by resetForm", () => {
    const cleared = newTransactionDialogMessagesAfterReset()
    expect(cleared.shortcutSaveMessage).toBeNull()
    expect(cleared.aliasSaveMessage).toBeNull()
  })
})