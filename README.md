# Vaults: an example `@boostxyz/tbi-sdk` integration

"Vaults" is a fictional vault protocol that runs its own deposit flow into ERC-4626 vaults on Base and adds Rabbithole time-based incentives on top with [`@boostxyz/tbi-sdk`](https://www.npmjs.com/package/@boostxyz/tbi-sdk), the way a protocol adds an external rewards distributor: an extra APY shown on each vault, a page to see rewards earned, and claiming. You own the product and the deposit; Rabbithole pays extra rewards for holding your vault's shares.

Live demo: [sdk-demo.rabbithole.gg](https://sdk-demo.rabbithole.gg), running on Rabbithole's staging campaigns.

The vaults it lists are real ERC-4626 vaults on Base: four Superform SuperVaults (NVIDIA, Alphabet, Tesla and Apple), which take Coinbase tokenized stocks (NVDAc, GOOGLc, TSLAc, AAPLc). The app is not affiliated with Superform and does not use its branding. SuperVaults redeem asynchronously (ERC-7540), so this app only deposits; withdrawals link to each vault's page on Superform.

What it shows:

- **Vault list** (`/`): each vault with its underlying asset, TVL and APY. The APY is the vault's own (`protocolApyBps`), with the Rabbithole rewards as a separate "+X% rewards" chip (`boostApyBps`; "+up to 10% rewards · rewards start in 44m" before a campaign starts, from its APY cap) and any incentive the vault's own protocol pays as a small line beneath. Nothing is added together. Campaigns are matched to vaults from SDK data, by the campaign's target address and event chain. Above the list, a rewards banner sums up the live campaigns ("+10% extra APY on every vault, paid in BTUSD · 196 days left") and, with a wallet connected, a strip shows its deposits in USD, rewards earned and claimable now with a claim-all button. Each row has a 30-day price sparkline from wide screens up, and below the list a live feed shows the latest deposits and withdrawals worth $1 or more.
- **Vault page** (`/vaults/[slug]`): TVL, APY with the rewards chip, and the wallet's position; a short rewards callout ("Up to 10% extra APY in BTUSD rewards on this vault until …", what the wallet has earned with a link to claim, fine print for restricted countries, eligibility only when the wallet does not qualify; a visitor from a restricted country sees a notice instead, see [Restricted countries](#restricted-countries)); a Price / APY / TVL chart with 7D / 30D / All ranges; and the deposit form: pay with the vault's own asset (the protocol's own deposit: approve, then `deposit`) or with USDC or ETH on Base, which the Rabbithole Forwarder swaps into the asset and deposits for the user, priced live as you type.
- **Rewards** (`/rewards`): total claimable now in USD with a claim-all button, then one row per vault: earned, claimable now, pending with when rewards next update, claimed. Below that, "Vault incentives" lists what the vaults' own protocol pays on top (sUP, from Superform) with its own claim button, then the claim history. Claim buttons show the amount claimable now ("Claim 12.34 BTUSD"), or say why there is nothing to claim. A click switches the wallet to the reward chain if needed, dry-runs the claim, sends it and waits for the receipt; the button then reads "✓ Claimed". Add `?address=0x…` to view any wallet read-only.

## Run it

Requires Node 20.9+ and pnpm.

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Other scripts:

```bash
pnpm build && pnpm start   # production build
pnpm typecheck             # tsc --noEmit
pnpm lint                  # eslint
pnpm check:sdk [wallet] [chainId:txHash]   # the SDK reads the app relies on, printed from the terminal
```

Connect any browser wallet (the app uses wagmi's injected connector only, so there is no WalletConnect project id to set up).

## Staging setup

The defaults point at Rabbithole's **staging** API (`https://api-tbi-staging.boost.xyz`). Staging campaigns track real positions on mainnet chains but pay rewards in a test token on a testnet, so the app spans two chains:

| | Chain | What happens there |
| --- | --- | --- |
| Deposits | Base (8453) | Real vault shares, real tokenized stocks |
| Rewards and claims | Base Sepolia (84532) | Test reward token (BTUSD), claimed through the TBI Manager |

The wallet needs Base to deposit and Base Sepolia to claim. Buttons name the action, and clicking one asks the wallet to switch networks first when it is on the other chain (never on page load). Base Sepolia ETH for claim gas comes from any Base Sepolia faucet.

The campaigns (84532:291–294) start on 2026-12-15 at 22:00 UTC. Until then they are `pending`: the chip shows the APY cap and a countdown, deposits are made but not counted, and nothing is claimable.

## Configuration

Everything configurable is in [`src/config.ts`](src/config.ts). Each value can be overridden at build time with an environment variable:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_TBI_API_URL` | `https://api-tbi-staging.boost.xyz` | TBI API. Leave the SDK's own default (production) when you go live |
| `NEXT_PUBLIC_TBI_BUDGET` | `0x0f83A8601C0fa459Fe693158668a90216A48E0B6` | Budget account that funds this protocol's campaigns; the SDK client is scoped to it |
| `NEXT_PUBLIC_TBI_REF_ID` | `sdk-demo` | Partner attribution id from Rabbithole: sent with every API call and appended to the transactions the app sends (claims, and the vault's own deposit) as the ERC-8021 code `rabbithole:<refId>` |
| `NEXT_PUBLIC_BASE_RPC_URL` | unset | Fallback Base RPC. Base's public RPC is used first for vault reads, deposits and the chart history; requests it rate-limits or fails go here, so a paid RPC only carries the overflow. It must serve state at old blocks (archive) for the charts |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | unset | Fallback Base Sepolia RPC, used the same way, for waiting on claim receipts |
| `BASE_LOGS_RPC_URL` | `https://base-rpc.publicnode.com` | Server-only. Base RPC for the activity feed's `eth_getLogs` (Base's public RPC refuses log queries). It must serve 50,000-block ranges |
| `CLAIM_RELAYER_PRIVATE_KEY` | unset | Server-only. Key of a wallet funded with Base Sepolia ETH that sends claims for wallets without gas (see [Claims without gas](#claims-without-gas)). Unset, those wallets get "Claims without gas aren't set up on this server." |
| `DEV_VISITOR_COUNTRY` | unset | `pnpm dev` only: the visitor's country (e.g. `US`), standing in for the host's geolocation header, which a local server doesn't get. Ignored in production builds |

The vault list is `VAULTS` in the same file: an address, a display name, a chain and how withdrawals work. Nothing else is hardcoded. The underlying asset and its symbol and decimals, and the share token's symbol and decimals, are read from the chain (`asset()`, `symbol()`, `decimals()`), and each vault's campaign is found in SDK data. To swap in other ERC-4626 vaults, edit that list. `withdraw` is one of:

- `redeem`: standard ERC-4626 `redeem(shares, receiver, owner)`.
- `external`: deposit-only in this app, for vaults that redeem asynchronously (ERC-7540 `requestRedeem`). The withdraw tab sends users to `withdrawUrl`.

## How the app uses the SDK

The SDK is framework-agnostic. The app wraps its calls in TanStack Query hooks and passes wagmi's viem `WalletClient` to the claim helpers.

| SDK call | Where | What for |
| --- | --- | --- |
| `createTbiClient({ baseUrl, refId, scope: { budget } })` | [`src/lib/tbi.ts`](src/lib/tbi.ts) | One client for the app. The `scope` keeps lists, rewards, claim-all and claim history to this protocol's campaigns |
| `campaigns.list({ status, userAddress })` | [`src/lib/queries.ts`](src/lib/queries.ts) `useCampaigns` | Every campaign in scope, with `userPosition` (eligibility) for the connected wallet; paged until `total` |
| `campaigns.get(id)` | `useCampaignsById` | Campaigns a wallet has rewards in that discovery leaves out |
| `rewards.forUser(address)` | `useUserRewards`, `summarizeRewards` | `claimableNow`, `accruedPending`, their USD values and `claimability.nextExpectedAt`, rows added up per campaign |
| `claims.statuses(address, ids)` | `useClaimStatuses` | `alreadyClaimed` per campaign |
| `claims.history(address, { cursor })` | `useClaimHistory`, [`claim-history.tsx`](src/components/claim-history.tsx) | Past claims, paged by cursor; polled while a claim this session sent is not in it yet |
| `claim.simulate`, `claim` | [`claim-controls.tsx`](src/components/claim-controls.tsx) `ClaimButton` | Claim one vault's rewards; the click dry-runs the claim before sending it, and a claim that would revert stops with its reason |
| `claimAll.simulate`, `claimAll({ ids })` | `ClaimButton` | The same for a vault with more than one campaign (an ended one and a live one) |
| `claimAll.simulate`, `claimAll({ chainId })` | `ClaimAllButton` | Claim everything claimable on a reward chain in one Multicall3 transaction |
| `claims.build(address, { chainId, ids })` | [`api/claims/relay/route.ts`](src/app/api/claims/relay/route.ts) | Server-side: the claim transaction for a wallet without gas, which this app's relayer sends and pays for |
| `forwarder.quoteDeposit` | [`routed-deposit.tsx`](src/components/routed-deposit.tsx) | Prices a deposit paid with another token as the user types: what it deposits, price impact, route fee |
| `forwarder.buildRoutedDeposit` | `RoutedDeposit` | Builds that deposit fresh on click: an approval when needed, then one transaction that swaps and deposits for the user |
| `rewards.thirdParty(address)` | `useThirdPartyRewards`, [`vault-incentives.tsx`](src/components/vault-incentives.tsx) | The wallet's rewards from the vaults' own incentive program, per token: claimable now and pending. Matched to the vaults' `incentiveRewards` by chain and token address |
| `rewards.claimThirdParty.simulate`, `rewards.claimThirdParty({ token })` | `VaultIncentives` | Claims one of those tokens on its own chain (Base): fetches a fresh proof, dry-runs, sends from the rewarded wallet |
| `transactions.status(chainId, hash, { address, campaignId })` | `useTransactionStatus`, [`tx-tracker.tsx`](src/components/tx-tracker.tsx) | Follows deposits: the receipt, then whether the deposit is earning |

Matching campaigns to vaults is in [`src/lib/campaigns.ts`](src/lib/campaigns.ts): a campaign rewards a vault when `campaign.target.chainId` (the event chain, Base) and `campaign.target.address` equal the vault's. `campaign.id.chainId` is the reward chain (Base Sepolia), where claims go. The rewards page groups campaigns by vault in [`src/lib/reward-groups.ts`](src/lib/reward-groups.ts).

A deposit in the vault's own asset is the protocol's own transaction and does not go through the SDK; it is plain wagmi calls in [`position-panel.tsx`](src/components/position-panel.tsx), with on-chain reads in [`src/lib/vault-reads.ts`](src/lib/vault-reads.ts). A deposit paid with another token (`PAY_WITH` in [`src/config.ts`](src/config.ts): USDC and ETH on Base) goes through `tbi.forwarder`, which needs the vault registered as a Forwarder target (`tbi.forwarder.targets()`; these four are). The shares are minted to the user either way, so both earn rewards. The SDK can also bridge in from other chains (`buildRoutedDeposit` with another `fromChainId`) and build withdrawals (`campaigns.buildWithdraw`); this app does neither.

A few things worth copying:

- APYs are kept apart. `protocolApyBps` is the vault's own yield, `boostApyBps` is what the Rabbithole campaign pays, and `incentiveApyBps` (the small line under the vault's APY) is a program the vault's protocol runs itself. None of them is added to another.
- A pending campaign has no `boostApyBps`. The chip shows the campaign's APY cap from `modes.apyCap` instead ("+up to 10%").
- `claimableNow` is what a claim pays; `accruedPending` waits for the next update, about every four hours. The rewards page shows both, never `claimable` alone.
- The API learns of a claim a minute or so after it lands, and until then still reports it as claimable. Every claim button runs as a TanStack Query mutation under one key ([`src/lib/claims.ts`](src/lib/claims.ts)), so the rewards page, the portfolio strip and the vault page read the confirmed claims with `useMutationState`, take them off what is claimable, and list them in the history as indexing until `claims.history` returns them; then the rewards data is refetched.
- Vault incentives (`incentiveRewards`, `rewards.thirdParty`) are kept apart from the Rabbithole rewards: another payer, claimed on Base rather than the reward chain, with amounts per token across everything the wallet earned in it rather than per vault, and no USD price. The section shows only the tokens the vaults list, and only when the wallet holds one of those vaults or has earned one.
- Attribution: the client's `refId` tags the SDK's claim transactions (`claim`, `claimAll`) with `rabbithole:sdk-demo` on its own, and the vault's own deposit appends `attributionDataSuffix(refId)` to its calldata ([`position-panel.tsx`](src/components/position-panel.tsx)), so Rabbithole can count both on-chain. A deposit paid with another token is the aggregator's transaction and carries no tag; approvals aren't tagged either.
- The SDK returns `bigint` amounts and `Date`s. They live in TanStack Query's in-memory cache only; nothing is persisted, so no bigint serializer is needed.

## Claims without gas

Claims are made on Base Sepolia, and a wallet with next to no Base Sepolia ETH (under 0.00001) can't pay the gas. For those wallets the same claim button has this app's server send the claim instead ([`src/lib/relay-claim.ts`](src/lib/relay-claim.ts), [`api/claims/relay/route.ts`](src/app/api/claims/relay/route.ts)); the button looks and behaves the same either way.

- The TBI Manager pays the rewarded address whoever sends the claim, so the relayer can only ever deliver rewards to their owner.
- The server builds the claim with `tbi.claims.build`, tagged with the app's refId like the wallet's own claims, dry-runs it from the relayer, then sends it and returns the hash. The client waits for the receipt and shows the claim like any other.
- Limits: 5 claims per wallet per UTC day, and 0.01 ETH of gas per day in all. They're kept in the server's memory, so a restart resets them and each serverless instance keeps its own: fine for a demo few people use. Claims are refused for a visitor from a restricted country, as in the UI.

To turn it on, create a wallet for the relayer (`cast wallet new`), fund it with a little Base Sepolia ETH, and set `CLAIM_RELAYER_PRIVATE_KEY` in `.env.local` and on the host.

## Restricted countries

A campaign's `metadata.restrictedCountries` lists the countries Rabbithole doesn't let visitors deposit from (the staging campaigns list `US`). It goes by where the visitor is, not their nationality. This demo turns deposits and claims off for those visitors:

- The root layout reads the visitor's country from the host's geolocation header ([`src/lib/visitor-country.ts`](src/lib/visitor-country.ts): Vercel's `x-vercel-ip-country`, Cloudflare's `cf-ipcountry`) and hands it to client components through a context ([`src/lib/region.tsx`](src/lib/region.tsx)).
- A campaign restricts the visitor only when their country is known and in its list. An unknown country (no header, Cloudflare's `XX`, Tor) is served, as the API serves it.
- On a restricted visitor's first visit, a modal says deposits and rewards aren't available in their location; it closes only through "I understand", remembered per browser and country in `localStorage` ([`region-notice.tsx`](src/components/region-notice.tsx)).
- For a restricted visitor the "+X% rewards" chip, the rewards banner and the copy promising rewards are gone. The vault page's deposit tab says deposits aren't available in their region, and its rewards callout says the same of the rewards. Rewards the wallet already earned stay visible, but every claim button (the rewards page and its vault incentives, the portfolio strip, the vault page) is greyed out, with the reason on hover ([`region-locked.tsx`](src/components/region-locked.tsx)). Withdrawals still link to Superform.
- These are this app's choices. The API only refuses what it builds for a restricted country, Forwarder deposits; it still serves claims, and a deposit straight into the vault never reaches it.
- The API enforces the same list on Forwarder deposits: `forwarder.quoteDeposit` and `buildRoutedDeposit` throw a `TbiApiError` with code `COUNTRY_RESTRICTED` (HTTP 451) for a restricted country, read from the IP address of the browser making the call. The app shows it as "Not available in your region." ([`src/lib/errors.ts`](src/lib/errors.ts)).

A local `pnpm dev` gets no geolocation header, so every visitor is served. To see the restricted view, start it with `DEV_VISITOR_COUNTRY=US pnpm dev`. The API still judges Forwarder quotes by your real location.

## Vault charts

The vault page chart comes from this app's own route handler, [`src/app/api/vaults/[slug]/history/route.ts`](src/app/api/vaults/[slug]/history/route.ts), backed by [`src/lib/vault-history.ts`](src/lib/vault-history.ts). Nothing here comes from the SDK:

- One sample per UTC midnight, back to the vault's first deposit (up to 120 days): `convertToAssets` for the share price and `totalAssets`, in one Multicall3 call per day at a historical block. Base's block time has changed (2 s, now 200 ms), so the block for each day is found by interpolating between block timestamps rather than stepping a fixed number of blocks.
- APY is the share price's growth over the trailing 7 days, annualized.
- Price is the underlying token's daily USD price from DefiLlama (`coins.llama.fi/chart`, through Next's fetch cache for an hour); TVL is `totalAssets × price`.
- A past day's on-chain values never change, so each vault's samples are stored per UTC day in Next's data cache (`unstable_cache`, never expiring) and a new day extends the newest stored day in the window, however long ago the last visit was. RPC cost: nothing once today is stored, about one `eth_call` and ten block lookups per vault when a new day starts, and roughly one `eth_call` per day of history only on an empty cache (about 360 for the four vaults). Requests for a vault whose history is being built share that build, and at most four RPC requests run at once, so a cold start stays under rate limits.
- Reads go to Base's public RPC first (it serves old block state) and fall back to `NEXT_PUBLIC_BASE_RPC_URL` on rate limits. A read that fails on both, after retries, fails the request instead of being stored, so a rate limit can't leave a chart cut short.
- `unstable_cache` skips its read when called inside another `unstable_cache`, so the stored days are read at the top level of the request, never from inside another cached function.

The chart uses [Recharts](https://recharts.github.io/).

## Files

```
src/config.ts                          API URL, budget scope, refId, RPCs, vault list
src/lib/tbi.ts                         the SDK client
src/lib/queries.ts                     TanStack Query hooks around SDK reads, transaction polling, vault history and activity
src/lib/claims.ts                      claims sent this session that the API has not indexed yet
src/lib/campaigns.ts                   campaign ↔ vault matching, status order
src/lib/reward-groups.ts               rewards page rows, one per vault
src/lib/vault-reads.ts                 on-chain vault metadata and positions (wagmi)
src/lib/vault-history.ts               server-side daily share price, TVL and price history
src/lib/vault-activity.ts              server-side latest deposits and withdrawals, from vault events
src/lib/wagmi.ts                       wagmi config: Base + Base Sepolia, injected connector, cookie SSR
src/lib/visitor-country.ts             server-side visitor country from the host's geolocation header
src/lib/region.tsx                     the visitor's country on the client
src/lib/restrictions.ts                whether a campaign restricts a country
src/lib/relay-claim.ts                 when a claim goes through this app's relayer, and the call to it
src/app/                               pages: vault list, vault page, rewards; api/vaults/[slug]/history, api/activity, api/claims/relay
src/components/                        UI; claim-controls.tsx holds the claim flow, tx-tracker.tsx follows deposits
scripts/check-sdk.ts                   terminal check of the SDK reads against the configured API
```

## SDK version

`package.json` installs `@boostxyz/tbi-sdk` from npm, pinned to an exact version like every other dependency. To move to a newer release:

```bash
pnpm add --save-exact @boostxyz/tbi-sdk@<version>
```

The SDK needs `viem` `>=2.21.3 <3` as a peer dependency.
