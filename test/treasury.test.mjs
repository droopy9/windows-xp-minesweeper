/* ------------------------------------------------------------------ *
 * Treasury tests
 *
 * These cover the parts where a bug costs money: unit conversion, the
 * prize state machine, and the guard that decides whether a payment
 * interrupted mid-flight may be sent again.
 *
 * Run with:  node --test test/
 *
 * The database is PGlite — real Postgres compiled to WASM, in-process,
 * no server and no network — so these run the same SQL that ships to
 * Neon without needing one. That is the point of the seam in sql.mjs.
 * The chain is stubbed, so nothing here can touch a real balance.
 * ------------------------------------------------------------------ */

import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildTransfer, fromBaseUnits, isTerminalError, toBaseUnits } from '../tools/chain.mjs'
import { UNKNOWN_GRACE_MS, batchProblems, resolveInFlight } from '../tools/queue.mjs'

const dir = mkdtempSync(join(tmpdir(), 'xp-treasury-'))
// PGlite takes a directory, not a file. DATABASE_URL must stay unset or
// sql.mjs would reach for Neon — and a developer with a .env loaded is
// exactly who would otherwise run these against a real database.
delete process.env.DATABASE_URL
process.env.DB_PATH = join(dir, 'pgdata')

const db = await import('../server/db.mjs')

after(() => rmSync(dir, { recursive: true, force: true }))

/* ------------------------------------------------------------------ *
 * Amounts
 * ------------------------------------------------------------------ */

describe('token amounts', () => {
  it('converts whole tokens exactly, where floating point would not', () => {
    // 1.1 * 10 ** 9 is 1100000000.0000002 in IEEE 754.
    assert.equal(toBaseUnits('1.1', 9), 1_100_000_000n)
    assert.equal(toBaseUnits(1.1, 9), 1_100_000_000n)
    assert.equal(toBaseUnits('0.000001', 6), 1n)
    assert.equal(toBaseUnits('1000000', 6), 1_000_000_000_000n)
  })

  it('keeps precision past the range a double can hold', () => {
    // 9007199254740993 is the first integer a double cannot represent.
    assert.equal(toBaseUnits('9007199254.740993', 6), 9_007_199_254_740_993n)
  })

  it('refuses amounts finer than the mint allows', () => {
    assert.throws(() => toBaseUnits('0.0000001', 6), /decimal places/)
  })

  it('refuses anything that is not a positive number', () => {
    for (const bad of ['-5', 'abc', '', '1e9', '1.2.3', 'Infinity', 'NaN']) {
      assert.throws(() => toBaseUnits(bad, 6), /not a positive amount/, `accepted ${bad}`)
    }
  })

  it('round-trips through base units', () => {
    for (const [amount, decimals] of [
      ['1', 6],
      ['0.5', 9],
      ['123456.789', 6],
      ['1000000', 0],
    ]) {
      assert.equal(fromBaseUnits(toBaseUnits(amount, decimals), decimals), amount)
    }
  })

  it('names the errors that must never be retried on their own', () => {
    assert.ok(isTerminalError('insufficient token balance: holding 0'))
    assert.ok(isTerminalError('invalid destination wallet: abc'))
    assert.ok(isTerminalError('this mint has a transfer fee'))
    assert.ok(!isTerminalError('failed to fetch'))
    assert.ok(!isTerminalError('blockhash not found'))
  })
})

/* ------------------------------------------------------------------ *
 * Prize state machine
 * ------------------------------------------------------------------ */

const WALLET = 'So11111111111111111111111111111111111111112'

let roundSeq = 0
async function newPrize(overrides = {}) {
  roundSeq += 1
  return db.addPrize({
    roundId: roundSeq,
    mode: 'beginner',
    playerId: `player-${roundSeq}`,
    nick: 'tester',
    wallet: WALLET,
    seconds: 12,
    amount: 100,
    status: db.PRIZE_STATUS.AWAITING,
    ...overrides,
  })
}

describe('prize records', () => {
  before(async () => {
    // Rounds are referenced by prizes, so give the ids something to point at.
    for (let i = 0; i < 40; i++) await db.startRound(600_000)
  })

  it('gives a player back the id it was given, not a number', async () => {
    // The browser generates this, so it is a uuid and not a counter.
    // Coercing it — every other table's id *is* a number — turns it into
    // NaN, which Postgres then refuses as a foreign key.
    const id = 'a3f9c1e2-7b44-4d0a-9e11-5c8d2f6b0a73'
    const written = await db.upsertPlayer({ id, nick: 'texty' })
    assert.equal(written.id, id, 'the player id came back mangled')

    const read = await db.getPlayer(id)
    assert.equal(read.id, id)
    assert.equal(typeof read.created_at, 'number', 'a timestamp was left as a string')
  })

  it('writes one prize per round and mode, however often settlement runs', async () => {
    const first = await newPrize()
    const again = await db.addPrize({
      roundId: first.round_id,
      mode: 'beginner',
      playerId: 'someone-else',
      nick: 'imposter',
      wallet: WALLET,
      seconds: 3,
      amount: 999_999,
      status: db.PRIZE_STATUS.AWAITING,
    })

    assert.equal(again.id, first.id, 'a second settlement created a second obligation')
    assert.equal(again.amount, 100, 'the original prize was overwritten')
    assert.equal(again.nick, 'tester')
  })

  it('approves only from awaiting or failed', async () => {
    const prize = await newPrize()
    assert.ok(await db.approvePrize(prize.id))
    assert.equal((await db.getPrize(prize.id)).status, 'approved')

    // Already approved: a second approval must not re-open anything.
    assert.equal(await db.approvePrize(prize.id), null)

    await db.markSent(prize.id, 'signature-1')
    assert.equal(await db.approvePrize(prize.id), null, 'a paid prize was re-approved')
  })

  it('lets a failed prize be approved again, and clears the old error', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.markFailed(prize.id, 'rpc exploded')
    assert.equal((await db.getPrize(prize.id)).status, 'failed')

    const retried = await db.approvePrize(prize.id)
    assert.equal(retried.status, 'approved')
    assert.equal(retried.error, null, 'the previous error was left on a retried prize')
  })

  it('records the signature before confirmation, and counts attempts', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)

    const sending = await db.markSending(prize.id, 'sig-abc')
    assert.equal(sending.status, 'sending')
    assert.equal(sending.signature, 'sig-abc')
    assert.equal(sending.attempts, 1)

    const secondAttempt = await db.markSending(prize.id, 'sig-def')
    assert.equal(secondAttempt.attempts, 2)
  })

  it('cannot be sent from a status that has not been approved', async () => {
    const prize = await newPrize()
    assert.equal(await db.markSending(prize.id, 'sig'), null, 'an unapproved prize was sent')
    assert.equal(await db.markSent(prize.id, 'sig'), null, 'an unapproved prize was marked paid')
    assert.equal((await db.getPrize(prize.id)).status, 'awaiting')
  })

  it('only lets one of two concurrent operators win a transition', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)

    // Genuinely concurrent, not merely sequential: both statements are in
    // flight before either resolves, which is the case the guard is for.
    const [first, second] = await Promise.all([
      db.transitionPrize(prize.id, 'approved', 'sending'),
      db.transitionPrize(prize.id, 'approved', 'sending'),
    ])

    const won = [first, second].filter(Boolean)
    assert.equal(won.length, 1, 'two operators both moved the same prize')
  })

  it('counts what actually moved, for a daily ceiling', async () => {
    const before = (await db.paidSince(0)).total
    const prize = await newPrize({ amount: 250 })
    await db.approvePrize(prize.id)
    await db.markSending(prize.id, 'sig-paid')
    await db.markSent(prize.id, 'sig-paid')
    assert.equal((await db.paidSince(0)).total, before + 250)
  })

  it('closes a round once, however many schedulers reach the end together', async () => {
    const round = await db.startRound(600_000)

    const [a, b] = await Promise.all([db.settleRound(round.id), db.settleRound(round.id)])

    const winners = [a, b].filter(Boolean)
    assert.equal(winners.length, 1, 'two instances both closed the same round')
    assert.equal(await db.settleRound(round.id), null, 'a settled round was settled again')
  })
})

/* ------------------------------------------------------------------ *
 * The double-payment guard
 * ------------------------------------------------------------------ */

describe('a payment interrupted in flight', () => {
  function stubChain(state, error = null) {
    let calls = 0
    return {
      calls: () => calls,
      signatureOutcome: async () => {
        calls += 1
        return error ? { state, error } : { state }
      },
    }
  }

  it('never resends one that actually landed', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.markSending(prize.id, 'sig-confirmed')

    const chain = stubChain('confirmed')
    const result = await resolveInFlight(await db.getPrize(prize.id), { db, chain })

    assert.equal(result.action, 'paid')
    assert.equal(chain.calls(), 1, 'the chain was not consulted')

    const row = await db.getPrize(prize.id)
    assert.equal(row.status, 'sent')
    assert.equal(row.signature, 'sig-confirmed')
    assert.ok(row.paid_at > 0)
  })

  it('leaves one that is still confirming alone', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.markSending(prize.id, 'sig-pending')

    const result = await resolveInFlight(await db.getPrize(prize.id), {
      db,
      chain: stubChain('pending'),
    })

    assert.equal(result.action, 'wait')
    assert.equal(
      (await db.getPrize(prize.id)).status,
      'sending',
      'a confirming payment was requeued',
    )
  })

  it('requeues one the chain rejected', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.markSending(prize.id, 'sig-failed')

    const result = await resolveInFlight(await db.getPrize(prize.id), {
      db,
      chain: stubChain('failed', '{"InstructionError":[0,"Custom"]}'),
    })

    assert.equal(result.action, 'retry')
    assert.equal((await db.getPrize(prize.id)).status, 'approved')
  })

  it('waits before retrying a signature the RPC has not seen yet', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.markSending(prize.id, 'sig-unknown')

    // Submitted a moment ago: not knowing its fate yet is normal.
    const fresh = await resolveInFlight(await db.getPrize(prize.id), {
      db,
      chain: stubChain('unknown'),
    })
    assert.equal(fresh.action, 'wait', 'a just-submitted payment was retried')
    assert.equal((await db.getPrize(prize.id)).status, 'sending')

    // Long past the window in which its blockhash could still be valid.
    const later = await resolveInFlight(await db.getPrize(prize.id), {
      db,
      chain: stubChain('unknown'),
      now: Date.now() + UNKNOWN_GRACE_MS + 1000,
    })
    assert.equal(later.action, 'retry')
    assert.equal((await db.getPrize(prize.id)).status, 'approved')
  })

  it('requeues one that died before a signature existed', async () => {
    const prize = await newPrize()
    await db.approvePrize(prize.id)
    await db.transitionPrize(prize.id, 'approved', 'sending')

    const chain = stubChain('confirmed')
    const result = await resolveInFlight(await db.getPrize(prize.id), { db, chain })

    assert.equal(result.action, 'retry')
    assert.equal(chain.calls(), 0, 'the chain was asked about a signature that does not exist')
    assert.equal((await db.getPrize(prize.id)).status, 'approved')
  })
})

/* ------------------------------------------------------------------ *
 * Mints that must not be paid from
 * ------------------------------------------------------------------ */

describe('a mint the reader flagged as unpayable', () => {
  it('is refused before any account is even looked up', async () => {
    // No connection is provided: reaching the chain at all would throw a
    // different error, which is exactly how we know the guard ran first.
    await assert.rejects(
      () =>
        buildTransfer(
          { connection: null, keypair: null, mintKey: null },
          {
            wallet: WALLET,
            amount: 100,
            decimals: 6,
            programId: null,
            blockers: ['the mint is non-transferable, so a prize could never be sent'],
          },
        ),
      /cannot be paid from: the mint is non-transferable/,
    )
  })
})

/* ------------------------------------------------------------------ *
 * The security boundary
 * ------------------------------------------------------------------ */

describe('the web server', () => {
  const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'server')

  it('contains no code that can sign a transaction', () => {
    const offences = []
    for (const name of readdirSync(serverDir)) {
      if (!name.endsWith('.mjs')) continue
      const source = readFileSync(join(serverDir, name), 'utf8')
      // Comments may mention these; code may not.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      for (const forbidden of ['TREASURY_SECRET_KEY', 'Keypair', 'sendTransaction', 'chain.mjs']) {
        if (code.includes(forbidden)) offences.push(`${name} references ${forbidden}`)
      }
    }
    assert.deepEqual(offences, [], 'the public server gained the ability to move funds')
  })
})

/* ------------------------------------------------------------------ *
 * Batch guards
 * ------------------------------------------------------------------ */

describe('guards before a batch is signed', () => {
  const base = { tokensHeld: 10_000, solHeld: 1, maxPrize: 1_000_000, ataRentSol: 0.00205 }
  const prize = (over = {}) => ({ id: 1, amount: 100, wallet: WALLET, ...over })

  it('passes a batch the treasury can cover', () => {
    assert.deepEqual(batchProblems({ queue: [prize(), prize({ id: 2 })], ...base }), [])
  })

  it('stops a batch larger than the balance', () => {
    const problems = batchProblems({ queue: [prize({ amount: 20_000 })], ...base })
    assert.match(problems.join(' '), /totals 20000 but the treasury holds 10000/)
  })

  it('stops a prize above the ceiling', () => {
    const problems = batchProblems({ queue: [prize({ amount: 5000 })], ...base, maxPrize: 1000 })
    assert.match(problems.join(' '), /above the 1000 ceiling/)
  })

  it('stops when there is not enough SOL to open accounts for the winners', () => {
    const queue = Array.from({ length: 100 }, (_, i) => prize({ id: i, amount: 1 }))
    const problems = batchProblems({ queue, ...base, solHeld: 0.01 })
    assert.match(problems.join(' '), /needed for account rent/)
  })

  it('stops a prize with no wallet or no amount', () => {
    assert.match(
      batchProblems({ queue: [prize({ wallet: null })], ...base }).join(' '),
      /no wallet/,
    )
    assert.match(batchProblems({ queue: [prize({ amount: 0 })], ...base }).join(' '), /zero tokens/)
  })
})
