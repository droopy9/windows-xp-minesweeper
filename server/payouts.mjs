/* ------------------------------------------------------------------ *
 * $WINDOWS prize payouts
 *
 * This module can move real tokens, so it is off unless an operator
 * turns it on deliberately. It needs all three of:
 *
 *   SOLANA_RPC_URL       an RPC endpoint
 *   WINDOWS_TOKEN_MINT   the $WINDOWS SPL mint address
 *   TREASURY_SECRET_KEY  the paying wallet's secret key
 *
 * With any of them missing, prizes are still recorded and shown on the
 * leaderboard, but they sit at status "pending" and nothing is
 * transferred. Nothing here ever generates or stores a key: the secret
 * is read from the environment and held only in memory.
 *
 * Amounts are per mode and default to 0, so even a fully configured
 * treasury pays nothing until the operator sets them.
 * ------------------------------------------------------------------ */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js'
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddress,
  getMint,
  getAccount,
  createAssociatedTokenAccountInstruction,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import bs58 from 'bs58'

const RPC = process.env.SOLANA_RPC_URL ?? ''
const MINT = process.env.WINDOWS_TOKEN_MINT ?? ''
const SECRET = process.env.TREASURY_SECRET_KEY ?? ''

export const PRIZE_AMOUNTS = {
  beginner: Number(process.env.PRIZE_BEGINNER ?? 0),
  intermediate: Number(process.env.PRIZE_INTERMEDIATE ?? 0),
  expert: Number(process.env.PRIZE_EXPERT ?? 0),
}

export const TOKEN_SYMBOL = process.env.TOKEN_SYMBOL ?? '$WINDOWS'

/** Parses either a base58 key or a JSON byte array, as both are common. */
function loadKeypair(secret) {
  const trimmed = secret.trim()
  if (!trimmed) return null
  try {
    if (trimmed.startsWith('[')) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(trimmed)))
    }
    return Keypair.fromSecretKey(bs58.decode(trimmed))
  } catch {
    return null
  }
}

let treasury = null
let connection = null
let mintKey = null
let configError = null

if (RPC && MINT && SECRET) {
  treasury = loadKeypair(SECRET)
  if (!treasury) {
    configError = 'TREASURY_SECRET_KEY could not be parsed'
  } else {
    try {
      mintKey = new PublicKey(MINT)
      connection = new Connection(RPC, 'confirmed')
    } catch {
      configError = 'WINDOWS_TOKEN_MINT is not a valid address'
      treasury = null
    }
  }
}

export function payoutStatus() {
  const configured = Boolean(treasury && connection && mintKey)
  const missing = []
  if (!RPC) missing.push('SOLANA_RPC_URL')
  if (!MINT) missing.push('WINDOWS_TOKEN_MINT')
  if (!SECRET) missing.push('TREASURY_SECRET_KEY')
  return {
    enabled: configured,
    symbol: TOKEN_SYMBOL,
    mint: configured ? MINT : null,
    treasury: configured && treasury ? treasury.publicKey.toBase58() : null,
    amounts: PRIZE_AMOUNTS,
    missing,
    error: configError,
  }
}

/** True for a syntactically valid, on-curve Solana wallet address. */
export function isValidWallet(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length < 32 || trimmed.length > 44) return false
  try {
    const key = new PublicKey(trimmed)
    // Program-derived addresses are off-curve and cannot own an ATA the
    // usual way, so reject them here rather than fail at transfer time.
    return PublicKey.isOnCurve(key.toBytes())
  } catch {
    return false
  }
}

export function normaliseWallet(value) {
  return new PublicKey(String(value).trim()).toBase58()
}

/**
 * Transfers `amount` whole tokens to `wallet`. Resolves with a signature
 * or throws — the caller records the outcome against the prize row.
 */
export async function sendPrize({ wallet, amount }) {
  if (!treasury || !connection || !mintKey) throw new Error('payouts are not configured')
  if (!isValidWallet(wallet)) throw new Error('invalid destination wallet')
  if (!(amount > 0)) throw new Error('prize amount is zero')

  const destination = new PublicKey(wallet)
  const mintInfo = await getMint(connection, mintKey)
  const raw = BigInt(Math.round(amount * 10 ** mintInfo.decimals))

  const fromAta = await getAssociatedTokenAddress(mintKey, treasury.publicKey)
  const toAta = await getAssociatedTokenAddress(mintKey, destination)

  const fromAccount = await getAccount(connection, fromAta)
  if (fromAccount.amount < raw) {
    throw new Error('treasury balance is lower than the prize')
  }

  const tx = new Transaction()

  // The winner may never have held this token before.
  let needsAta = false
  try {
    await getAccount(connection, toAta)
  } catch {
    needsAta = true
  }
  if (needsAta) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        treasury.publicKey,
        toAta,
        destination,
        mintKey,
        TOKEN_PROGRAM_ID,
      ),
    )
  }

  tx.add(
    createTransferCheckedInstruction(
      fromAta,
      mintKey,
      toAta,
      treasury.publicKey,
      raw,
      mintInfo.decimals,
      [],
      TOKEN_PROGRAM_ID,
    ),
  )

  return sendAndConfirmTransaction(connection, tx, [treasury], {
    commitment: 'confirmed',
    maxRetries: 3,
  })
}
