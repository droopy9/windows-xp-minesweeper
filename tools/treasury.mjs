#!/usr/bin/env node
/* ------------------------------------------------------------------ *
 * Treasury helper
 *
 *   node tools/treasury.mjs new      generate a keypair to pay prizes from
 *   node tools/treasury.mjs check    verify the current configuration
 *
 * `new` prints the secret once and writes nothing to disk — put it in a
 * .env file yourself (.env is git-ignored). Nothing in this project ever
 * stores or transmits a key.
 * ------------------------------------------------------------------ */

import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { getAssociatedTokenAddress, getAccount, getMint } from '@solana/spl-token'
import bs58 from 'bs58'

const cmd = process.argv[2] ?? 'check'

/** Rent for one recipient's token account, refunded to nobody. */
const ATA_RENT_SOL = 0.00204
const FEE_SOL = 0.000005

function line(label, value) {
  console.log(`  ${label.padEnd(26)} ${value}`)
}

if (cmd === 'new') {
  const kp = Keypair.generate()
  console.log('\n  A new treasury keypair. This is the only time the secret is shown.\n')
  line('Public address', kp.publicKey.toBase58())
  console.log('')
  line('TREASURY_SECRET_KEY', bs58.encode(kp.secretKey))
  console.log(`
  Put it in .env (git-ignored) alongside the rest:

    SOLANA_RPC_URL=https://...
    WINDOWS_TOKEN_MINT=<your $WINDOWS mint address>
    TREASURY_SECRET_KEY=<the value above>
    PRIZE_BEGINNER=100
    PRIZE_INTERMEDIATE=250
    PRIZE_EXPERT=1000

  A keypair on its own cannot pay anything. Run "check" to see what else
  the treasury still needs.
`)
  process.exit(0)
}

if (cmd !== 'check') {
  console.error(`unknown command: ${cmd}\nusage: treasury.mjs [new|check]`)
  process.exit(1)
}

/* -- check ---------------------------------------------------------- */

const RPC = process.env.SOLANA_RPC_URL ?? ''
const MINT = process.env.WINDOWS_TOKEN_MINT ?? ''
const SECRET = process.env.TREASURY_SECRET_KEY ?? ''
const amounts = {
  beginner: Number(process.env.PRIZE_BEGINNER ?? 0),
  intermediate: Number(process.env.PRIZE_INTERMEDIATE ?? 0),
  expert: Number(process.env.PRIZE_EXPERT ?? 0),
}

console.log('\n  Treasury check\n')

const problems = []
if (!RPC) problems.push('SOLANA_RPC_URL is not set')
if (!MINT) problems.push('WINDOWS_TOKEN_MINT is not set — the $WINDOWS token must exist first')
if (!SECRET) problems.push('TREASURY_SECRET_KEY is not set — run: node tools/treasury.mjs new')

if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`)
  console.log('\n  Payouts are OFF. Prizes will still be recorded and shown.\n')
  process.exit(1)
}

let treasury
try {
  treasury = SECRET.trim().startsWith('[')
    ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(SECRET)))
    : Keypair.fromSecretKey(bs58.decode(SECRET.trim()))
} catch {
  console.log('  ✗ TREASURY_SECRET_KEY could not be parsed (expected base58 or a JSON array)\n')
  process.exit(1)
}

const connection = new Connection(RPC, 'confirmed')
const mint = new PublicKey(MINT)

line('Treasury', treasury.publicKey.toBase58())
line('Mint', mint.toBase58())
line('Prize amounts', JSON.stringify(amounts))
console.log('')

try {
  const version = await connection.getVersion()
  line('RPC', `ok (solana-core ${version['solana-core']})`)
} catch (err) {
  console.log(`  ✗ RPC unreachable: ${err instanceof Error ? err.message : err}\n`)
  process.exit(1)
}

const sol = (await connection.getBalance(treasury.publicKey)) / LAMPORTS_PER_SOL
line('Treasury SOL', `${sol.toFixed(6)} SOL`)

let decimals = 0
try {
  const info = await getMint(connection, mint)
  decimals = info.decimals
  line('Mint decimals', String(decimals))
  line('Mint supply', (Number(info.supply) / 10 ** decimals).toLocaleString())
} catch (err) {
  console.log(`  ✗ Mint not found on this cluster: ${err instanceof Error ? err.message : err}\n`)
  process.exit(1)
}

let tokens = 0
try {
  const ata = await getAssociatedTokenAddress(mint, treasury.publicKey)
  const account = await getAccount(connection, ata)
  tokens = Number(account.amount) / 10 ** decimals
  line('Treasury balance', `${tokens.toLocaleString()} tokens`)
} catch {
  console.log('  ✗ The treasury holds no token account for this mint — fund it first.')
}

/* -- Verdict -------------------------------------------------------- */

const perRound = amounts.beginner + amounts.intermediate + amounts.expert
const solPerRound = 3 * (ATA_RENT_SOL + FEE_SOL)

console.log('')
if (perRound <= 0) {
  console.log('  ! All PRIZE_* amounts are 0 — a configured treasury will still pay nothing.')
}
if (tokens > 0 && perRound > 0) {
  line('Rounds funded (tokens)', Math.floor(tokens / perRound).toLocaleString())
}
line('SOL per round (worst case)', `~${solPerRound.toFixed(5)} SOL`)
line('Rounds funded (SOL)', sol > 0 ? Math.floor(sol / solPerRound).toLocaleString() : '0')

console.log(`
  Every new winner needs a token account created for them, which costs
  about ${ATA_RENT_SOL} SOL of rent paid by the treasury. Keep SOL topped up or
  payouts start failing even with plenty of tokens.
`)
