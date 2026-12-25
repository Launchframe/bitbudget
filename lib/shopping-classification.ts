/** Stubs until shared shopping lists land on this branch; visibility treats all sources as non-shopping. */

export function isShoppingManagedSource(source?: string | null): boolean {
  void source
  return false
}

export function isShoppingPersonalSpend(
  txn: Pick<{ source?: string | null }, "source">,
): boolean {
  void txn
  return true
}