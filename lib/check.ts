import { judge, TokenFacts, Verdict } from './risk'
import { get, tokenFacts } from './gecko'
import { mintRules } from './mint'

export interface CheckResult {
  facts: TokenFacts
  verdict: Verdict
  checkedAt: string
}

// A pool address (from a DEX Screener or GeckoTerminal pool link) is turned into its token's mint.
export async function resolveMint(address: string, kind: 'mint' | 'pool' | 'unknown'): Promise<string> {
  if (kind === 'mint') return address
  if (kind === 'unknown' && (await mintRules(address))) return address
  const d = await get(`/pools/${address}`).catch(() => null)
  const base: string | undefined = d?.data?.relationships?.base_token?.data?.id
  if (base?.startsWith('solana_')) return base.slice('solana_'.length)
  if (kind === 'pool') throw new Error('CoinGecko does not know this pool.')
  return address // not a pool either: check it as a token, and the result will say what is missing
}

export async function checkToken(mint: string, onStep?: (s: string) => void): Promise<CheckResult> {
  onStep?.('Mint rules on Solana')
  const [rules, facts] = await Promise.all([mintRules(mint), tokenFacts(mint, onStep)])
  const all: TokenFacts = { ...facts, rules }
  return { facts: all, verdict: judge(all), checkedAt: new Date().toISOString() }
}

// The text written onchain when the user logs a check: short, public and free of personal data.
export function receiptMemo(r: CheckResult): string {
  const v = r.verdict.level === 'bad' ? 'DONT_BUY' : r.verdict.level === 'warn' ? 'RISKY' : 'NO_RED_FLAGS'
  const liq = r.facts.pool?.liquidityUsd
  return `rug-lens v1 ${r.facts.mint} ${v} liq=${liq == null ? 'none' : Math.round(liq)} flags=${r.verdict.reasons.filter((x) => x.level === 'bad').length} at=${r.checkedAt}`
}
