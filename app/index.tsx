import { getBase58Decoder } from '@solana/kit'
import React, { useCallback, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Clipboard from '@react-native-clipboard/clipboard'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { getAddMemoInstruction } from '@solana-program/memo'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { useNetwork } from '@/features/network/use-network'
import { checkToken, CheckResult, receiptMemo, resolveMint } from '@/lib/check'
import { extractTarget, usd } from '@/lib/risk'
import { ellipsify } from '@/utils/ellipsify'
import { formatError } from '@/utils/format-error'

const EXAMPLES = [
  { label: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { label: 'A pump.fun launch', mint: 'dhPA9FijgshuK7aG7VrgwY2qCxmxkxSvy2FUe2Wpump' },
]

export default function Home() {
  const { account, client, connect, disconnect, sendTransactions, signMessages } = useSeekerWallet()
  const { selectedNetwork, setSelectedNetwork, networks, getExplorerUrl } = useNetwork()
  const [permission, requestPermission] = useCameraPermissions()
  const [scanning, setScanning] = useState(false)
  const [input, setInput] = useState('')
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CheckResult | null>(null)
  const [receipt, setReceipt] = useState<{ sig?: string; confirmed?: boolean; signed?: string; text?: string; signer?: string; error?: string; busy?: boolean } | null>(null)
  const busy = useRef(false)

  const run = useCallback(async (raw: string) => {
    if (busy.current) return // the camera reports the same code many times a second
    busy.current = true
    const target = extractTarget(raw)
    setScanning(false)
    setResult(null)
    setReceipt(null)
    setError(null)
    if (!target) {
      setError('That code has no Solana token address in it.')
      busy.current = false
      return
    }
    setInput(target.address)
    try {
      setStep('Starting')
      const mint = await resolveMint(target.address, target.kind)
      setInput(mint)
      const r = await checkToken(mint, setStep)
      setResult(r)
      Haptics.notificationAsync(
        r.verdict.level === 'bad'
          ? Haptics.NotificationFeedbackType.Error
          : r.verdict.level === 'warn'
            ? Haptics.NotificationFeedbackType.Warning
            : Haptics.NotificationFeedbackType.Success,
      )
    } catch (e) {
      setError(formatError(e))
    } finally {
      setStep(null)
      busy.current = false
    }
  }, [])

  async function openCamera() {
    if (!permission?.granted) {
      const p = await requestPermission()
      if (!p.granted) {
        setError('Camera permission is needed to scan a QR code. You can paste an address instead.')
        return
      }
    }
    setScanning(true)
  }

  async function logOnchain() {
    if (!result) return
    setReceipt({ busy: true })
    try {
      const who = account ?? (await connect())
      const text = receiptMemo(result)
      const { value: lamports } = await client.rpc.getBalance(who.address).send()
      if (lamports < 10_000n) {
        // No SOL for the fee: sign the same receipt offchain instead, which is free and still proves the check.
        const signed = await signMessages(new TextEncoder().encode(text), who.address)
        setReceipt({ signed: getBase58Decoder().decode(signed.slice(-64)), text, signer: who.address })
        return
      }
      const sig = await sendTransactions([getAddMemoInstruction({ memo: text })], who.address)
      setReceipt({ sig, text, signer: who.address, confirmed: false })
      // Wait for the network to confirm it before calling it logged.
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1500))
        const { value } = await client.rpc.getSignatureStatuses([sig as any]).send()
        const st = value[0]
        if (st?.err) return setReceipt({ error: 'The network rejected the transaction.', text })
        if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized')
          return setReceipt({ sig, text, signer: who.address, confirmed: true })
      }
    } catch (e) {
      const msg = formatError(e)
      setReceipt({
        error: /UnknownHost|resolve host|Network request failed|fetch failed/i.test(msg)
          ? 'Could not reach the Solana network. Check your connection and try again.'
          : /not.?found|no.*wallet|ActivityNotFound|install/i.test(msg)
          ? 'No Solana wallet app found. Install Seeker Wallet, Phantom or Solflare, then try again.'
          : /declin|reject|cancel/i.test(msg)
            ? 'You declined in your wallet. Nothing was signed.'
            : msg,
      })
    }
  }

  if (scanning) {
    return (
      <View style={s.cameraWrap}>
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => void run(data)}
          testID="camera"
        />
        <View style={s.cameraFrame} />
        <Text style={s.cameraHint}>Point at a token QR code</Text>
        <Pressable style={s.cameraClose} onPress={() => setScanning(false)}>
          <Text style={s.cameraCloseText}>Cancel</Text>
        </Pressable>
      </View>
    )
  }

  const v = result?.verdict
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <View style={s.head}>
          <View style={s.wordmark}>
            <Lens />
            <Text style={s.brand}>Rug Lens</Text>
          </View>
          {account ? (
            <Pressable
              style={s.wallet}
              onPress={() => disconnect().catch((e) => setError(formatError(e)))}
              accessibilityLabel="Disconnect wallet"
              testID="wallet-chip"
            >
              <Text style={s.chip}>
                {ellipsify(account.address, 4)} · {selectedNetwork.label}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              style={s.wallet}
              onPress={() => connect().catch((e) => setError(formatError(e)))}
              testID="connect"
            >
              <Text style={s.chip}>Connect wallet</Text>
            </Pressable>
          )}
        </View>
        <Pressable
          style={[s.target, { alignItems: 'flex-start' }]}
          testID="network"
          onPress={() => {
            const next = networks.find((n) => n.id !== selectedNetwork.id)
            if (!next) return
            setReceipt(null)
            if (account) void disconnect().catch(() => undefined)
            setSelectedNetwork(next)
          }}
        >
          <Text style={s.network}>
            Receipts on {selectedNetwork.label} · switch to {networks.find((n) => n.id !== selectedNetwork.id)?.label}
          </Text>
        </Pressable>
        {!result && !step ? (
          <View style={s.intro}>
            <Text style={s.title}>Scan a token before you buy it.</Text>
            <Text style={s.lede}>
              Rug Lens reads the token on Solana and its market on CoinGecko, and tells you in plain words if it can
              hurt you.
            </Text>
          </View>
        ) : null}
        <Pressable
          style={({ pressed }) => [s.scan, result || step ? s.compact : null, pressed && s.pressed]}
          accessibilityRole="button"
          onPress={() => void openCamera()}
          testID="scan"
        >
          <View style={result || step ? s.smallShutter : s.shutter}>
            <View style={result || step ? undefined : s.largeLens}>
              <Lens qr />
            </View>
          </View>
          <Text style={s.scanText}>Scan QR code</Text>
        </Pressable>
        <View style={s.row}>
          <TextInput
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder="Token address or link"
            placeholderTextColor="#54585A"
            selectionColor="#FF8145"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => input.trim() && void run(input)}
            testID="address"
          />
          <Pressable
            style={s.small}
            onPress={async () => {
              const text = input.trim() || (await Clipboard.getString())
              void run(text)
            }}
            testID="check"
          >
            <Text style={s.smallText}>{input.trim() ? 'Check' : 'Paste'}</Text>
          </Pressable>
        </View>
        {!result && !step ? (
          <View style={s.examples}>
            <Text style={s.mut}>Try one:</Text>
            {EXAMPLES.map((e) => (
              <Pressable style={s.target} key={e.mint} onPress={() => void run(e.mint)}>
                <Text style={s.link}>{e.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {step ? (
          <View style={s.progress}>
            <ActivityIndicator color="#171819" />
            <Text style={s.mut}>{step}…</Text>
          </View>
        ) : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        {result && v ? (
          <View style={s.card} testID="verdict">
            <View style={[s.banner, v.level === 'bad' ? s.bad : v.level === 'warn' ? s.warn : s.ok]}>
              <Text accessibilityLiveRegion="polite" style={[s.verdict, v.level === 'warn' && s.dark]}>
                {v.label}
              </Text>
            </View>
            <View style={s.details}>
              <View style={s.cardHead}>
                {result.facts.image ? <Image source={{ uri: result.facts.image }} style={s.logo} /> : null}
                <View style={{ flex: 1 }}>
                  <Text style={s.symbol}>{result.facts.symbol ?? 'Unknown token'}</Text>
                  <Text style={s.mint}>{ellipsify(result.facts.mint, 6)}</Text>
                </View>
              </View>
              <View style={s.stats}>
                <Stat
                  label="Price"
                  value={result.facts.priceUsd == null ? '—' : '$' + result.facts.priceUsd.toPrecision(3)}
                />
                <Stat label="Liquidity" value={usd(result.facts.pool?.liquidityUsd)} />
                <Stat
                  label="24h change"
                  value={
                    result.facts.pool?.change24h == null
                      ? '—'
                      : (result.facts.pool.change24h > 0 ? '+' : '') +
                        Math.round(result.facts.pool.change24h).toLocaleString('en-US') +
                        '%'
                  }
                />
              </View>
              {v.reasons.map((r, i) => (
                <View key={i} style={s.finding}>
                  <Text
                    style={[
                      s.mark,
                      r.level === 'bad' ? s.bad : r.level === 'warn' ? s.warn : r.level === 'ok' ? s.ok : s.info,
                      r.level === 'warn' && s.dark,
                    ]}
                  >
                    {r.level === 'bad' ? '×' : r.level === 'warn' ? '!' : r.level === 'ok' ? '✓' : 'i'}
                  </Text>
                  <Text style={s.reason}>{r.text}</Text>
                </View>
              ))}
              <Pressable
                style={s.target}
                onPress={() => Linking.openURL('https://www.geckoterminal.com/solana/tokens/' + result.facts.mint)}
              >
                <Text style={s.source}>Data: CoinGecko API (GeckoTerminal) · mint read from Solana mainnet ↗</Text>
              </Pressable>

              <Pressable style={s.log} onPress={() => void logOnchain()} disabled={receipt?.busy} testID="log">
                <Text style={s.logText}>
                  {receipt?.busy ? 'Waiting for your wallet…' : `Log this check onchain (${selectedNetwork.label})`}
                </Text>
              </Pressable>
              <Text style={s.mut}>
                Your wallet signs a memo with the token, verdict and time. It costs a network fee and proves when you
                checked.
              </Text>
              {receipt?.sig ? (
                <Pressable
                  style={s.target}
                  onPress={() => Linking.openURL(getExplorerUrl('tx/' + receipt.sig))}
                  testID="receipt"
                >
                  <Text style={s.link}>
                    {receipt.confirmed ? 'Logged onchain' : 'Sent, waiting for confirmation'}: {ellipsify(receipt.sig, 8)} ↗
                  </Text>
                </Pressable>
              ) : null}
              {receipt?.signed ? (
                <Text style={s.link} testID="signed">
                  Signed by your wallet (no SOL for a fee on {selectedNetwork.label}, so it stays offchain): {ellipsify(receipt.signed, 8)}
                </Text>
              ) : null}
              {receipt?.text && (receipt.sig || receipt.signed) ? (
                <Pressable
                  style={s.target}
                  testID="share-receipt"
                  onPress={() =>
                    void Share.share({
                      message: `${receipt.text}\nsigner=${receipt.signer}\n${receipt.sig ? 'tx=' + receipt.sig + ' (' + selectedNetwork.label + ')' : 'signature=' + receipt.signed}`,
                    })
                  }
                >
                  <Text style={s.link}>Share the full receipt</Text>
                </Pressable>
              ) : null}
              {receipt?.error ? <Text style={s.error}>{receipt.error}</Text> : null}
            </View>
          </View>
        ) : null}

        <Text style={s.foot}>A quick safety check, not financial advice. Token data by CoinGecko.</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.mut}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  )
}

function Lens({ qr = false }: { qr?: boolean }) {
  return (
    <View accessible={false} style={s.lens}>
      {[s.tl, s.tr, s.bl, s.br].map((corner, i) => (
        <View key={i} style={[s.corner, corner]} />
      ))}
      {qr ? (
        <View style={s.code}>
          <View style={s.cell} />
          <View style={s.cell} />
          <View style={s.cell} />
          <View style={s.dot} />
        </View>
      ) : (
        <View style={s.focus} />
      )}
    </View>
  )
}

const ink = '#171819'
const muted = '#54585A'
const accent = '#FF8145'
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#EFF1F2' },
  body: { flexGrow: 1, paddingHorizontal: 18, paddingVertical: 14, gap: 12 },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderColor: '#C8CCCE',
  },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brand: { fontSize: 24, letterSpacing: -1, fontWeight: '900', color: ink },
  wallet: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#717578',
    paddingHorizontal: 14,
  },
  chip: { fontWeight: '700', color: ink },
  network: { fontSize: 13, color: '#54585A', textDecorationLine: 'underline', paddingVertical: 4 },
  lens: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 9, height: 9, borderColor: ink },
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 4 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 4 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 4 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 4 },
  focus: { width: 14, height: 14, borderRadius: 7, backgroundColor: accent, borderWidth: 3, borderColor: ink },
  code: { width: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  cell: { width: 6, height: 6, backgroundColor: ink },
  dot: { width: 4, height: 4, alignSelf: 'flex-end', marginLeft: 2, backgroundColor: ink },
  intro: { flexGrow: 1, justifyContent: 'center', gap: 16, paddingVertical: 24 },
  title: { color: ink, fontWeight: '900', fontSize: 44, lineHeight: 47, letterSpacing: -1.8, maxWidth: 350 },
  lede: { fontSize: 17, color: '#414548', lineHeight: 25, maxWidth: 480 },
  scan: {
    backgroundColor: ink,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingVertical: 28,
  },
  shutter: {
    backgroundColor: accent,
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  largeLens: { transform: [{ scale: 1.8 }] },
  smallShutter: {
    backgroundColor: accent,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: { flexDirection: 'row', paddingVertical: 10, gap: 12, borderRadius: 18 },
  pressed: { backgroundColor: '#37393A' },
  scanText: { color: 'white', fontSize: 22, letterSpacing: -0.5, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 5,
    borderWidth: 1,
    borderColor: '#76797A',
    backgroundColor: 'white',
    borderRadius: 18,
  },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 10, fontSize: 15, color: ink },
  small: { backgroundColor: ink, borderRadius: 13, minHeight: 48, paddingHorizontal: 18, justifyContent: 'center' },
  smallText: { fontWeight: '700', fontSize: 16, color: 'white' },
  examples: { flexDirection: 'row', alignItems: 'center', columnGap: 10, flexWrap: 'wrap' },
  target: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  link: { color: ink, fontWeight: '700', textDecorationLine: 'underline' },
  mut: { color: muted, fontSize: 14, lineHeight: 20 },
  progress: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 16 },
  error: { color: '#A01A20', fontWeight: '600', fontSize: 16, lineHeight: 22 },
  card: { borderRadius: 22, overflow: 'hidden', backgroundColor: 'white' },
  banner: { paddingHorizontal: 18, paddingVertical: 18 },
  bad: { backgroundColor: '#B42029' },
  warn: { backgroundColor: '#FFCA45' },
  ok: { backgroundColor: '#106440' },
  info: { backgroundColor: muted },
  verdict: { fontSize: 40, letterSpacing: -1.5, fontWeight: '900', color: 'white' },
  details: { padding: 16, gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 44, height: 44, borderRadius: 22 },
  symbol: { fontSize: 21, fontWeight: '800', color: ink },
  mint: { fontFamily: 'monospace', fontSize: 14, color: muted },
  stats: {
    flexDirection: 'row',
    gap: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#D9DCDE',
    paddingVertical: 12,
  },
  statValue: { fontSize: 16, fontWeight: '700', color: ink, fontVariant: ['tabular-nums'] },
  finding: { flexDirection: 'row', gap: 10 },
  mark: {
    minWidth: 22,
    minHeight: 22,
    alignSelf: 'flex-start',
    borderRadius: 11,
    overflow: 'hidden',
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 22,
    fontSize: 16,
    color: 'white',
  },
  dark: { color: ink },
  reason: { flex: 1, fontSize: 16, lineHeight: 22, color: ink },
  source: { color: muted, fontSize: 13, lineHeight: 19, textDecorationLine: 'underline' },
  log: {
    borderWidth: 2,
    borderRadius: 16,
    borderColor: ink,
    padding: 14,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logText: { fontSize: 16, fontWeight: '800', color: ink, textAlign: 'center' },
  foot: { color: muted, fontSize: 13, lineHeight: 18, marginVertical: 6 },
  cameraWrap: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  cameraFrame: { width: 240, height: 240, borderRadius: 24, borderWidth: 4, borderColor: accent },
  cameraHint: {
    color: 'white',
    backgroundColor: ink,
    borderRadius: 16,
    padding: 12,
    marginTop: 20,
    fontSize: 16,
    fontWeight: '700',
  },
  cameraClose: {
    position: 'absolute',
    bottom: 50,
    backgroundColor: 'white',
    borderRadius: 28,
    paddingHorizontal: 32,
    minHeight: 56,
    justifyContent: 'center',
  },
  cameraCloseText: { color: ink, fontSize: 16, fontWeight: '700' },
})
