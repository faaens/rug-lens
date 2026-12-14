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
      let paused = false
      for (const e of info.extensions || []) {
        const s = e.state || {}
        if (e.extension === 'transferFeeConfig') {
          // the newer fee is the one in force (or about to be); a zero cap means no fee is ever taken
          // flag a fee if either schedule (in force now, or older one still in force until its epoch) takes one
          const takes = (f: any) => Number(f?.transferFeeBasisPoints) > 0 && Number(f?.maximumFee) > 0
          if (takes(s.newerTransferFee) || takes(s.olderTransferFee)) exts.push(e.extension)
        } else if (e.extension === 'pausableConfig') {
          exts.push(e.extension)
          if (s.paused) paused = true
        } else if (e.extension === 'permanentDelegate') {
          if (s.delegate) exts.push(e.extension)
        } else if (e.extension === 'transferHook') {
          if (s.programId) exts.push(e.extension)
        } else if (e.extension === 'defaultAccountState') {
          if (s.accountState === 'frozen') exts.push(e.extension)
        } else exts.push(e.extension)
      }
      return { mintAuthority: info.mintAuthority || null, freezeAuthority: info.freezeAuthority || null, extensions: exts, paused, program: acc.owner }
    } catch {
      // try the next RPC
    }
  }
  return null
}
