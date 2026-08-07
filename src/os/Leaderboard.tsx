import { useEffect, useMemo, useState } from 'react'
import { MODES, MODE_LABEL, useNet, type Mode, type PrizeStatus } from './net'
import { getSprites } from '../apps/minesweeper/sprites'
import '../styles/leaderboard.css'

/* ------------------------------------------------------------------ *
 * Prize leaderboard
 *
 * An arcade high-score table: black field, cyan heading, yellow column
 * labels and a per-rank colour cycle. Names are cut to three letters the
 * way a cabinet would, with the full nickname on hover.
 *
 * Pinned to the desktop rather than living in a window, so it stays
 * glanceable while you play.
 * ------------------------------------------------------------------ */

/** The classic per-position colour run. */
const RANK_COLOUR = [
  '#ffffff',
  '#ff4444',
  '#ff9c20',
  '#f7e03c',
  '#f7e03c',
  '#ffcc33',
  '#33ff66',
  '#33ffff',
  '#5599ff',
  '#33ff66',
]

const ORDINAL = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH']

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Three letters, arcade style — falls back to padding a short nickname. */
function initials(nick: string): string {
  const letters = nick.replace(/[^a-z0-9]/gi, '').toUpperCase()
  return (letters.slice(0, 3) || 'AAA').padEnd(3, '.')
}

/** What each prize status means to somebody who just won one. */
const STATUS_LABEL: Record<PrizeStatus, string> = {
  unclaimed: 'no wallet',
  awaiting: 'in review',
  approved: 'queued',
  sending: 'sending',
  sent: 'paid',
  failed: 'failed',
  rejected: 'declined',
}

function shortAddress(value: string): string {
  return value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value
}

export function Leaderboard({ onClose }: { onClose: () => void }) {
  const status = useNet((s) => s.status)
  const me = useNet((s) => s.me)
  const board = useNet((s) => s.leaderboard)
  const walletError = useNet((s) => s.walletError)
  const walletPending = useNet((s) => s.walletPending)
  const lockWallet = useNet((s) => s.lockWallet)
  const clearWalletError = useNet((s) => s.clearWalletError)

  const [mode, setMode] = useState<Mode>('beginner')
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // One shared tick drives the countdown.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [])

  // Reuse the game's own mine bitmap as the cabinet's mascot sprite.
  const mine = useMemo(() => {
    try {
      return getSprites().mineArcade
    } catch {
      return null
    }
  }, [])

  const remaining = board ? board.round.endsAt - now : 0
  const rows = board?.boards[mode] ?? []
  const amount = board?.amounts[mode] ?? 0
  const token = board?.token ?? '$WINDOWS'
  const prizes = useMemo(() => (board?.prizes ?? []).slice(0, 5), [board])

  return (
    <div className="arc" role="complementary" aria-label="Minesweeper prize leaderboard">
      <button type="button" className="arc__close" onClick={onClose} aria-label="Close leaderboard">
        ×
      </button>

      <div className="arc__head">
        <p className="arc__title">High Scores</p>
        <p className="arc__payout" data-soon={remaining < 60_000 && remaining > 0}>
          {status === 'offline' ? (
            'server offline — retrying'
          ) : status !== 'online' ? (
            'connecting…'
          ) : remaining <= 0 ? (
            'settling round…'
          ) : (
            <>
              next payout <b>{board ? mmss(remaining) : '--:--'}</b>
            </>
          )}
        </p>
      </div>

      <div className="arc__modes">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            className="arc__mode"
            data-active={mode === m}
            onClick={() => setMode(m)}
          >
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>

      <div className="arc__body">
        <div className="arc__grid">
          <span className="arc__label">Rank</span>
          <span className="arc__label arc__label--mid">Time</span>
          <span className="arc__label arc__label--end">Name</span>

          {rows.length === 0 ? (
            <p className="arc__empty">
              no {MODE_LABEL[mode]} times yet
              <br />
              — be first —
            </p>
          ) : (
            rows.slice(0, 10).map((row, i) => {
              const colour = RANK_COLOUR[i] ?? '#ffffff'
              const isMe = row.player_id === me?.playerId
              return (
                <Row
                  key={row.player_id}
                  colour={colour}
                  ordinal={ORDINAL[i] ?? `${i + 1}TH`}
                  seconds={row.seconds}
                  nick={row.nick}
                  isMe={isMe}
                />
              )
            })
          )}
        </div>

        {mine ? <img className="arc__mine" src={mine} alt="" /> : null}

        {/* -- Wallet ------------------------------------------------ */}
        <div className="arc__section">
          <p className="arc__section-title">
            {token} wallet {amount > 0 ? `· ${amount} per win` : ''}
          </p>

          {me?.wallet && !editing ? (
            <div className="arc__locked">
              <span style={{ flex: 1 }}>{shortAddress(me.wallet)}</span>
              <button
                type="button"
                className="arc__link"
                onClick={() => {
                  setDraft(me.wallet ?? '')
                  setEditing(true)
                }}
              >
                change
              </button>
            </div>
          ) : (
            <>
              <form
                className="arc__field"
                onSubmit={(e) => {
                  e.preventDefault()
                  lockWallet(draft)
                  setEditing(false)
                }}
              >
                <input
                  className="arc__input"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value)
                    if (walletError) clearWalletError()
                  }}
                  placeholder="enter solana address"
                  spellCheck={false}
                  aria-label="Solana wallet address"
                />
                <button
                  type="submit"
                  className="arc__btn"
                  disabled={walletPending || draft.trim().length < 32}
                >
                  {walletPending ? '···' : 'Enter'}
                </button>
              </form>
              {walletError ? <p className="arc__msg">{walletError}</p> : null}
            </>
          )}
        </div>

        {/* -- Winners ----------------------------------------------- */}
        {prizes.length > 0 ? (
          <div className="arc__section">
            <p className="arc__section-title">Last winners</p>
            {prizes.map((prize) => (
              <div key={prize.id} className="arc__win">
                <span className="arc__win-mode">{prize.mode.slice(0, 3)}</span>
                <span className="arc__win-name" title={prize.nick}>
                  {initials(prize.nick)} · {prize.seconds}s
                </span>
                <span
                  className={`arc__badge arc__badge--${prize.status}`}
                  title={
                    prize.signature
                      ? `signature ${prize.signature}`
                      : (prize.error ?? STATUS_LABEL[prize.status])
                  }
                >
                  {STATUS_LABEL[prize.status] ?? prize.status}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* -- How this works ---------------------------------------- */}
        <div className="arc__section">
          <p className="arc__section-title">How this works</p>
          <p className="arc__help">
            Finish a game and your time is posted here automatically. Every ten minutes the
            fastest run in each mode wins that mode&apos;s <b>{token}</b> prize. Wins are
            reviewed before payment, then sent to the wallet you entered. Paste a public address
            only — never a seed phrase.
          </p>
        </div>
      </div>

      <div className="arc__credit">
        <span>Credit {board?.totals.games ?? 0}</span>
        <span>{board?.totals.players ?? 0} players</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Row({
  colour,
  ordinal,
  seconds,
  nick,
  isMe,
}: {
  colour: string
  ordinal: string
  seconds: number
  nick: string
  isMe: boolean
}) {
  return (
    <>
      <span className={`arc__rank${isMe ? ' arc__you' : ''}`} style={{ color: colour }}>
        {ordinal}
      </span>
      <span className="arc__score" style={{ color: colour }}>
        {seconds}
      </span>
      <span className="arc__name" style={{ color: colour }} title={nick}>
        {initials(nick)}
      </span>
    </>
  )
}
