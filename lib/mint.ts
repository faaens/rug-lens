// Read a mint account straight from Solana mainnet: authorities and Token-2022 extensions.
import { MintRules } from './risk'

const RPCS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com']

export async function mintRules(mint: string): Promise<MintRules | null> {
  for (const url of RPCS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'jsonParsed' }] }),
      })
      const d = await r.json()
      const acc = d?.result?.value
      const info = acc?.data?.parsed?.info
      if (!info) continue
      const exts: string[] = []
      for (const e of info.extensions || []) {
        const s = e.state || {}
        if (e.extension === 'transferFeeConfig') {
          const bps = Math.max(Number(s.newerTransferFee?.transferFeeBasisPoints) || 0, Number(s.olderTransferFee?.transferFeeBasisPoints) || 0)
          if (bps > 0) exts.push(e.extension)
        } else if (e.extension === 'permanentDelegate') {
          if (s.delegate) exts.push(e.extension)
        } else if (e.extension === 'transferHook') {
          if (s.programId) exts.push(e.extension)
        } else if (e.extension === 'defaultAccountState') {
          if (s.accountState === 'frozen') exts.push(e.extension)
        } else exts.push(e.extension)
      }
      return { mintAuthority: info.mintAuthority || null, freezeAuthority: info.freezeAuthority || null, extensions: exts, program: acc.owner }
    } catch {
      // try the next RPC
    }
  }
  return null
}
