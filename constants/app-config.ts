import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaDevnet, createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'

export class AppConfig {
  static identity: DappIdentity = { name: 'Rug Lens', uri: 'https://github.com/fogvale/rug-lens' }
  // Devnet first: logging a check costs only a devnet fee, so anyone can try the wallet flow for free.
  static networks: SolanaCluster[] = [
    createSolanaDevnet({ url: 'https://api.devnet.solana.com' }),
    createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' }),
  ]
}
