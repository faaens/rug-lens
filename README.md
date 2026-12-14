# Rug Lens

**Scan a Solana token before you buy it.**

Point your phone's camera at a token QR code, or paste an address or a pump.fun, GeckoTerminal, DEX Screener, Birdeye, Jupiter or Solscan link (pool links are resolved to their token through CoinGecko; referral parameters are ignored). In a few seconds Rug Lens says, in plain words, whether the token can hurt you: **Don't buy**, **Risky** or **No red flags**, with the reasons. Then it can log the check onchain with your wallet, so you have proof of what you saw and when.

It is built for the moment that only happens on a phone: someone shows you a token at a meetup, in a chat or on a screen, and you have ten seconds to decide.

**Download the APK:** [latest release](https://github.com/fogvale/rug-lens/releases/latest) (Android 8+, works on Seeker and any Android phone with a Solana wallet).

| Home | Verdict | Signed receipt |
| --- | --- | --- |
| ![Home screen](screenshots/home.png) | ![Verdict for a fresh pump.fun token](screenshots/verdict.png) | ![Receipt signed through Mobile Wallet Adapter](screenshots/wallet.png) |

## What it checks

- **Mint rules, read from Solana:** can the creator still print more tokens or freeze yours? Token-2022 traps such as a permanent delegate (someone can take tokens out of your wallet), transfer hooks, transfer fees in force, non-transferable tokens, default-frozen accounts and paused transfers.
- **Market, from CoinGecko:** how much money is in the main pool (where this token is the base asset), the 24-hour price change, buys with zero sells, and how old the market is.
- **Trade tape, from CoinGecko:** the last 300 trades of the main pool. It flags volume from wallets that both buy and sell (how fake volume is usually made) and buying concentrated in three wallets.
- **Holders and trust:** top-10 holder share, the GeckoTerminal trust score and CoinGecko's honeypot flag. A trust score is shown as reassurance only when nothing above contradicts it.
- **Listed is not a free pass:** a CoinGecko listing softens issuer powers only for known stablecoins and wrapped assets (USDC, USDT, PYUSD and similar). For any other listed token, a live mint or freeze authority, or more than 90% of the supply in ten wallets, still makes it Risky (unlisted tokens warn from 60%).

If any part of the check fails or has too little data (no holder data, fewer than 20 recent trades), the app says which part is missing and does not show "No red flags".

## How Coingecko API is used

Rug Lens calls CoinGecko's keyless public onchain API (GeckoTerminal), `https://api.geckoterminal.com/api/v2/networks/solana`. No API key exists anywhere in the app or the repo, so none can leak from the APK.

| Endpoint | What for |
| --- | --- |
| `GET /tokens/{mint}?include=top_pools` | Price, FDV, CoinGecko listing, and the main pool: liquidity, 24-hour change, buys and sells, pool age. |
| `GET /tokens/{mint}/info` | Top-10 holder share, GeckoTerminal trust score, honeypot flag, CoinGecko coin ID. |
| `GET /pools/{pool}/trades` | The last 300 trades, for the wash-trading and buyer-concentration checks (skipped for CoinGecko-listed tokens). |

Every result card says "Data: CoinGecko API (GeckoTerminal)" and links to the token's GeckoTerminal page.

## How Solana is used

- **Mint account read:** `getAccountInfo` (jsonParsed) on Solana mainnet returns the mint and freeze authorities and the Token-2022 extensions.
- **Mobile Wallet Adapter / Seeker Connect:** the app was scaffolded from the official Solana Mobile template (`npx solana-mobile@latest create`, `expo-kit-minimal`). "Connect wallet" authorizes through MWA, and "Log this check onchain" builds a Memo-program transaction with the token, verdict, liquidity, number of red flags and time (`rug-lens v1 <mint> <VERDICT> liq=<usd> flags=<n> at=<iso time>`), which your wallet signs and sends. The app waits for the network to confirm the transaction before it says "Logged onchain", and links to it in the explorer. Receipts go to devnet by default, so trying it costs only a devnet fee; the "switch to Mainnet" link under the header moves them to mainnet. "Share the full receipt" sends the memo text, the signer and the signature or transaction to any app.
- **No SOL for the fee?** The app asks the wallet to sign the same receipt as a message instead, which is free and still proves which wallet saw which verdict.

The memo holds no personal data: only the token address, the verdict and the time.

## Run it yourself

```bash
npm ci
npx vitest run lib utils          # risk rules and helpers
npx expo prebuild -p android
cd android && ./gradlew assembleRelease
```

The GitHub Actions workflow `.github/workflows/apk.yml` runs the type check and tests and builds the release APK on every push to `main` that changes code (README and screenshot-only pushes are skipped) and on every `v*` tag, whose APK is attached to the GitHub release. To try the wallet flow without a real wallet, install Solana Mobile's Fake Wallet on an emulator (see `e2e/README.md`).

## Files

- `app/index.tsx`: the one screen (camera scan, paste, verdict, wallet actions).
- `lib/risk.ts`: the verdict rules, `lib/risk.test.ts`: their tests.
- `lib/gecko.ts`: CoinGecko onchain API calls. `lib/mint.ts`: Solana mint read. `lib/check.ts`: one check and its memo text.
- `components/seeker-wallet-provider.tsx`: Mobile Wallet Adapter / Seeker Connect, from the template.

## Limits

- A quick safety check, not financial advice. A token with no red flags can still go to zero.
- The free CoinGecko API is rate-limited; when it is busy the app waits and retries.
- Trade checks use the last 300 trades only and need at least 20 of them.

Built during the Long Tail hackathon (December 2026). Apache-2.0 licence (from the Solana Mobile template).
