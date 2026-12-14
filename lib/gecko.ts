// CoinGecko onchain API (GeckoTerminal), keyless: no API key ships in the APK.
import { PoolFacts, TokenFacts, tradeForensics } from './risk'

const API = 'https://api.geckoterminal.com/api/v2/networks/solana'
const num = (v: unknown) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function get(path: string): Promise<any | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(API + path, { headers: { Accept: 'application/json' } })
    if (r.status === 429) {
      await sleep(8000 * (attempt + 1))
      continue
    }
    if (r.status === 404) return null
    if (!r.ok) throw new Error('CoinGecko API error ' + r.status)
    return r.json()
  }
  throw new Error('CoinGecko is busy. Try again in a minute.')
}

function pool(a: any, dex?: string): PoolFacts {
  const tx = a.transactions || {}
  return {
    address: a.address,
    dex: dex ?? '',
    liquidityUsd: num(a.reserve_in_usd),
    createdAt: a.pool_created_at ?? null,
    change24h: num((a.price_change_percentage || {}).h24),
    buys1h: (tx.h1 || {}).buys || 0,
    sells1h: (tx.h1 || {}).sells || 0,
    buys24h: num((tx.h24 || {}).buys),
    sells24h: num((tx.h24 || {}).sells),
  }
}

export async function tokenFacts(mint: string, onStep?: (s: string) => void): Promise<Omit<TokenFacts, 'rules'>> {
  onStep?.('Price and main market')
  const d = await get(`/tokens/${mint}?include=top_pools`)
  if (!d) return { mint, priceUsd: null, listed: false, pool: null }
  const a = d.data.attributes
  const pools: Record<string, any> = {}
  for (const p of d.included || []) pools[p.id] = p
  // Use a pool where this token is the base asset, so price moves and buy/sell counts are about this token.
  const tops = (d.data.relationships?.top_pools?.data || []).map((x: any) => pools[x.id]).filter(Boolean)
  const tp = tops.find((p: any) => p.relationships?.base_token?.data?.id === 'solana_' + mint) ?? null
  const facts: Omit<TokenFacts, 'rules'> = {
    mint,
    symbol: a.symbol,
    name: a.name,
    image: a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
    priceUsd: num(a.price_usd),
    fdvUsd: num(a.fdv_usd),
    listed: !!a.coingecko_coin_id,
    pool: tp ? pool(tp.attributes, tp.relationships?.dex?.data?.id) : null,
  }
  onStep?.('Holders and trust score')
  facts.missing = []
  const info = await get(`/tokens/${mint}/info`).catch(() => null)
  if (!info) facts.missing.push('CoinGecko had no holder or trust-score data for it, so part of the check is missing.')
  const ia = info?.data?.attributes || {}
  facts.gtScore = num(ia.gt_score)
  facts.top10Pct = num(ia.holders?.distribution_percentage?.top_10)
  facts.honeypot = ia.is_honeypot ?? null
  if (ia.coingecko_coin_id) facts.listed = true
  if (facts.pool && !facts.listed) {
    onStep?.('Last 300 trades')
    const tr = await get(`/pools/${facts.pool.address}/trades`).catch(() => null)
    const rows = (tr?.data || []).map((t: any) => ({ wallet: t.attributes.tx_from_address, kind: t.attributes.kind, usd: Number(t.attributes.volume_in_usd) }))
    facts.trades = tradeForensics(rows)
    if (!rows.length) facts.missing.push('No recent trades found in its main pool, so the trading check is missing.')
  }
  return facts
}
