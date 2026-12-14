import React, { useCallback, useRef, useState } from 'react'
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Clipboard from '@react-native-clipboard/clipboard'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { getAddMemoInstruction } from '@solana-program/memo'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { useNetwork } from '@/features/network/use-network'
import { checkToken, CheckResult, receiptMemo } from '@/lib/check'
import { extractMint, usd } from '@/lib/risk'
import { ellipsify } from '@/utils/ellipsify'
import { formatError } from '@/utils/format-error'

const EXAMPLES = [
  { label: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { label: 'A fresh pump.fun launch', mint: 'dhPA9FijgshuK7aG7VrgwY2qCxmxkxSvy2FUe2Wpump' },
]

export default function Home() {
  const { account, connect, disconnect, sendTransactions } = useSeekerWallet()
  const { selectedNetwork, getExplorerUrl } = useNetwork()
  const [permission, requestPermission] = useCameraPermissions()
  const [scanning, setScanning] = useState(false)
  const [input, setInput] = useState('')
  const [step, setStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CheckResult | null>(null)
  const [receipt, setReceipt] = useState<{ sig?: string; error?: string; busy?: boolean } | null>(null)
  const busy = useRef(false)

  const run = useCallback(async (raw: string) => {
    if (busy.current) return // the camera reports the same code many times a second
    busy.current = true
    const mint = extractMint(raw)
    setScanning(false)
    setResult(null)
    setReceipt(null)
    setError(null)
    if (!mint) {
      setError('That code has no Solana token address in it.')
      busy.current = false
      return
    }
    setInput(mint)
    try {
      setStep('Starting')
      const r = await checkToken(mint, setStep)
      setResult(r)
      Haptics.notificationAsync(
        r.verdict.level === 'bad' ? Haptics.NotificationFeedbackType.Error : r.verdict.level === 'warn' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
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
      if (!account) await connect()
      const sig = await sendTransactions([getAddMemoInstruction({ memo: receiptMemo(result) })])
      setReceipt({ sig })
    } catch (e) {
      setReceipt({ error: formatError(e) })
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
          <Text style={s.brand}>Rug Lens</Text>
          {account ? (
            <Pressable onPress={() => void disconnect()} testID="wallet-chip">
              <Text style={s.chip}>
                {ellipsify(account.address, 4)} · {selectedNetwork.label}
              </Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => connect().catch((e) => setError(formatError(e)))} testID="connect">
              <Text style={s.chip}>Connect wallet</Text>
            </Pressable>
          )}
        </View>
        <Text style={s.lede}>Scan a token before you buy it. Rug Lens reads the token on Solana and its market on CoinGecko, and tells you in plain words if it can hurt you.</Text>

        <Pressable style={s.scan} onPress={() => void openCamera()} testID="scan">
          <Text style={s.scanText}>Scan QR code</Text>
        </Pressable>
        <View style={s.row}>
          <TextInput
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder="or paste a token address or link"
            autoCapitalize="none"
            autoCorrect={false}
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
              <Pressable key={e.mint} onPress={() => void run(e.mint)}>
                <Text style={s.link}>{e.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {step ? (
          <View style={s.progress}>
            <ActivityIndicator />
            <Text style={s.mut}>{step}…</Text>
          </View>
        ) : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        {result && v ? (
          <View style={[s.card, v.level === 'bad' ? s.bad : v.level === 'warn' ? s.warn : s.ok]} testID="verdict">
            <View style={s.cardHead}>
              {result.facts.image ? <Image source={{ uri: result.facts.image }} style={s.logo} /> : <View style={s.logo} />}
              <View style={{ flex: 1 }}>
                <Text style={s.symbol}>{result.facts.symbol ?? 'Unknown token'}</Text>
                <Text style={s.mut}>{ellipsify(result.facts.mint, 6)}</Text>
              </View>
              <Text style={[s.verdict, v.level === 'bad' ? s.badText : v.level === 'warn' ? s.warnText : s.okText]}>{v.label}</Text>
            </View>
            <View style={s.stats}>
              <Stat label="Price" value={result.facts.priceUsd == null ? '—' : '$' + result.facts.priceUsd.toPrecision(3)} />
              <Stat label="Liquidity" value={usd(result.facts.pool?.liquidityUsd)} />
              <Stat label="24h" value={result.facts.pool?.change24h == null ? '—' : result.facts.pool.change24h.toFixed(0) + '%'} />
            </View>
            {v.reasons.map((r, i) => (
              <Text key={i} style={s.reason}>
                <Text style={r.level === 'bad' ? s.badText : r.level === 'warn' ? s.warnText : r.level === 'ok' ? s.okText : s.mut}>
                  {r.level === 'bad' ? '✕ ' : r.level === 'warn' ? '! ' : r.level === 'ok' ? '✓ ' : 'i '}
                </Text>
                {r.text}
              </Text>
            ))}
            <Pressable onPress={() => Linking.openURL('https://www.geckoterminal.com/solana/tokens/' + result.facts.mint)}>
              <Text style={s.source}>Data: CoinGecko API (GeckoTerminal) · mint read from Solana mainnet ↗</Text>
            </Pressable>

            <Pressable style={s.log} onPress={() => void logOnchain()} disabled={receipt?.busy} testID="log">
              <Text style={s.logText}>{receipt?.busy ? 'Waiting for your wallet…' : `Log this check onchain (${selectedNetwork.label})`}</Text>
            </Pressable>
            <Text style={s.mut}>Your wallet signs a memo with the token, verdict and time. It costs a network fee and proves when you checked.</Text>
            {receipt?.sig ? (
              <Pressable onPress={() => Linking.openURL(getExplorerUrl('tx/' + receipt.sig))} testID="receipt">
                <Text style={s.link}>Logged: {ellipsify(receipt.sig, 8)} ↗</Text>
              </Pressable>
            ) : null}
            {receipt?.error ? <Text style={s.error}>{receipt.error}</Text> : null}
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f1ea' },
  body: { padding: 18, gap: 14 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontSize: 28, fontWeight: '900', color: '#111' },
  chip: { borderWidth: 1, borderColor: '#111', paddingHorizontal: 10, paddingVertical: 6, fontWeight: '600', color: '#111' },
  lede: { fontSize: 15, color: '#333', lineHeight: 21 },
  scan: { backgroundColor: '#111', paddingVertical: 22, alignItems: 'center' },
  scanText: { color: '#f4f1ea', fontSize: 20, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderColor: '#111', paddingHorizontal: 10, fontSize: 14, backgroundColor: '#fff', color: '#111' },
  small: { borderWidth: 1, borderColor: '#111', paddingHorizontal: 16, justifyContent: 'center' },
  smallText: { fontWeight: '700', color: '#111' },
  examples: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  link: { color: '#0b57d0', fontWeight: '600', textDecorationLine: 'underline' },
  mut: { color: '#5b5b5b', fontSize: 13 },
  progress: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  error: { color: '#a1170e', fontWeight: '600' },
  card: { borderWidth: 2, padding: 14, gap: 10, backgroundColor: '#fff' },
  bad: { borderColor: '#a1170e' },
  warn: { borderColor: '#9a5b00' },
  ok: { borderColor: '#1b6b30' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#ddd' },
  symbol: { fontSize: 20, fontWeight: '800', color: '#111' },
  verdict: { fontSize: 16, fontWeight: '900' },
  badText: { color: '#a1170e', fontWeight: '800' },
  warnText: { color: '#9a5b00', fontWeight: '800' },
  okText: { color: '#1b6b30', fontWeight: '800' },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#ddd', paddingVertical: 8 },
  statValue: { fontSize: 16, fontWeight: '700', color: '#111' },
  reason: { fontSize: 15, lineHeight: 21, color: '#222' },
  source: { color: '#5b5b5b', fontSize: 12, textDecorationLine: 'underline' },
  log: { borderWidth: 2, borderColor: '#111', paddingVertical: 14, alignItems: 'center', marginTop: 6 },
  logText: { fontWeight: '800', color: '#111' },
  foot: { color: '#5b5b5b', fontSize: 12, marginTop: 10 },
  cameraWrap: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  cameraFrame: { width: 240, height: 240, borderWidth: 3, borderColor: '#f4f1ea' },
  cameraHint: { color: '#f4f1ea', marginTop: 20, fontSize: 16, fontWeight: '700' },
  cameraClose: { position: 'absolute', bottom: 50, borderWidth: 1, borderColor: '#f4f1ea', paddingHorizontal: 24, paddingVertical: 12 },
  cameraCloseText: { color: '#f4f1ea', fontWeight: '700' },
})
