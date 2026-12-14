'use client'

/**
 * Wallet wiring: a plain injected-only wagmi config boots the app; the Reown
 * AppKit adapter + modal (WalletConnect/QR) load lazily on the first explicit
 * Connect click and swap into the provider (see Providers.tsx). Boot boards
 * pay nothing for wallet UI nobody asked for — same pattern as Desktop 98.
 * Components call `openWalletModal()` and never subscribe via `useAppKit()`,
 * whose server/client snapshots diverge during hydration.
 */

import { createConfig, http, type Config } from 'wagmi'
import { injected } from '@wagmi/connectors'
import { mainnet, base, optimism, arbitrum, sepolia } from 'viem/chains'
import type { Chain } from 'viem'
import type { WagmiAdapter } from '@reown/appkit-adapter-wagmi'
import type { AppKitNetwork } from '@reown/appkit/networks'
import { localhost, rabdi } from '@arkiv-network/sdk/chains'
import { env } from './env'

// The Arkiv chain must be a configured network, not just a chain the write
// path asks the wallet to switch to: after `wallet_switchEthereumChain`,
// wagmi sees a chain id it does not know and reports "this app doesn't
// support your current network", killing the flow before the entity prompt.
// Which Arkiv chain is live follows the configured RPC, as in `lib/post`.
const localArkiv = env.arkivRpcUrl.includes('localhost') || env.arkivRpcUrl.includes('127.0.0.1')
// rabdi() embeds the access key in its RPC URLs; "" selects the public endpoint.
const arkivChain = (localArkiv ? localhost : rabdi({ accessKey: env.arkivApiKey })) as unknown as Chain

export const injectedConnector = injected()

const bootChains = [mainnet, sepolia, base, optimism, arbitrum, arkivChain] as const

export const initialWagmiConfig: Config = createConfig({
  ssr: true,
  chains: bootChains,
  connectors: [injectedConnector],
  transports: Object.fromEntries(bootChains.map((c) => [c.id, http()])) as never,
})

/** Back-compat alias: the config the app boots with (pre-AppKit-swap). */
export const wagmiConfig = initialWagmiConfig

/** The Arkiv network as an AppKitNetwork (tests pin its chain id here). */
export const arkivNetwork = arkivChain as unknown as AppKitNetwork

/** All configured networks (boot chain list, Arkiv included). */
export const networks = bootChains as unknown as [AppKitNetwork, ...AppKitNetwork[]]

let currentWagmiConfig: Config = initialWagmiConfig
let swapListener: ((config: Config) => void) | null = null

export function getCurrentWagmiConfig(): Config {
  return currentWagmiConfig
}

export function registerWagmiConfigSwap(fn: ((config: Config) => void) | null): void {
  swapListener = fn
}

function setCurrentWagmiConfig(config: Config): void {
  currentWagmiConfig = config
  swapListener?.(config)
}

type AdapterNetwork = ConstructorParameters<typeof WagmiAdapter>[0]['networks'][number]
type AppKitNetworks = [AdapterNetwork, ...AdapterNetwork[]]

let adapterPromise: Promise<{ adapter: WagmiAdapter; networks: AppKitNetworks }> | null = null
let modalPromise: Promise<{ open: () => Promise<unknown> } | null> | null = null

async function getAppKitAdapter(): Promise<{ adapter: WagmiAdapter; networks: AppKitNetworks }> {
  adapterPromise ??= (async () => {
    const [{ WagmiAdapter }, nets] = await Promise.all([
      import('@reown/appkit-adapter-wagmi'),
      import('@reown/appkit/networks'),
    ])
    const networks = [nets.base, nets.mainnet, nets.optimism, nets.arbitrum, nets.sepolia, arkivChain] as unknown as AppKitNetworks
    const adapter = new WagmiAdapter({
      ssr: true,
      projectId: env.walletConnectProjectId || 'unset',
      networks,
    })
    return { adapter, networks }
  })().catch((err) => {
    adapterPromise = null
    throw err
  })
  return adapterPromise
}

async function connectInjected(): Promise<boolean> {
  try {
    const { connect } = await import('wagmi/actions')
    await connect(getCurrentWagmiConfig(), { connector: injectedConnector })
    return true
  } catch {
    return false
  }
}

/**
 * Open the wallet connect flow: AppKit modal (QR/WalletConnect) when a
 * project id is configured — lazily created, with its wagmi config swapped
 * into the provider first — otherwise a direct injected-wallet connect.
 * Resolves false when neither path connected (no wallet, user dismissed).
 */
export async function openWalletModal(): Promise<boolean> {
  if (!env.walletConnectProjectId) return connectInjected()
  try {
    const [{ createAppKit }, { adapter, networks }] = await Promise.all([
      import('@reown/appkit/react'),
      getAppKitAdapter(),
    ])
    setCurrentWagmiConfig(adapter.wagmiConfig as unknown as Config)
    modalPromise ??= (async () =>
      createAppKit({
        adapters: [adapter],
        projectId: env.walletConnectProjectId,
        networks,
        metadata: { name: 'Imageboard', description: 'A fast scrolling board for shared pictures and posts.', url: env.appUrl, icons: [] },
        themeMode: 'light',
        features: { analytics: false },
      }))().catch(() => {
        modalPromise = null
        return null
      })
    const modal = await modalPromise
    if (!modal) return connectInjected()
    await modal.open()
    return true
  } catch {
    return connectInjected()
  }
}
