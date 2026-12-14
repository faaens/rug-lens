// Plain-language "should I buy this?" rules for one Solana token. Pure: no network, unit-tested.

export type Level = 'bad' | 'warn' | 'ok' | 'info'
export interface Reason {
  level: Level
  text: string
}
export interface MintRules {
  mintAuthority: string | null
  freezeAuthority: string | null
  extensions: string[]
  paused?: boolean
  program: string
}
export interface PoolFacts {
  address: string
  dex: string
  liquidityUsd: number | null
  createdAt: string | null
  change24h: number | null
  buys1h: number
  sells1h: number
  buys24h: number | null
  sells24h: number | null
}
export interface TradeFacts {
  trades: number
  wallets: number
  top3BuyShare: number
  roundtripShare: number
  sellShare: number
}
export interface TokenFacts {
  mint: string
  symbol?: string
  name?: string
  image?: string | null
  priceUsd: number | null
  fdvUsd?: number | null
  listed: boolean
  gtScore?: number | null
  top10Pct?: number | null
  honeypot?: string | null
  rules?: MintRules | null
  pool?: PoolFacts | null
  trades?: TradeFacts | null
  missing?: string[]
}
export interface Verdict {
  level: 'bad' | 'warn' | 'ok'
  label: 'Don’t buy' | 'Risky' | 'No red flags'
  reasons: Reason[]
}

export const RISKY_EXTENSIONS: Record<string, string> = {
  permanentDelegate: 'one address can take tokens out of any wallet, including yours',
  transferHook: 'every transfer runs the creator’s own program, which can block your sale',
  transferFeeConfig: 'a fee is taken every time the token moves',
  nonTransferable: 'the token cannot be sent or sold',
  defaultAccountState: 'new holders start frozen',
  pausableConfig: 'the creator can pause all transfers',
}

const LIQ_DANGER = 5_000
const LIQ_THIN = 50_000
const WASH_SHARE = 75
const TOP3_BUY_SHARE = 60
const TOP10 = 60
const DROP_24H = -50
const YOUNG_HOURS = 24

export function usd(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return '—'
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B'
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M'
  if (v >= 1000) return '$' + Math.round(v).toLocaleString('en-US')
  if (v >= 1) return '$' + v.toFixed(2)
  return '<$1'
}

export function tradeForensics(trades: { wallet: string; kind: string; usd: number }[]): TradeFacts {
  const by = new Map<string, { buy: number; sell: number }>()
  let total = 0
  let sells = 0
  for (const t of trades) {
    const v = Number(t.usd) || 0
    total += v
    const w = by.get(t.wallet) ?? { buy: 0, sell: 0 }
    if (t.kind === 'sell') {
      w.sell += v
      sells += v
    } else w.buy += v
    by.set(t.wallet, w)
  }
  const buys = [...by.values()].map((w) => w.buy).sort((a, b) => b - a)
  const buyTotal = buys.reduce((a, b) => a + b, 0)
  let roundtrip = 0
  for (const w of by.values()) if (w.buy && w.sell) roundtrip += 2 * Math.min(w.buy, w.sell)
  return {
    trades: trades.length,
    wallets: by.size,
    top3BuyShare: buyTotal ? (100 * buys.slice(0, 3).reduce((a, b) => a + b, 0)) / buyTotal : 0,
    roundtripShare: total ? (100 * roundtrip) / total : 0,
    sellShare: total ? (100 * sells) / total : 0,
  }
}

export function judge(t: TokenFacts, now = Date.now()): Verdict {
  const reasons: Reason[] = []
  const add = (level: Level, text: string) => reasons.push({ level, text })
  const r = t.rules

  if (!r) add('warn', 'Couldn’t read the token’s rules from Solana, so this check is incomplete.')
  else {
    if (r.mintAuthority)
      add(t.listed ? 'info' : 'bad', t.listed ? 'The issuer can create more tokens (normal for big listed tokens).' : 'The creator can still print more of it.')
    if (r.freezeAuthority)
      add(t.listed ? 'info' : 'bad', t.listed ? 'The issuer can freeze wallets (normal for stablecoins).' : 'The creator can freeze your tokens so you can’t sell.')
    for (const e of r.extensions) if (RISKY_EXTENSIONS[e]) add(t.listed && e !== 'nonTransferable' ? 'warn' : 'bad', 'Hidden rule: ' + RISKY_EXTENSIONS[e] + '.')
    if (r.paused) add('bad', 'Transfers of this token are paused right now. You could not sell it.')
  }
  if (t.honeypot === 'yes') add('bad', 'CoinGecko flags it as a honeypot: buyers can’t sell.')

  const p = t.pool
  if (!p || !t.priceUsd) add('bad', 'No active market on CoinGecko. You probably couldn’t sell it.')
  else {
    const liq = p.liquidityUsd
    if (liq == null) add('warn', 'CoinGecko does not report how much money is in its market.')
    else if (liq < LIQ_DANGER) add('bad', `Only ${usd(liq)} in its market. One sale can crash the price.`)
    else if (liq < LIQ_THIN) add('warn', `Small market: ${usd(liq)} to trade against.`)
    if (p.change24h != null && p.change24h <= DROP_24H)
      add('warn', `Price fell ${p.change24h <= -99 ? 'more than 99' : Math.abs(p.change24h).toFixed(0)}% in 24 hours.`)
    if (p.buys24h != null && p.buys24h >= 20 && p.sells24h === 0) add('bad', 'Plenty of buys and zero sells today. Selling may be blocked.')
    if (p.createdAt) {
      const h = (now - Date.parse(p.createdAt)) / 3.6e6
      if (h < YOUNG_HOURS && !t.listed) add('warn', `Started trading ${h < 1 ? 'less than an hour' : Math.floor(h) + ' hours'} ago. Most new tokens die within a day.`)
    }
  }
  const tr = t.trades
  if (tr && !t.listed && tr.trades >= 20) {
    if (tr.roundtripShare >= WASH_SHARE)
      add(tr.trades >= 50 ? 'bad' : 'warn', `${Math.round(tr.roundtripShare)}% of recent volume came from wallets that both bought and sold it. That is how fake volume is usually made.`)
    if (tr.top3BuyShare >= TOP3_BUY_SHARE) add('warn', `Three wallets did ${Math.round(tr.top3BuyShare)}% of the recent buying.`)
  }
  if (t.top10Pct != null && t.top10Pct > TOP10 && !t.listed) add('warn', `Ten wallets own ${Math.round(t.top10Pct)}% of the supply.`)

  for (const m of t.missing ?? []) add('warn', m)

  const hasBad = reasons.some((x) => x.level === 'bad')
  if (t.listed) add('ok', 'Listed on CoinGecko.')
  if (t.gtScore != null && t.gtScore >= 50)
    add(hasBad ? 'info' : 'ok', `GeckoTerminal trust score ${Math.round(t.gtScore)}/100${hasBad ? ', but it misses the problems above' : ''}.`)
  if (p && (p.liquidityUsd ?? 0) >= LIQ_THIN && !reasons.some((x) => x.level === 'bad' || x.level === 'warn'))
    add('ok', `Deep market: ${usd(p.liquidityUsd)} to trade against.`)

  const level = hasBad ? 'bad' : reasons.some((x) => x.level === 'warn') ? 'warn' : 'ok'
  const label = level === 'bad' ? 'Don’t buy' : level === 'warn' ? 'Risky' : 'No red flags'
  return { level, label, reasons }
}

// Pull a Solana mint out of whatever the camera or clipboard gives us: a bare address, a solana: pay link,
// or a link to pump.fun, GeckoTerminal, DEX Screener, Birdeye, Jupiter or Solscan.
export function extractMint(raw: string): string | null {
  const s = (raw || '').trim()
  const b58 = /[1-9A-HJ-NP-Za-km-z]{32,44}/g
  const spl = s.match(/[?&]spl-token=([1-9A-HJ-NP-Za-km-z]{32,44})/)
  if (spl) return spl[1]
  const all = s.match(b58)
  if (!all) return null
  return all[all.length - 1]
}
