/* ------------------------------------------------------------------ *
 * Treasury signing
 *
 * The only module in this project that can move money, and it lives
 * under tools/ on purpose: nothing in server/ imports it, so the
 * long-running public process never holds the treasury key. Payments
 * happen when an operator runs the CLI, with the secret in that
 * command's environment and nowhere else.
 *
 * Everything here is written for a token launched on pump.fun — a
 * classic SPL mint with 6 decimals — but the program is read off the
 * mint account rather than assumed, so a Token-2022 mint works too and
 * an exotic one is refused instead of silently mispaid.
 * ------------------------------------------------------------------ */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  ComputeBudgetProgram,
} from '@solana/web3.js'
import {
  AccountState,
  ExtensionType,
  calculateFee,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAccount,
  getAssociatedTokenAddress,
  getDefaultAccountState,
  getEpochFee,
  getExtensionTypes,
  getMint,
  getTransferFeeConfig,
  getTransferHook,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import bs58 from 'bs58'

/** Rent for one recipient's associated token account. */
export const ATA_RENT_SOL = 0.00204
export const BASE_FEE_SOL = 0.000005

/**
 * A transfer that fails for one of these has no business being retried
 * automatically — the operator has to change something first.
 */
const TERMINAL = [
  /invalid destination/i,
  /insufficient/i,
  /exceeds the maximum/i,
  /not configured/i,
  /transfer fee/i,
]

export function isTerminalError(message) {
  return TERMINAL.some((re) => re.test(String(message)))
}

/** Parses either a base58 key or a JSON byte array, as both are common. */
export function loadKeypair(secret) {
  const trimmed = String(secret ?? '').trim()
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

/**
 * Whole tokens to base units, without floating point in the middle.
 * 1.1 * 10 ** 9 is 1100000000.0000001; a big prize would round to the
 * wrong number of lamports and nobody would notice until it did.
 */
export function toBaseUnits(amount, decimals) {
  const text = typeof amount === 'string' ? amount.trim() : String(amount)
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`not a positive amount: ${text}`)

  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > decimals) {
    throw new Error(`${text} has more than ${decimals} decimal places`)
  }
  const padded = fraction.padEnd(decimals, '0')
  return BigInt(whole + (padded === '' ? '' : padded))
}

export function fromBaseUnits(raw, decimals) {
  const text = String(raw).padStart(decimals + 1, '0')
  const whole = text.slice(0, text.length - decimals)
  const fraction = decimals === 0 ? '' : text.slice(-decimals).replace(/0+$/, '')
  return fraction === '' ? whole : `${whole}.${fraction}`
}

/* ------------------------------------------------------------------ *
 * Treasury handle
 * ------------------------------------------------------------------ */

export function openTreasury({ rpc, mint, secret, commitment = 'confirmed' }) {
  if (!rpc) throw new Error('SOLANA_RPC_URL is not set')
  if (!mint) throw new Error('WINDOWS_TOKEN_MINT is not set')

  const keypair = loadKeypair(secret)
  if (!keypair) {
    throw new Error('TREASURY_SECRET_KEY is missing or could not be parsed')
  }

  let mintKey
  try {
    mintKey = new PublicKey(String(mint).trim())
  } catch {
    throw new Error('WINDOWS_TOKEN_MINT is not a valid address')
  }

  const connection = new Connection(rpc, commitment)
  return { connection, keypair, mintKey, commitment }
}

/**
 * Reads the mint once per command: decimals, token program, and — for
 * Token-2022 — what its extensions do to a transfer.
 *
 * Tokens launched on pump.fun are Token-2022 and carry metadata
 * extensions, so refusing every extended mint would refuse the actual
 * token. Each extension is judged on whether it changes what the winner
 * receives:
 *
 *   blockers  transfer cannot be built correctly, or cannot arrive
 *   fee       it arrives smaller, and by how much
 *   warnings  worth an operator knowing, harmless to the transfer
 */
export async function readMint({ connection, mintKey }) {
  const info = await connection.getAccountInfo(mintKey)
  if (!info) throw new Error(`mint ${mintKey.toBase58()} does not exist on this cluster`)

  const owner = info.owner
  const isToken2022 = owner.equals(TOKEN_2022_PROGRAM_ID)
  if (!isToken2022 && !owner.equals(TOKEN_PROGRAM_ID)) {
    throw new Error(`mint is owned by ${owner.toBase58()}, which is not an SPL token program`)
  }

  const programId = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID
  const mint = await getMint(connection, mintKey, undefined, programId)

  const base = { decimals: mint.decimals, supply: mint.supply, programId, isToken2022 }
  if (!isToken2022 || !mint.tlvData || mint.tlvData.length === 0) {
    return { ...base, extensions: [], blockers: [], warnings: [], transferFee: null }
  }

  const names = getExtensionTypes(mint.tlvData).map((type) => ExtensionType[type] ?? String(type))
  const blockers = []
  const warnings = []

  if (names.includes('NonTransferable')) {
    blockers.push('the mint is non-transferable, so a prize could never be sent')
  }

  // A transfer hook calls another program, which needs account metas
  // this transfer does not know how to resolve.
  const hook = getTransferHook(mint)
  if (hook && !hook.programId.equals(PublicKey.default)) {
    blockers.push(`the mint has a transfer hook (${hook.programId.toBase58()})`)
  }

  // If new accounts default to frozen, the winner's account arrives
  // unusable and the transfer into it fails.
  if (names.includes('DefaultAccountState')) {
    const state = getDefaultAccountState(mint)
    if (state?.state === AccountState.Frozen) {
      blockers.push('new token accounts for this mint default to frozen')
    }
  }

  if (names.includes('PermanentDelegate')) {
    warnings.push('the mint has a permanent delegate, who can move tokens out of any account')
  }
  if (names.includes('PausableConfig')) {
    warnings.push('transfers of this mint can be paused by its authority')
  }
  if (names.includes('MintCloseAuthority')) {
    warnings.push('the mint can be closed by its authority')
  }

  /*
   * A transfer fee does not stop a payment, it shrinks it. Report the
   * rate so the operator sees what actually lands, rather than finding
   * out from a winner.
   */
  let transferFee = null
  const feeConfig = getTransferFeeConfig(mint)
  if (feeConfig) {
    const epoch = BigInt((await connection.getEpochInfo()).epoch)
    const fee = getEpochFee(feeConfig, epoch)
    transferFee = {
      basisPoints: fee.transferFeeBasisPoints,
      maximumFee: fee.maximumFee,
      /** Base units withheld from a transfer of `raw` base units. */
      feeFor: (raw) => calculateFee(fee, BigInt(raw)),
    }
    if (fee.transferFeeBasisPoints > 0) {
      warnings.push(
        `transfers carry a ${fee.transferFeeBasisPoints / 100}% fee, so winners receive less than the prize`,
      )
    }
  }

  return { ...base, extensions: names, blockers, warnings, transferFee }
}

export async function treasuryBalances({ connection, keypair, mintKey, programId, decimals }) {
  const lamports = await connection.getBalance(keypair.publicKey)
  const ata = await getAssociatedTokenAddress(mintKey, keypair.publicKey, false, programId)

  let tokens = 0n
  let hasAccount = true
  try {
    const account = await getAccount(connection, ata, undefined, programId)
    tokens = account.amount
  } catch {
    hasAccount = false
  }

  return {
    sol: lamports / 1_000_000_000,
    lamports,
    ata,
    hasAccount,
    tokens,
    tokensText: fromBaseUnits(tokens, decimals),
  }
}

/* ------------------------------------------------------------------ *
 * Paying
 * ------------------------------------------------------------------ */

/**
 * Builds the transfer. Separated from sending so a dry run can inspect
 * and simulate exactly what a real payment would submit.
 */
export async function buildTransfer(handle, { wallet, amount, decimals, programId, blockers }) {
  const { connection, keypair, mintKey } = handle

  // readMint judged these; refuse here too, so no caller can skip it.
  if (Array.isArray(blockers) && blockers.length > 0) {
    throw new Error(`this mint cannot be paid from: ${blockers.join('; ')}`)
  }

  let destination
  try {
    destination = new PublicKey(String(wallet).trim())
  } catch {
    throw new Error(`invalid destination wallet: ${wallet}`)
  }
  if (!PublicKey.isOnCurve(destination.toBytes())) {
    throw new Error('invalid destination wallet: address is off-curve (a program address)')
  }

  const raw = toBaseUnits(amount, decimals)
  if (raw <= 0n) throw new Error('prize amount is zero')

  const fromAta = await getAssociatedTokenAddress(mintKey, keypair.publicKey, false, programId)
  const toAta = await getAssociatedTokenAddress(mintKey, destination, false, programId)

  const fromAccount = await getAccount(connection, fromAta, undefined, programId)
  if (fromAccount.amount < raw) {
    throw new Error(
      `insufficient token balance: holding ${fromBaseUnits(fromAccount.amount, decimals)}, ` +
        `sending ${fromBaseUnits(raw, decimals)}`,
    )
  }

  const tx = new Transaction()

  // A tip keeps prizes landing when the network is busy. Two instructions
  // is a rounding error next to the rent below.
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }))
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }))

  // The winner has probably never held this token.
  let createdAta = false
  try {
    await getAccount(connection, toAta, undefined, programId)
  } catch {
    createdAta = true
    tx.add(
      createAssociatedTokenAccountInstruction(
        keypair.publicKey,
        toAta,
        destination,
        mintKey,
        programId,
      ),
    )
  }

  if (createdAta) {
    const lamports = await connection.getBalance(keypair.publicKey)
    const needed = (ATA_RENT_SOL + BASE_FEE_SOL) * 1_000_000_000
    if (lamports < needed) {
      throw new Error(
        `insufficient SOL for rent: ${(lamports / 1e9).toFixed(6)} SOL held, ` +
          `~${(needed / 1e9).toFixed(6)} needed to open the winner's token account`,
      )
    }
  }

  tx.add(
    createTransferCheckedInstruction(
      fromAta,
      mintKey,
      toAta,
      keypair.publicKey,
      raw,
      decimals,
      [],
      programId,
    ),
  )

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash(handle.commitment)
  tx.recentBlockhash = blockhash
  tx.lastValidBlockHeight = lastValidBlockHeight
  tx.feePayer = keypair.publicKey

  return { tx, raw, destination, toAta, createdAta, lastValidBlockHeight }
}

export async function simulate(handle, tx) {
  tx.sign(handle.keypair)
  const result = await handle.connection.simulateTransaction(tx)
  if (result.value.err) {
    const logs = (result.value.logs ?? []).slice(-6).join('\n      ')
    throw new Error(`simulation failed: ${JSON.stringify(result.value.err)}\n      ${logs}`)
  }
  return result.value
}

/**
 * Submits, then confirms in two steps so the caller can persist the
 * signature in between. `onSignature` is awaited before confirmation is
 * waited on — that ordering is the whole point.
 */
export async function sendTransfer(handle, tx, { onSignature }) {
  const { connection, keypair } = handle

  const signature = await connection.sendTransaction(tx, [keypair], {
    maxRetries: 5,
    preflightCommitment: handle.commitment,
  })

  if (typeof onSignature === 'function') await onSignature(signature)

  const result = await connection.confirmTransaction(
    {
      signature,
      blockhash: tx.recentBlockhash,
      lastValidBlockHeight: tx.lastValidBlockHeight,
    },
    handle.commitment,
  )

  if (result.value.err) {
    throw new Error(`transaction ${signature} failed on chain: ${JSON.stringify(result.value.err)}`)
  }
  return signature
}

/**
 * Was this signature confirmed? Used to resolve a prize left in
 * "sending" by a crash, before anything considers sending it again.
 */
export async function signatureOutcome(handle, signature) {
  const { value } = await handle.connection.getSignatureStatuses([signature], {
    searchTransactionHistory: true,
  })
  const status = value[0]
  if (!status) return { state: 'unknown' }
  if (status.err) return { state: 'failed', error: JSON.stringify(status.err) }
  if (status.confirmationStatus === 'finalized' || status.confirmationStatus === 'confirmed') {
    return { state: 'confirmed' }
  }
  return { state: 'pending' }
}
