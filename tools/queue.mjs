/* ------------------------------------------------------------------ *
 * Prize queue logic
 *
 * The rules that decide whether a prize may be sent, kept apart from
 * the CLI that prints them and the chain module that signs. Both the
 * database and the chain are passed in, so this is testable without
 * either — which matters, because the function below is the only thing
 * standing between a crashed payment run and paying somebody twice.
 * ------------------------------------------------------------------ */

/**
 * Decides what to do with a prize left in "sending": a run submitted a
 * transaction and did not survive to see it confirmed.
 *
 * Returns one of:
 *   { action: 'paid' }     already on chain; recorded, do not resend
 *   { action: 'wait' }     still confirming; leave it for the next run
 *   { action: 'retry' }    it can never land now; queued again
 *
 * The default is never "retry": a signature whose fate is unknown is
 * only retried once its blockhash can no longer be valid, and an
 * unknown-but-recent signature is left alone.
 */
export async function resolveInFlight(prize, { db, chain, now = Date.now() }) {
  if (!prize.signature) {
    // Died before a signature existed, so nothing was ever submitted.
    await db.transitionPrize(prize.id, 'sending', 'approved')
    return { action: 'retry', reason: 'no signature was recorded' }
  }

  const outcome = await chain.signatureOutcome(prize.signature)

  if (outcome.state === 'confirmed') {
    await db.markSent(prize.id)
    return { action: 'paid', signature: prize.signature }
  }

  if (outcome.state === 'pending') {
    return { action: 'wait', reason: 'still confirming' }
  }

  if (outcome.state === 'failed') {
    await db.transitionPrize(prize.id, 'sending', 'approved')
    return { action: 'retry', reason: `failed on chain: ${outcome.error ?? 'unknown'}` }
  }

  /*
   * Unknown. An RPC that has forgotten the signature is not proof it
   * never landed, so wait out the window in which it could still be
   * confirmed. A blockhash is valid for 150 slots — about a minute —
   * and this is deliberately generous with that.
   */
  const age = now - (prize.updated_at ?? prize.created_at ?? 0)
  if (age < UNKNOWN_GRACE_MS) {
    return { action: 'wait', reason: 'submitted moments ago; its fate is not yet knowable' }
  }

  await db.transitionPrize(prize.id, 'sending', 'approved')
  return { action: 'retry', reason: 'never landed and can no longer be valid' }
}

/** Comfortably longer than a blockhash can stay valid. */
export const UNKNOWN_GRACE_MS = 5 * 60 * 1000

/**
 * Guards a batch before anything is signed. Returns the reasons it must
 * not proceed; an empty array means it may.
 */
export function batchProblems({ queue, tokensHeld, solHeld, maxPrize, ataRentSol }) {
  const problems = []
  const total = queue.reduce((sum, p) => sum + p.amount, 0)

  if (queue.some((p) => !p.wallet)) problems.push('a prize in the batch has no wallet')
  if (queue.some((p) => !(p.amount > 0))) problems.push('a prize in the batch is for zero tokens')

  const over = queue.find((p) => p.amount > maxPrize)
  if (over) problems.push(`prize #${over.id} is ${over.amount}, above the ${maxPrize} ceiling`)

  if (total > tokensHeld) {
    problems.push(`the batch totals ${total} but the treasury holds ${tokensHeld}`)
  }

  // Worst case every winner is new and needs an account opened.
  const solNeeded = queue.length * ataRentSol
  if (solHeld < solNeeded) {
    problems.push(
      `${solHeld.toFixed(6)} SOL held, up to ${solNeeded.toFixed(6)} needed for account rent`,
    )
  }

  return problems
}
