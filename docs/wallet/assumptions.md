# Wallet build log: assumptions and decisions made without prompting

This file records every judgment call the implementing agent made while
executing the two-tier wallet plan (PR #36 watch-only accounting layer, PR #127
full custody wallet stacked on it) so the maintainer can review, reverse, or
formalise each one. Entries are grouped by slice and dated. Product decisions
the maintainer already made are listed first as the fixed frame; everything
below them is an assumption.

## Fixed product decisions (from the maintainer)

- Two product levels on one `/#/wallet` hub: **watch-only budget/accounting
  integration on every tier**, and a **fully functional BitBudget wallet gated
  to Trial/Premium** built on top of it.
- The accounting layer imports **spends and receives** as transactions. A
  per-wallet setting controls whether receives count toward **Savings** or the
  wallet's **envelope balance directly**.
- Taproot-only; BitBudget is the only coordinator; platform passkey first with
  a backup cross-platform credential and a plain-English degraded-security
  opt-in; passphrase gate on the server co-sign (wrap Share A too only when a
  backup passkey is detected); client-side broadcast via the user's explorer;
  hot-wallet honesty on the sovereignty tab; mainnet only behind a server-only
  opt-in; share/credential migration in a later phase; Share C also stored in a
  password-manager secure note.
- The custody crypto on PR #36 (real FROST DKG/signing, PRF passkeys, encrypted
  co-signer share) is the one to keep. PR #127's stub MPC is discarded; its
  fintech UI is ported onto #36's primitives.

## Slice: PR #36 accounting layer (2026-09-10)

### A1. Receive destination default is Savings
`StoredWallet.receiveMode` defaults to `"savings"`. Rationale: matches how
every other external inflow enters the ledger (pay-yourself-first), and is the
least surprising choice for a user who has not thought about it. Reversible
per wallet via the Edit dialog.

### A2. v1 wallet blobs upgrade in memory, not by rewrite on load
`loadWallets()` fills `receiveMode: "savings"` for records missing it; the blob
is rewritten as v2 only on the next `saveWallets()`. No migration pass runs on
load, so a user who only reads never triggers a write. `WALLETS_BLOB_VERSION`
is 2; unknown `receiveMode` strings fall back to the default rather than
throwing.

### A3. No more "first available envelope" guess
Previously a wallet with no `defaultEnvelopeId` imported spends into whichever
envelope happened to be first in the list. That is a smart default overwriting
a choice the user never made. Now:
- the Add form requires a spending envelope;
- `runSync()` throws `Choose an envelope for this wallet before syncing.`
  before any network call when `importTransactions` is on and the envelope is
  unset;
- wallets migrated from v1 with a null envelope show an amber routing hint and
  an Edit button. Existing v1 users must pick an envelope once.

### A4. On-chain receives are cash inflows, not Monthly Income
`onchain_xpub` was added to `CASH_INFLOW_SOURCES` (dashboard cash-flow chart)
but **not** to `MONTHLY_INCOME_SOURCES`. Reasoning: the maintainer framed this
as an accounting layer where receives move balances; many receives are
transfers from the user's own exchange or another wallet and would inflate
"income", savings-goal math, and the setup guide's income task. If a user wants
a receive counted as income they can recategorise the row manually.

### A5. Transfers between the user's own wallets should not post as spend + receive
Added `otherWalletAddresses` to `runSync()` (used addresses of every other
watched wallet are treated as "mine" during classification) and a user-level
`txid` index in the IndexedDB cache (`hasImportedTxidAnyWallet`). A tx already
recorded by any wallet is recorded for the current wallet with
`bitbudgetTxnId: null` and never produces a second ledger row.

Known limitation, tested and documented in `xpub-sync.test.ts`: if wallet A is
synced before wallet B has ever been scanned, a move A→B posts as an expense
from A (B's addresses are unknown). B's later sync will not double-post a
credit, but the expense remains. Mitigation shipped: **Sync all** runs two
passes (scan-only for every wallet, then classify) so order no longer matters.
Per-wallet **Sync now** still uses whatever the cache knows. A future
improvement is to reclassify already-posted rows when a later scan reveals the
counterparty was the user's own wallet.

### A6. IndexedDB schema bump to v2 adds only an index
`openWalletDb` upgrades v1 databases by adding the `txid` index on the `txids`
store. No data is rewritten; no stores are dropped.

### A7. Custody creation is tier-gated at the route layer, not inside the provisioning module
`requireCustodyTier()` (`lib/wallet/server/tier.ts`) is called in the route
handlers for `POST /api/wallets`, `POST /api/wallets/[id]/dkg`, and passkey
**registration** options/verify. Reasons: keeps `startProvisioning` tests
free of subscription mocks, and keeps the gate visible next to the origin
check. `requirePremiumOrTrial` errors fail closed (treated as not allowed).

Not gated, on purpose: wallet **status**, **recovery** options/verify (finishing
an already-provisioned wallet's recovery proof), passkey **authentication**,
and `GET /api/wallets`. A lapsed subscription must never lock someone out of
recovering or exporting an existing wallet.

### A8. `custodyAllowed` is separate from `creationAvailable`
`GET /api/wallets` now returns both. `creationAvailable` is server readiness
(env, schema, WASM); `custodyAllowed` is the account's tier. The hub shows an
upgrade note when readiness is fine but tier is not. When `custodyAllowed` is
absent (older server), the hub does not lock, so the existing layout tests and
any staging server without the field keep working.

### A9. Upgrade copy is intentionally soft
"Creating a wallet is part of Premium. Wallet tracking above stays free, and
any wallet you already created here stays yours." No pricing, no link to a
billing page (none exists in the hub yet). Unfinished wallets are still listed
for free accounts with **Continue setup** disabled rather than hidden.

### A10. Hub overview restructured into two option cards
Replaced the single "Create wallet" CTA plus a bottom "Open external wallet
tracking" button with two side-by-side cards: **Track a wallet you already
have** (free) and **Create a BitBudget wallet** (Premium/Trial). The
"External wallet tracking" nav pill is unchanged. Hero copy was rewritten to
describe both levels; the test-network preview banner is retained.

### A11. Verification environment
The worktree's `node_modules` predated the branch and lacked
`@scure/btc-signer`; it was reinstalled from the lockfile. `wallet-mpc/pkg/`
(the Docker-built WASM) is not present in this worktree or the primary clone,
so the four suites that import it (`server-dkg`, `server-provisioning`,
`recovery-package`, `client-custody` via `mpc.ts`) could not run locally; all
other wallet suites (482 tests) pass. CI builds the WASM. One pre-existing
`tsc` error in `lib/wallet/server/dkg.ts` is a consequence of the missing
generated types and is not introduced by this slice.

## Slice: PR #127 full wallet on top of the accounting layer (2026-09-10)

### B1. Custody wallets are just another `WatchSource`
`runSync()` in `lib/wallets/xpub-sync.ts` now accepts a `WatchSource`
(`{ id, nickname, gapLimit, defaultEnvelopeId, receiveMode, explorerBaseUrl,
ledgerSource, deriveAddress(chain, index) }`) instead of only a `StoredWallet`.
Xpub wallets are adapted by `xpubWatchSource()`; custody wallets by
`openCustodyWatchSource()` (`lib/wallet/watch-source.ts`), which derives
addresses from the sealed watch seed and zeroes it on `dispose()`. Reasoning:
scanning, self-transfer netting, cross-wallet txid dedup, ledger routing and
the receive-mode setting are identical for both tiers; duplicating them was
the main reason #127 drifted from #36. Custody cache ids are namespaced
`custody:<walletId>` so they cannot collide with xpub ids.

### B2. New `TransactionSource` `"onchain_wallet"`
Rows imported from a BitBudget wallet carry `source: "onchain_wallet"`; xpub
rows keep `"onchain_xpub"`. Both are sat-native (`SAT_NATIVE_SOURCES` in the
transactions POST route), both count as cash inflows, neither counts as
Monthly Income (see A4). Review inbox label: "BitBudget wallet". Distinguishing
the two lets analytics and support tell "you spent from your wallet" from
"a wallet you only watch moved coins" without decrypting anything.

### B3. Wallet ledger settings started device-local
`lib/wallet/ledger-settings.ts` stores `{ defaultEnvelopeId, receiveMode,
explorerBaseUrl, gapLimit, lastSyncAt }` per wallet in `localStorage`, encrypted
with the privacy key (`encryptField`/`decryptField`). Account sync of that
record landed in the watch-bundle slice (C1). The watch seed itself stays in
the recovery file and the custody IndexedDB record; the bundle is routing
only.

### B4. Default explorer per network
mainnet `https://mempool.space`, signet `/signet`, testnet `/testnet`,
testnet4 `/testnet4`, regtest `http://127.0.0.1:3002`. The user can override
with any `https://` origin (or `http://` loopback). The explorer sees the
wallet's addresses; the Security tab says so. `mempool.space` is the default
because the existing xpub layer already uses it and it serves every network
the wallet supports.

### B5. Single-round-trip FROST co-sign protocol, device commits first
Serverless functions cannot hold FROST round-1 nonce state between requests,
so the protocol is:
1. browser plans and serialises the unsigned tx (`lib/wallet/spend-builder.ts`);
2. browser computes `spendRequestDigest` (`lib/wallet/spend-request.ts`), a
   domain-separated SHA-256 over account, wallet, network, lineage,
   sha256(tx), sha256(spent outputs) and every per-input tweak;
3. passkey authentication with `operation: "sign"` bound to `{ walletId,
   lineage, digest }` issues a single-use grant;
4. browser generates participant-1 nonces/commitments per input and POSTs
   `{ request, grantId, aCommitmentsHex[] }` to `/api/wallets/[id]/sign`;
5. server recomputes the digest, requires the matching grant, checks every
   spent `scriptPubKey` equals `5120 || tweaked child key`, **burns the grant and
   the device commitments** (`WalletNonceUse`), then generates its own nonces
   and returns `{ bCommitmentHex, bSignatureHex }` per input;
6. browser rebuilds each session with both commitments, signs, aggregates,
   verifies the Schnorr signature, finalises the witness and broadcasts via
   the user's explorer.

Nonces are never persisted on either side. Reusing existing `WalletGrant` /
`WalletNonceUse` tables means **no schema migration** for this slice. Known
trade-off: the server learns the device commitments before revealing its own
(the browser never sees B's commitment before committing), which is the
correct direction for a co-signer that must not be tricked into signing with
an adaptively chosen counterpart nonce.

### B6. Spend limits and coin selection
`MAX_SPEND_INPUTS = 40` keeps the worst-case commit body under the 32 KiB
wallet API limit. Coin selection (`selectCoins`): confirmed coins first;
prefer spending change-branch coins alone when they cover the amount (they
are already linked to prior spends, so this avoids merging fresh receive
addresses with change); otherwise largest-first. Change below 330 sats (P2TR
dust) is absorbed into the fee and shown as such. Fee rate is clamped to
1–2000 sat/vB; a fee above 50% of the amount **and** above 10 000 sats is a
`fee-too-high` planning error. The fee estimate comes from the explorer
(`/api/fee-estimates`, target 3 blocks, fallback 2 sat/vB). None of these
constants are user-configurable yet.

### B7. Change address reservation happens at confirm, not preview
Preview derives the *next* change address without reserving it; Confirm
reserves it via `reserveAddressIndices(walletId, "change", 1)` and aborts if
the reserved index differs from the previewed one (another tab reserved in
between). Change outputs are system-labelled and shown with an orange
"Change" pill in Receive/Activity. Toxic-change coin selection (B6) is the
first pass at the maintainer's toxic-change-aware requirement; there is no
per-coin freeze UI yet.

### B8. Signing is sha256d-only in the UI for now
The send pane always passes `lineage: "sha256d"`. The dual-lineage machinery
(`blake2b` lineage, replay-output markers, indexer connection) stays intact
underneath, but the Send tab does not expose a lineage choice until a
Blake2b-side indexer is actually connected; a placeholder toggle would be
pretend readiness.

### B9. Tier gate covers the co-sign path too
`requireCustodyTier` now guards `POST /api/wallets/[id]/sign` and the passkey
authentication options/verify routes **only when `operation === "sign"`**.
Unlock/export authentication, status, recovery and `GET /api/wallets` remain
ungated (A7): a lapsed subscription blocks new spends through BitBudget's
co-signer but never blocks recovery or export.

### B10. Deferred from this slice, with reasons
- **Backup cross-platform passkey / platform-first enrolment / passkey
  replace flow (P0):** needs a second `WalletCredential` per wallet and a
  re-wrap of Share A for the new PRF output. Not started; the existing single
  PRF credential path is unchanged. Product decision (platform first, plain-
  English degraded-security opt-in) stands as the target.
- **B+C lost-device recovery and new-device enrolment:** landed as C4. Repair
  plus a distributed refresh keeps the group key. Rotating that key was
  rejected because it would orphan coins already received.
- **Lineage-isolation evidence for `evaluateTransactionIsolation`:** still
  policy-only. The single-lineage coin evidence check shipped instead (B12);
  a Blake2b-side indexer is a prerequisite for the isolation validator and
  none is connected yet.
- **Encrypted watch bundle API:** landed as C1.
- **Passphrase gate on server co-sign:** landed as C2. Share A is sealed with
  that passphrase only when a backup passkey is added (C3).

### B12. Coin evidence is re-checked before approval and again before broadcast
`lib/wallet/spend-evidence.ts` runs inside `executeSpend` before the passkey
prompt: for every planned input it asks the user's explorer whether the
outpoint is still unspent for that address, requires a confirmation (the
planner only spends confirmed coins), then fetches the **raw previous
transaction** and decodes vout locally so the amount and scriptPubKey come
from transaction bytes rather than an index entry. The chain tip is recorded;
right before broadcast the tip is re-read and, if it moved or the evidence is
older than ten minutes, the unspent check runs again. Any failure refuses the
spend with a specific code (`input-spent`, `amount-mismatch`,
`script-mismatch`, `unconfirmed-input`, `evidence-stale`,
`indexer-unavailable`) and plain-language copy in the Send tab; nothing
degrades to a warning. The `verifyEvidence: false` switch exists only for
WASM test harnesses that stub the indexer.

What this is not: it trusts the single configured explorer (a lying explorer
can still hide a spend), and it says nothing about lineage isolation. The
server co-signer does not independently consult an indexer — it verifies
structure and script ownership only (B5). A server-side indexer for
independent amount/ancestry verification is the natural follow-up and would
need its own env configuration.

### B11. Verification environment for this slice
Same constraints as A11: `wallet-mpc/pkg/` is absent locally (Docker down,
Apple clang lacks a wasm32 target; the agent did not start Docker on its own).
Everything that imports the WASM core (`lib/wallet/spend-session.ts`,
`lib/wallet/server/signing.ts`, `server/dkg.ts`) type-checks with the core as
`any` and is exercised only in CI. `lib/__tests__/wallet/spend-signing.test.ts`
mocks the core's public-package derivation with the real HMAC tweak math and
covers digest binding, schema limits, grant⇄digest rejection, spent-output
mismatch (before the grant is burned), legacy-derivation refusal, and the
burn-before-sign order. `spend-builder.test.ts` covers coin selection, fee,
dust absorption and serialisation round-trips. No real signet spend has been
executed by the agent; the Send tab should be treated as unverified end-to-end
until a maintainer runs one on signet with a locally built WASM.

**Correction to A11/B11 "CI builds the WASM":** it does not. Both GitHub
workflows (`lint.yml`, `test.yml`) are `workflow_dispatch` only and neither
builds `wallet-mpc/pkg`; the only automatic check on these PRs is the Vercel
preview build, which fails on **#36 and #127 alike** with
`Module not found: '@/wallet-mpc/pkg/wallet_mpc.js'` (pre-existing, not
introduced by this slice — `creation-session.ts` and `server/mpc.ts` fail the
same way). Until the WASM artifact is produced in the build step, the
WASM-dependent modules are verified only by a maintainer running
`pnpm wallet-mpc:build && pnpm wallet:test:core` locally.

### B13. Security audit finding #1: Share C IndexedDB purge & strict CSP
- **Share C purged on verification (`lib/wallet/wallet-idb.ts`,
  `lib/wallet/creation-session.ts`):** `envelopes.recoveryShare` is now
  nullable. It stays in IndexedDB only while setup is incomplete (so
  interrupted DKG/reload before download can still resume), and is atomically
  wiped to `null` inside `recordRecoveryVerification`. `replaceEnvelopes`
  refuses to re-insert a `recoveryShare` once `recoveryVerifiedAt` is set.
  `purgeRecoveryShare` scrubs pre-existing verified records automatically when
  loaded in `WalletEntry` or `WalletWorkspace`. `verifyBrowserRecovery` derives
  the expected C context from `record.context` rather than reading
  `envelopes.recoveryShare`.
- **Per-request nonce CSP & security headers (`lib/csp.ts`, `middleware.ts`,
  `app/layout.tsx`, `next.config.mjs`):** `middleware.ts` emits a 128-bit
  per-request nonce `Content-Security-Policy` on HTML pages (no
  `'unsafe-inline'` in `script-src`, `'wasm-unsafe-eval'` for the WASM core,
  `'unsafe-eval'` dev-only, `worker-src 'self' blob:`, `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`), plus
  `default-src 'none'; frame-ancestors 'none'` on `/api/*`, `X-Frame-Options:
  DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
  `Permissions-Policy`, and `Strict-Transport-Security` +
  `upgrade-insecure-requests` on production HTTPS requests (omitted on local
  HTTP so `next start` e2e on `localhost:3100` works). `app/layout.tsx` calls
  `await headers()` so Next.js dynamically stamps the nonce onto framework
  hydration scripts.
- **Residual boundaries (inherent to single-device browser setup):**
  1. During the transient setup and recovery-verification window, Share A and
     Share C are still handled inside the same browser worker (disclosed in
     `wallet-setup.tsx`). Eliminating even that transient window requires a
     multi-device DKG ceremony where Share C is generated on a second device.
  2. Malicious browser extensions with host permissions on the origin bypass
     CSP and can read storage or intercept passkey/password prompts; this is
     inherent to browser hot wallets and cannot be closed with HTTP headers.

### B14. Signet send is the enabled path; blake2b co-signing is refused
The setup success copy and FAQ no longer say that receive and send are disabled.
On signet, testnet4, and regtest, a ready wallet can reserve a receive address
and co-sign a sha256d spend. The server rejects `lineage: "blake2b"` with
`lineage-not-enabled` because its sighash is BIP341 `SIGHASH_DEFAULT` only.
The security tab states that a co-signed spend reveals that transaction's
inputs, amounts, and destination to BitBudget. Balances and history still come
from the explorer in the browser.

On 2026-12-10 the pinned Docker build (`pnpm wallet-mpc:build`) completed
locally. The four suites that import `wallet-mpc/pkg` then passed, along with
the rest of the wallet Vitest set (533 tests). `wallet-mpc/pkg` stays
gitignored. Vercel still fails until the deploy step produces that artifact.

## Slice: deferred B10 follow-ups (2026-12-12)

### C1. Watch bundle syncs routing ciphertext, not the watch seed
`WalletWatchBundle` stores one opaque `encryptField` string per custody wallet
plus a revision. `GET`/`POST /api/wallets/[id]/watch-bundle` are session- and
origin-scoped and are **not** tier-gated, so a lapsed plan can still move
receives to the right place. The server never decrypts the blob. Compare-and-swap
on `expectedRevision` returns the current ciphertext instead of overwriting it;
the client then shows the account copy and asks the user to review. `lastSyncAt`
stays on the device. A failed push while opening the wallet keeps the local
copy; a failed push while saving tells the user the choice is on this device
only. The seed, shares, and address indexes are not in the bundle.

### C2. A spending passphrase wraps share B before the co-signer will sign
Version 1 co-signer envelopes (server key only) are refused with
`passphrase-required` and the signing grant is not burned. Arming
(`POST /api/wallets/[id]/spend-passphrase`) requires a passkey grant whose
digest is `SHA-256(salt || PBKDF2-SHA-256(passphrase, salt, 600000))`. The
salt is not stored in the grant row. The server unwraps share B, seals it
with AES-GCM under that key (inner version byte 2), wraps that with the
server key, and sets `encryptionVersion` to 2. The passphrase is not written
to the database. Changing it requires the current passphrase, so a stolen
passkey grant cannot rotate it. The passphrase is not part of the spend
digest: the passkey still authorizes the exact transaction, and a wrong
passphrase fails before the grant is burned. It is a different secret from
the login, the privacy key, and the recovery-file password. Recovery routes
stay ungated and do not ask for it. Arming is not tier-gated; co-signing
still is. Share A stays wrapped by the passkey PRF only until a backup
passkey is added (C3).

### C3. A backup passkey is a second credential, and a degraded one is opt-in
`WalletCredential.role` is `platform` or `backup`. `degraded` records that the
user chose a cross-platform passkey because this device could not produce a
PRF secret. `revokedAt` keeps the old row so its signature counter cannot be
replayed. One active row per role is a partial unique index; revoked rows do
not block a replacement. Prisma does not model that index.

The first platform passkey is unchanged: it still returns a one-time create
grant and starts key generation. A backup or a replacement requires an unlock
grant for one ready wallet whose co-signer is already at encryption version 2,
and it does not return a create grant. Backup registration also opens share B
with the spending passphrase and discards the share, so a wrong passphrase
does not store the new credential. Authentication ignores revoked credentials.

Adding a backup reseals share A with that spending passphrase and wraps the
seal to both passkeys. The local write happens before the server stores the
credential. Replacing the platform passkey writes the new envelope to
`pendingDeviceShare` before the server revokes the old credential, then
promotes it. A send can use the platform envelope, the backup envelope, or a
pending replacement, matched by credential id. Setup does not fall back to a
security key on its own. After a `not-supported` result, the user can choose
that weaker passkey; the server stores `degraded: true`. There is still no
password-only device share.

### C4. Lost-device recovery keeps the group key and still holds only share B
Repair (helpers B and C) reproduces share A. A distributed refresh among the
new A, B, and C then retires every previous share. The group output key stays
the same, so received coins stay spendable. A trusted-dealer refresh is not
used. The server holds only share B: the refresh round-1 secret is wrapped as
`dkg-state` and deleted when the new share is stored aside in `pendingShare`.
The live `encryptedShare` is replaced only in the same transaction that
revokes the old platform passkey and stores the new one. That transaction
does not return a wallet-creation grant.

The new device writes its envelope locally before that transaction when a
custody record already exists (`pendingDeviceShare`). A browser with no
record holds the envelope in memory and writes it only after the server
commits, because a local wallet cannot be reset. The old recovery file dies
with the refresh; the user downloads a new one. If the co-signer is down,
B+C repair cannot run — two helpers are required — so the recovery file
alone cannot move funds. Recovery routes stay ungated. A spending passphrase,
when one is set, is required so the new share B can be sealed again. Mainnet
recovery is not offered until that network is enabled.
