#!/usr/bin/env node
/* ------------------------------------------------------------------ *
 * Treasury — the operator's console for $WINDOWS prizes
 *
 *   new                     generate a keypair to pay prizes from
 *   check                   verify configuration against the chain
 *   inspect [mint]          can prizes be paid in this token?
 *   prizes [--all]          the queue: who is owed what
 *   approve <id...|--all>   release prizes for payment
 *   reject <id> [reason]    decline one
 *   pay [--id N] [--yes]    send everything approved
 *   send <wallet> <amount>  a one-off transfer, outside the queue
 *
 * This is the only program in the project that can move money. It reads
 * TREASURY_SECRET_KEY from its own environment; the web server never
 * does. Every command that spends asks before it sends, and takes --yes
 * only when you mean it.
 * ------------------------------------------------------------------ */

import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

import { batchProblems, resolveInFlight } from './queue.mjs'
import {
  ATA_RENT_SOL,
  BASE_FEE_SOL,
  buildTransfer,
  fromBaseUnits,
  isTerminalError,
  openTreasury,
  readMint,
  sendTransfer,
  signatureOutcome,
  simulate,
  toBaseUnits,
  treasuryBalances,
} from './chain.mjs'

/* ------------------------------------------------------------------ *
 * Arguments
 * ------------------------------------------------------------------ */

const argv = process.argv.slice(2)
const cmd = argv[0] ?? 'check'
const flags = new Set(argv.filter((a) => a.startsWith('--')))
const positional = argv.slice(1).filter((a) => !a.startsWith('--'))

const YES = flags.has('--yes')
const ALL = flags.has('--all')

function flagValue(name) {
  const index = argv.indexOf(name)
  return index === -1 ? null : (argv[index + 1] ?? null)
}

/* ------------------------------------------------------------------ *
 * Output
 * ------------------------------------------------------------------ */

const C = {
  dim: (s) => `[2m${s}[0m`,
  bold: (s) => `[1m${s}[0m`,
  green: (s) => `[32m${s}[0m`,
  yellow: (s) => `[33m${s}[0m`,
  red: (s) => `[31m${s}[0m`,
  cyan: (s) => `[36m${s}[0m`,
}

function line(label, value) {
  console.log(`  ${String(label).padEnd(28)} ${value}`)
}

function fail(message) {
  console.error(`\n  ${C.red('✗')} ${message}\n`)
  process.exit(1)
}

const STATUS_COLOUR = {
  awaiting: C.yellow,
  approved: C.cyan,
  sending: C.cyan,
  sent: C.green,
  failed: C.red,
  rejected: C.dim,
  unclaimed: C.dim,
}

function short(value, head = 6, tail = 6) {
  const text = String(value ?? '')
  return text.length > head + tail + 1 ? `${text.slice(0, head)}…${text.slice(-tail)}` : text
}

async function confirm(question) {
  if (YES) return true
  if (!stdin.isTTY) {
    console.log(`  ${C.dim('not a terminal, and --yes was not given; nothing was sent')}`)
    return false
  }
  const rl = createInterface({ input: stdin, output: stdout })
  const answer = await rl.question(`  ${question} `)
  rl.close()
  return answer.trim().toLowerCase() === 'yes'
}

/* ------------------------------------------------------------------ *
 * new — the one command that needs no configuration
 * ------------------------------------------------------------------ */

if (cmd === 'new') {
  const kp = Keypair.generate()
  console.log('\n  A new treasury keypair. This is the only time the secret is shown.\n')
  line('Public address', kp.publicKey.toBase58())
  console.log('')
  line('TREASURY_SECRET_KEY', bs58.encode(kp.secretKey))
  console.log(`
  Put it in .env, which is git-ignored, alongside:

    SOLANA_RPC_URL=https://...            a paid endpoint; the public one is throttled
    WINDOWS_TOKEN_MINT=<mint address>     from pump.fun, once the token is live
    TREASURY_ADDRESS=${kp.publicKey.toBase58()}
    TREASURY_SECRET_KEY=<the value above>
    PRIZE_BEGINNER=100
    PRIZE_INTERMEDIATE=250
    PRIZE_EXPERT=1000

  TREASURY_ADDRESS is the public half, and is all the web server ever
  reads. Keep TREASURY_SECRET_KEY out of the server's environment — only
  this CLI needs it.

  Then fund that address with the token and a little SOL, and run:

    node tools/treasury.mjs check
`)
  process.exit(0)
}

/* ------------------------------------------------------------------ *
 * Shared configuration for every other command
 * ------------------------------------------------------------------ */

const RPC = (process.env.SOLANA_RPC_URL ?? '').trim()
const MINT = (process.env.WINDOWS_TOKEN_MINT ?? '').trim()
const SECRET = (process.env.TREASURY_SECRET_KEY ?? '').trim()
const SYMBOL = process.env.TOKEN_SYMBOL ?? '$WINDOWS'

const AMOUNTS = {
  beginner: Number(process.env.PRIZE_BEGINNER ?? 0),
  intermediate: Number(process.env.PRIZE_INTERMEDIATE ?? 0),
  expert: Number(process.env.PRIZE_EXPERT ?? 0),
}

/** Loaded lazily: the queue commands work with no chain access at all. */
async function db() {
  return import('../server/db.mjs')
}

function requireChain() {
  const problems = []
  if (!RPC) problems.push('SOLANA_RPC_URL is not set')
  if (!MINT) problems.push('WINDOWS_TOKEN_MINT is not set — launch the token first')
  if (!SECRET) problems.push('TREASURY_SECRET_KEY is not set — run: node tools/treasury.mjs new')
  if (problems.length) {
    console.error('')
    for (const p of problems) console.error(`  ${C.red('✗')} ${p}`)
    console.error('')
    process.exit(1)
  }
  return openTreasury({ rpc: RPC, mint: MINT, secret: SECRET })
}

/* ------------------------------------------------------------------ *
 * check
 * ------------------------------------------------------------------ */

async function check() {
  console.log('\n  Treasury check\n')

  const problems = []
  if (!RPC) problems.push('SOLANA_RPC_URL is not set')
  if (!MINT) problems.push('WINDOWS_TOKEN_MINT is not set — the token must exist first')
  if (!SECRET) problems.push('TREASURY_SECRET_KEY is not set — run: node tools/treasury.mjs new')

  if (problems.length) {
    for (const p of problems) console.log(`  ${C.red('✗')} ${p}`)
    console.log(`
  Prizes are still recorded and shown on the leaderboard. They wait in
  the queue until the treasury is configured and you approve them.
`)
    process.exit(1)
  }

  const handle = requireChain()
  line('Treasury', handle.keypair.publicKey.toBase58())
  line('Mint', handle.mintKey.toBase58())
  line('Prize amounts', JSON.stringify(AMOUNTS))
  console.log('')

  try {
    const version = await handle.connection.getVersion()
    line('RPC', C.green(`ok (solana-core ${version['solana-core']})`))
  } catch (err) {
    fail(`RPC unreachable: ${err instanceof Error ? err.message : err}`)
  }

  let mint
  try {
    mint = await readMint(handle)
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }

  reportMint(mint)

  const balances = await treasuryBalances({ ...handle, ...mint })
  line('Treasury SOL', `${balances.sol.toFixed(6)} SOL`)
  line(
    'Treasury balance',
    balances.hasAccount
      ? `${balances.tokensText} ${SYMBOL}`
      : C.red('no token account — fund the treasury with the token first'),
  )

  /* -- What that buys ---------------------------------------------- */

  const perRound = AMOUNTS.beginner + AMOUNTS.intermediate + AMOUNTS.expert
  const solPerRound = 3 * (ATA_RENT_SOL + BASE_FEE_SOL)

  console.log('')
  if (perRound <= 0) {
    console.log(`  ${C.yellow('!')} every PRIZE_* is 0 — approving a prize would send nothing.`)
  } else if (balances.hasAccount) {
    const rounds = Number(fromBaseUnits(balances.tokens, mint.decimals)) / perRound
    line('Rounds funded (tokens)', Math.floor(rounds).toLocaleString())
  }
  line('SOL per round (worst case)', `~${solPerRound.toFixed(5)} SOL`)
  line('Rounds funded (SOL)', Math.floor(balances.sol / solPerRound).toLocaleString())

  const { prizesByStatus } = await db()
  console.log('')
  line('Awaiting approval', String((await prizesByStatus(['awaiting'])).length))
  line('Approved, unpaid', String((await prizesByStatus(['approved'])).length))
  const sending = await prizesByStatus(['sending'])
  if (sending.length > 0) {
    line('In flight', C.yellow(`${sending.length} — run "pay" to resolve them`))
  }

  console.log(`
  Every first-time winner needs a token account opening for them, which
  costs about ${ATA_RENT_SOL} SOL of rent from the treasury. Keep SOL topped up, or
  payouts start failing while the token balance still looks healthy.
`)
}

/** Everything about a mint that decides whether prizes can be paid. */
function reportMint(mint) {
  line('Token program', mint.isToken2022 ? 'Token-2022' : 'SPL Token')
  line('Mint decimals', String(mint.decimals))
  line('Mint supply', fromBaseUnits(mint.supply, mint.decimals))
  if (mint.extensions?.length) line('Extensions', mint.extensions.join(', '))

  if (mint.transferFee && mint.transferFee.basisPoints > 0) {
    const sample = toBaseUnits('1000', mint.decimals)
    const fee = mint.transferFee.feeFor(sample)
    line(
      'Transfer fee',
      C.yellow(
        `${mint.transferFee.basisPoints / 100}% — a 1000 prize arrives as ` +
          `${fromBaseUnits(sample - fee, mint.decimals)}`,
      ),
    )
  }

  for (const warning of mint.warnings ?? []) {
    console.log(`  ${C.yellow('!')} ${warning}`)
  }
  for (const blocker of mint.blockers ?? []) {
    console.log(`  ${C.red('✗')} ${blocker}`)
  }
}

/* ------------------------------------------------------------------ *
 * inspect — is this mint payable at all?
 * ------------------------------------------------------------------ */

async function inspect() {
  const address = positional[0] ?? MINT
  if (!address) fail('usage: treasury.mjs inspect <mint address>')
  if (!RPC) fail('SOLANA_RPC_URL is not set')

  // No secret needed to read a mint; a throwaway key gives the reader a
  // shape to work with and signs nothing.
  const handle = openTreasury({
    rpc: RPC,
    mint: address,
    secret: bs58.encode(Keypair.generate().secretKey),
  })

  console.log(`\n  Inspecting ${address}\n`)
  const mint = await readMint(handle)
  reportMint(mint)

  console.log('')
  if (mint.blockers?.length) {
    console.log(`  ${C.red('This mint cannot be used for prizes as it stands.')}\n`)
    process.exit(1)
  }
  console.log(`  ${C.green('✓')} payable — prizes can be sent in this token.\n`)
}

/* ------------------------------------------------------------------ *
 * prizes
 * ------------------------------------------------------------------ */

async function listPrizes() {
  const { prizesByStatus } = await db()
  const statuses = ALL
    ? ['unclaimed', 'awaiting', 'approved', 'sending', 'sent', 'failed', 'rejected']
    : ['awaiting', 'approved', 'sending', 'failed']

  const rows = await prizesByStatus(statuses, 200)
  console.log(
    `\n  Prize queue ${C.dim(ALL ? '(everything)' : '(open items — --all for the rest)')}\n`,
  )

  if (rows.length === 0) {
    console.log(`  ${C.dim('nothing here')}\n`)
    return
  }

  console.log(C.dim('   ID  STATUS     MODE          AMOUNT  WINNER          WALLET        TIME'))
  for (const p of rows) {
    const colour = STATUS_COLOUR[p.status] ?? ((s) => s)
    console.log(
      `  ${String(p.id).padStart(3)}  ` +
        colour(p.status.padEnd(9)) +
        `  ${p.mode.padEnd(12)}  ` +
        `${String(p.amount).padStart(6)}  ` +
        `${String(p.nick).slice(0, 14).padEnd(14)}  ` +
        `${(p.wallet ? short(p.wallet, 4, 4) : '—').padEnd(12)}  ` +
        `${p.seconds}s`,
    )
    if (p.error) console.log(`       ${C.red(p.error.slice(0, 96))}`)
    if (p.signature) console.log(`       ${C.dim(p.signature)}`)
  }

  const owed = rows
    .filter((p) => p.status === 'awaiting' || p.status === 'approved')
    .reduce((sum, p) => sum + p.amount, 0)

  console.log(`\n  ${C.bold(`${owed} ${SYMBOL}`)} across ${rows.length} open item(s)`)
  console.log(`  ${C.dim('approve with: node tools/treasury.mjs approve <id...>')}\n`)
}

/* ------------------------------------------------------------------ *
 * approve / reject
 * ------------------------------------------------------------------ */

async function approve() {
  const { approvePrize, prizesByStatus, getPrize } = await db()

  const targets = ALL
    ? (await prizesByStatus(['awaiting'])).map((p) => p.id)
    : positional.map(Number).filter(Number.isInteger)

  if (targets.length === 0) {
    fail('nothing to approve. Pass ids, or --all for everything awaiting.')
  }

  console.log('')
  for (const id of targets) {
    const before = await getPrize(id)
    if (!before) {
      console.log(`  ${C.red('✗')} #${id} does not exist`)
      continue
    }
    if (!before.wallet) {
      console.log(`  ${C.red('✗')} #${id} has no wallet — there is nobody to pay`)
      continue
    }
    const row = await approvePrize(id)
    if (!row) {
      console.log(`  ${C.dim('-')} #${id} is "${before.status}", not awaiting or failed`)
      continue
    }
    console.log(
      `  ${C.green('✓')} #${id} approved — ${row.amount} ${SYMBOL} to ${short(row.wallet)}`,
    )
  }
  console.log(`\n  ${C.dim('send them with: node tools/treasury.mjs pay')}\n`)
}

async function reject() {
  const { transitionPrize, getPrize, markFailed } = await db()
  const id = Number(positional[0])
  if (!Number.isInteger(id)) fail('usage: treasury.mjs reject <id> [reason]')

  const before = await getPrize(id)
  if (!before) fail(`#${id} does not exist`)

  const reason = positional.slice(1).join(' ')
  // Record the reason first; the status move is what makes it final.
  if (reason) await markFailed(id, reason)

  const row = await transitionPrize(id, ['awaiting', 'approved', 'failed'], 'rejected')
  if (!row) fail(`#${id} is "${before.status}" and cannot be rejected`)

  console.log(`\n  ${C.green('✓')} #${id} rejected${reason ? `: ${reason}` : ''}\n`)
}

/* ------------------------------------------------------------------ *
 * pay
 * ------------------------------------------------------------------ */

async function pay() {
  const handle = requireChain()
  const dbApi = await db()
  const mint = await readMint(handle)

  const only = flagValue('--id')
  const wanted = only ? [Number(only)] : null

  const inFlight = await dbApi.prizesByStatus(['sending'], 50)
  if (inFlight.length > 0) {
    console.log(`\n  Resolving ${inFlight.length} in-flight payment(s)\n`)
    const chain = { signatureOutcome: (sig) => signatureOutcome(handle, sig) }
    for (const prize of inFlight) {
      const result = await resolveInFlight(prize, { db: dbApi, chain })
      const glyph =
        result.action === 'paid' ? C.green('✓') : result.action === 'wait' ? C.yellow('…') : C.dim('-')
      const note =
        result.action === 'paid'
          ? `was already paid (${short(prize.signature, 8, 8)})`
          : `${result.action}: ${result.reason}`
      console.log(`  ${glyph} #${prize.id} ${note}`)
    }
  }

  let queue = await dbApi.prizesByStatus(['approved'], 50)
  if (wanted) queue = queue.filter((p) => wanted.includes(p.id))

  if (queue.length === 0) {
    console.log(`\n  ${C.dim('nothing approved and unpaid')}\n`)
    return
  }

  if (mint.blockers?.length) {
    console.error('')
    for (const blocker of mint.blockers) console.error(`  ${C.red('✗')} ${blocker}`)
    console.error('')
    process.exit(1)
  }
  for (const warning of mint.warnings ?? []) console.log(`  ${C.yellow('!')} ${warning}`)

  const total = queue.reduce((sum, p) => sum + p.amount, 0)
  const balances = await treasuryBalances({ ...handle, ...mint })

  console.log(`\n  ${C.bold('About to send')}\n`)
  for (const p of queue) {
    // With a transfer fee the winner receives less than the prize, so
    // say what actually lands rather than what was promised.
    let net = ''
    if (mint.transferFee && mint.transferFee.basisPoints > 0) {
      const raw = toBaseUnits(String(p.amount), mint.decimals)
      const arrives = raw - mint.transferFee.feeFor(raw)
      net = C.yellow(`  arrives as ${fromBaseUnits(arrives, mint.decimals)}`)
    }
    console.log(
      `   #${String(p.id).padStart(3)}  ${String(p.amount).padStart(8)} ${SYMBOL}  →  ${p.wallet}` +
        `  ${C.dim(`${p.mode}, ${p.seconds}s, ${p.nick}`)}${net}`,
    )
  }
  console.log('')
  line('Total', `${total} ${SYMBOL}`)
  line('Treasury holds', `${balances.tokensText} ${SYMBOL}`)
  line('Treasury SOL', `${balances.sol.toFixed(6)} SOL`)

  if (!balances.hasAccount) fail('the treasury holds no account for this mint')

  const problems = batchProblems({
    queue,
    tokensHeld: Number(balances.tokensText),
    solHeld: balances.sol,
    maxPrize: Number(process.env.MAX_PRIZE ?? 1_000_000),
    ataRentSol: ATA_RENT_SOL + BASE_FEE_SOL,
  })
  if (problems.length > 0) {
    console.error('')
    for (const problem of problems) console.error(`  ${C.red('✗')} ${problem}`)
    console.error('')
    process.exit(1)
  }

  console.log('')
  const ok = await confirm(
    `Send ${C.bold(`${total} ${SYMBOL}`)} to ${queue.length} winner(s)? type "yes":`,
  )
  if (!ok) {
    console.log(`\n  ${C.dim('nothing sent')}\n`)
    return
  }

  console.log('')
  let sent = 0
  for (const prize of queue) {
    try {
      const built = await buildTransfer(handle, {
        wallet: prize.wallet,
        amount: prize.amount,
        decimals: mint.decimals,
        programId: mint.programId,
        blockers: mint.blockers,
      })

      const signature = await sendTransfer(handle, built.tx, {
        // Persisted before confirmation is awaited. If this process dies
        // in the next second, the next run finds the signature and asks
        // the chain rather than sending a second time.
        // sendTransfer awaits this before it waits on confirmation, so
        // the row carries the signature before the transaction can be
        // known to have landed. That ordering is what stops a crash here
        // becoming a second transfer — it has to stay awaited.
        onSignature: async (sig) => {
          await dbApi.markSending(prize.id, sig)
        },
      })

      await dbApi.markSent(prize.id, signature)
      sent++
      console.log(`  ${C.green('✓')} #${prize.id}  ${prize.amount} ${SYMBOL}  ${C.dim(signature)}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await dbApi.markFailed(prize.id, message)
      console.log(`  ${C.red('✗')} #${prize.id}  ${message}`)
      if (isTerminalError(message)) {
        console.log(`     ${C.dim('fix that before retrying; it will not retry on its own')}`)
      }
    }
  }

  console.log(`\n  ${sent}/${queue.length} paid.\n`)
}

/* ------------------------------------------------------------------ *
 * send — one-off, outside the queue
 * ------------------------------------------------------------------ */

async function sendOneOff() {
  const [wallet, amount] = positional
  if (!wallet || !amount) fail('usage: treasury.mjs send <wallet> <amount> [--yes]')

  const handle = requireChain()
  const mint = await readMint(handle)

  const built = await buildTransfer(handle, {
    wallet,
    amount,
    decimals: mint.decimals,
    programId: mint.programId,
    blockers: mint.blockers,
  })

  console.log('')
  line('To', wallet)
  line('Amount', `${amount} ${SYMBOL}`)
  line('Token account', built.createdAta ? 'will be created (~0.002 SOL rent)' : 'exists')

  await simulate(handle, built.tx)
  console.log(`  ${C.green('✓')} simulated cleanly`)

  console.log('')
  const ok = await confirm(`Send ${C.bold(`${amount} ${SYMBOL}`)} to ${short(wallet)}? type "yes":`)
  if (!ok) {
    console.log(`\n  ${C.dim('nothing sent')}\n`)
    return
  }

  // A fresh blockhash: the confirmation prompt may have sat a while.
  const fresh = await buildTransfer(handle, {
    wallet,
    amount,
    decimals: mint.decimals,
    programId: mint.programId,
    blockers: mint.blockers,
  })
  const signature = await sendTransfer(handle, fresh.tx, {
    onSignature: (sig) => console.log(`  ${C.dim(`submitted ${sig}`)}`),
  })
  console.log(`\n  ${C.green('✓')} sent — ${signature}\n`)
}

/* ------------------------------------------------------------------ *
 * Dispatch
 * ------------------------------------------------------------------ */

const commands = {
  check,
  inspect,
  prizes: listPrizes,
  approve,
  reject,
  pay,
  send: sendOneOff,
}

const run = commands[cmd]
if (!run) {
  console.error(`
  unknown command: ${cmd}

  usage: treasury.mjs <command>

    new                      generate a treasury keypair
    check                    verify configuration against the chain
    inspect [mint]           can prizes be paid in this token?
    prizes [--all]           the prize queue
    approve <id...> | --all  release prizes for payment
    reject <id> [reason]     decline one
    pay [--id N] [--yes]     send everything approved
    send <wallet> <amount>   a one-off transfer
`)
  process.exit(1)
}

try {
  await run()
  process.exit(0)
} catch (err) {
  // Expected failures — a bad mint, an unreachable RPC — read better as
  // one line. Pass --debug when the stack is what you actually want.
  const detail = err instanceof Error ? err.message : String(err)
  if (flags.has('--debug') && err instanceof Error) console.error(err.stack)
  fail(detail)
}
