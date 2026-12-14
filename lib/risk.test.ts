import { describe, expect, it } from 'vitest'
import { extractMint, extractTarget, judge, PoolFacts, tradeForensics, usd } from '@/lib/risk'
import { receiptMemo } from '@/lib/check'

const NOW = Date.parse('2026-12-14T12:00:00Z')
const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const deep: PoolFacts = { address: 'p', dex: 'raydium', liquidityUsd: 2e6, createdAt: '2024-01-01T00:00:00Z', change24h: 1, buys1h: 10, sells1h: 9, buys24h: 500, sells24h: 480 }
const clean = { mintAuthority: null, freezeAuthority: null, extensions: [], program: 'Tokenkeg' }

describe('judge', () => {
  it('passes a listed token with a deep market', () => {
    expect(judge({ mint: MINT, priceUsd: 1, listed: true, gtScore: 90, rules: clean, pool: deep }, NOW).level).toBe('ok')
  })
  it('says don’t buy when the creator can still print', () => {
    const v = judge({ mint: MINT, priceUsd: 1, listed: false, rules: { ...clean, mintAuthority: 'X' }, pool: deep }, NOW)
    expect(v.label).toBe('Don’t buy')
  })
  it('treats issuer powers on a listed stablecoin as information', () => {
    const v = judge({ mint: MINT, symbol: 'USDC', priceUsd: 1, listed: true, rules: { ...clean, mintAuthority: 'X', freezeAuthority: 'Y' }, pool: deep }, NOW)
    expect(v.level).toBe('ok')
  })
  it('does not let a listing excuse a freeze authority or concentrated holders', () => {
    expect(judge({ mint: MINT, symbol: 'MEME', priceUsd: 1, listed: true, rules: { ...clean, freezeAuthority: 'Y' }, pool: deep }, NOW).level).toBe('warn')
    expect(judge({ mint: MINT, symbol: 'MEME', priceUsd: 1, listed: true, top10Pct: 99, rules: clean, pool: deep }, NOW).level).toBe('warn')
    expect(judge({ mint: MINT, symbol: 'JUP', priceUsd: 1, listed: true, top10Pct: 65, rules: clean, pool: deep }, NOW).level).toBe('ok')
  })
  it('never says no red flags on a handful of trades or no holder data', () => {
    const few = tradeForensics([{ wallet: 'a', kind: 'buy', usd: 5 }])
    expect(judge({ mint: MINT, priceUsd: 1, listed: false, gtScore: 80, top10Pct: 20, rules: clean, pool: deep, trades: few }, NOW).level).toBe('warn')
    expect(judge({ mint: MINT, priceUsd: 1, listed: false, rules: clean, pool: deep }, NOW).level).toBe('warn')
  })
  it('flags a permanent delegate', () => {
    const v = judge({ mint: MINT, priceUsd: 1, listed: false, rules: { ...clean, extensions: ['permanentDelegate'] }, pool: deep }, NOW)
    expect(v.level).toBe('bad')
  })
  it('flags no market, thin markets and buys without sells', () => {
    expect(judge({ mint: MINT, priceUsd: null, listed: false, rules: clean }, NOW).level).toBe('bad')
    expect(judge({ mint: MINT, priceUsd: 1, listed: false, rules: clean, pool: { ...deep, liquidityUsd: 900 } }, NOW).level).toBe('bad')
    expect(judge({ mint: MINT, priceUsd: 1, listed: false, rules: clean, pool: { ...deep, sells24h: 0 } }, NOW).level).toBe('bad')
  })
  it('warns when the rules could not be read', () => {
    expect(judge({ mint: MINT, priceUsd: 1, listed: true, rules: null, pool: deep }, NOW).level).toBe('warn')
  })
  it('catches wash trading and demotes the trust score', () => {
    const trades = tradeForensics(
      Array.from({ length: 60 }, (_, i) => ({ wallet: 'w' + (i % 2), kind: i % 4 < 2 ? 'buy' : 'sell', usd: 100 })),
    )
    const v = judge({ mint: MINT, priceUsd: 1, listed: false, gtScore: 84, rules: clean, pool: deep, trades }, NOW)
    expect(v.level).toBe('bad')
    expect(v.reasons.some((r) => r.level === 'ok' && r.text.includes('trust score'))).toBe(false)
  })
})

describe('extractMint', () => {
  it('reads bare addresses, pay links and explorer links', () => {
    expect(extractMint(MINT)).toBe(MINT)
    expect(extractMint(`solana:9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin?amount=1&spl-token=${MINT}`)).toBe(MINT)
    expect(extractMint(`https://pump.fun/coin/${MINT}`)).toBe(MINT)
    expect(extractMint(`https://www.geckoterminal.com/solana/tokens/${MINT}`)).toBe(MINT)
    expect(extractMint('hello world')).toBeNull()
    // a referral address in the query must not win over the coin in the path
    expect(extractMint(`https://pump.fun/coin/${MINT}?ref=9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin`)).toBe(MINT)
    expect(extractTarget(`https://dexscreener.com/solana/9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin`)).toEqual({ address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', kind: 'pool' })
  })
})

describe('receipt memo', () => {
  it('holds only the token, verdict, liquidity and time', () => {
    const facts = { mint: MINT, priceUsd: 1, listed: true, rules: clean, pool: deep }
    const memo = receiptMemo({ facts, verdict: judge(facts, NOW), checkedAt: '2026-12-14T12:00:00.000Z' })
    expect(memo).toBe(`rug-lens v1 ${MINT} NO_RED_FLAGS liq=2000000 flags=0 at=2026-12-14T12:00:00.000Z`)
    expect(memo.length).toBeLessThan(200)
  })
})

it('formats dollars', () => {
  expect([usd(0.5), usd(4500), usd(2.5e6)]).toEqual(['<$1', '$4,500', '$2.50M'])
})
