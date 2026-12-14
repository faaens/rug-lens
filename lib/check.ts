import { judge, TokenFacts, Verdict } from './risk'
import { tokenFacts } from './gecko'
import { mintRules } from './mint'

export interface CheckResult {
  facts: TokenFacts
  verdict: Verdict
  checkedAt: string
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
