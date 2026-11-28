'use client'

/**
 * Sealed-piece retrieval, scoped the way the writer uploaded it.
 *
 * A bare `synapse.storage.download({ pieceCid })` from a throwaway account
 * discovers no providers: the StorageManager races an empty candidate set
 * and surfaces "All provider retrieval attempts failed ... Too many
 * promises rejected" for every file. This module scopes retrieval to the
 * uploader: honors Haven OS Control Panel's Filecoin network (Calibration
 * 314159 vs Mainnet 314) & FilBeam CDN setting, and automatically falls back
 * to the alternate Filecoin network before ever touching StorageManager.
 */

import { osGetFilecoinConfig } from './os-media-cache'
import { fetchResumable, withRetry } from './retrieve'

/** Filecoin chain ids (not EIP-155): mainnet 314, calibration 314159. */
export function filecoinChainIdForGate(gateChain?: string): 314 | 314159 {
  if (gateChain === undefined) return 314159
  return gateChain === 'EthSepolia' ? 314159 : 314
}

const OWNER_RE = /^0x[0-9a-fA-F]{40}$/

/** FilBeam retrieval URL for a piece, keyed by the uploader wallet. */
export function filbeamUrl(owner: string, pieceCid: string, filecoinChainId: 314 | 314159): string | undefined {
  if (!OWNER_RE.test(owner)) return undefined
  const host = filecoinChainId === 314159 ? 'calibration.filbeam.io' : 'filbeam.io'
  return `https://${owner.toLowerCase()}.${host}/${pieceCid}`
}

export interface SealedFetchOptions {
  piece: string
  /** Arkiv record owner (uploader wallet). */
  owner?: string
  /** Gate chain variant (`EthSepolia`, `BaseMainnet`, ...), when gated. */
  gateChain?: string
  /** Explicit Filecoin chain override (`314` Mainnet or `314159` Calibration). */
  filecoinChainId?: 314 | 314159
  source: string
  withCdn: boolean
  /** Skip owner-aware resolution; go straight to the StorageManager download. */
  forceStorage?: boolean
  signal?: AbortSignal
  onProgress?: (received: number, total?: number) => void
}

export async function fetchSealedBytes(opts: SealedFetchOptions): Promise<Uint8Array> {
  const { Synapse } = await import('@filoz/synapse-sdk')
  const { getChain } = await import('@filoz/synapse-core/chains')
  const { privateKeyToAccount, generatePrivateKey } = await import('viem/accounts')

  const osCfg = await osGetFilecoinConfig()
  const withCdn = osCfg?.synapseEnableCdn ?? opts.withCdn
  const primaryChainId: 314 | 314159 =
    opts.filecoinChainId ?? osCfg?.filecoinChainId ?? filecoinChainIdForGate(opts.gateChain)
  const alternateChainId: 314 | 314159 = primaryChainId === 314159 ? 314 : 314159
  const chainOrder: (314 | 314159)[] = [primaryChainId, alternateChainId]

  const createSynapse = (chainId: 314 | 314159) =>
    Synapse.create({
      account: privateKeyToAccount(generatePrivateKey()),
      chain: getChain(chainId) as unknown as NonNullable<Parameters<typeof Synapse.create>[0]['chain']>,
      source: opts.source,
      withCDN: withCdn,
    })

  let lastOwnerErr: unknown

  // Owner-aware resolution across primary Filecoin network, then alternate network:
  // FilBeam CDN (when withCdn) + on-chain PDP datasets of the uploader.
  // Never fall through to a throwaway-account StorageManager download when we
  // know the uploader wallet (matching haven-dapp) — that only masks the real
  // error behind "All provider retrieval attempts failed ... Too many promises rejected".
  if (!opts.forceStorage && opts.owner && OWNER_RE.test(opts.owner)) {
    const owner = opts.owner.toLowerCase() as `0x${string}`
    const { tryFrom, resolvePieceUrl, filbeamResolver, chainResolver } = await import('@filoz/synapse-core/piece')
    const parsed = tryFrom(opts.piece)
    const resolvers = withCdn ? [filbeamResolver, chainResolver] : [chainResolver, filbeamResolver]
    const errors: string[] = []

    for (const chainId of chainOrder) {
      if (opts.signal?.aborted) throw new DOMException('Fetch cancelled', 'AbortError')
      const netLabel = chainId === 314159 ? 'calibration' : 'mainnet'
      const synapse = createSynapse(chainId)
      if (parsed != null) {
        try {
          const url = await resolvePieceUrl({
            address: owner,
            client: synapse.client,
            pieceCid: parsed,
            resolvers,
            ...(opts.signal ? { signal: opts.signal } : {}),
          })
          return await fetchResumable(url, {
            ...(opts.signal ? { signal: opts.signal } : {}),
            ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
          })
        } catch (e) {
          if (opts.signal?.aborted) throw e
          lastOwnerErr = e
          errors.push(`${netLabel} resolve: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // Direct FilBeam CDN URL fallback for this Filecoin network
      if (withCdn) {
        const directUrl = filbeamUrl(owner, opts.piece, chainId)
        if (directUrl) {
          try {
            return await fetchResumable(directUrl, {
              ...(opts.signal ? { signal: opts.signal } : {}),
              ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
            })
          } catch (e) {
            if (opts.signal?.aborted) throw e
            lastOwnerErr = e
            errors.push(`${netLabel} filbeam: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
      }
    }

    const detail = errors.length > 0 ? errors.join('; ') : lastOwnerErr instanceof Error ? lastOwnerErr.message : 'piece not found'
    throw new Error(`Filecoin retrieval failed for owner ${owner.slice(0, 10)}… (${detail})`)
  }

  const synapse = createSynapse(primaryChainId)
  const piece = opts.piece
  try {
    const bytes = await withRetry(() => synapse.storage.download({ pieceCid: piece, withCDN: withCdn }), {
      ...(opts.signal ? { signal: opts.signal } : {}),
      attempts: 2,
    })
    const out = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBuffer)
    opts.onProgress?.(out.length, out.length)
    return out
  } catch (e) {
    if (opts.signal?.aborted) throw e
    const msg = e instanceof Error ? e.message : String(e)
    throw new Error(`Filecoin retrieval failed (no uploader owner on record): ${msg}`)
  }
}
