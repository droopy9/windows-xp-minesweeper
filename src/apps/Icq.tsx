import { useEffect, useRef, useState } from 'react'
import { IcqIcon } from '../art/icons'
import { useNet } from '../os/net'
import './icq.css'

/* ------------------------------------------------------------------ *
 * ICQ
 *
 * A shared lobby: everyone who has this desktop open is in the same
 * chat. Presence, nicknames and the last stretch of history are owned by
 * the server; the socket itself is the desktop-wide one in os/net.ts,
 * shared with the leaderboard.
 * ------------------------------------------------------------------ */

function hhmm(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function Icq() {
  const status = useNet((s) => s.status)
  const me = useNet((s) => s.me)
  const users = useNet((s) => s.users)
  const log = useNet((s) => s.chat)
  const say = useNet((s) => s.say)
  const setNick = useNet((s) => s.setNick)

  const [draft, setDraft] = useState('')
  const [nickDraft, setNickDraft] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  // Seed the nickname field once the server has told us who we are.
  useEffect(() => {
    if (me?.nick) setNickDraft((current) => current || me.nick)
  }, [me?.nick])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log])

  const send = () => {
    const text = draft.trim()
    if (!text) return
    say(text)
    setDraft('')
  }

  const statusText =
    status === 'online'
      ? `Online — ${users.length} user${users.length === 1 ? '' : 's'}`
      : status === 'connecting'
        ? 'Connecting…'
        : 'Disconnected — retrying'

  return (
    <div className="icq">
      <div className="icq__contacts">
        <div className="icq__brand">
          <IcqIcon size={24} />
          ICQ
        </div>

        <div className="icq__status">
          <span
            className={`icq__dot icq__dot--${
              status === 'online' ? 'on' : status === 'connecting' ? 'wait' : 'off'
            }`}
          />
          {statusText}
        </div>

        <div className="icq__group">Online ({users.length})</div>
        <div className="icq__list xp-scroll">
          {users.length === 0 ? (
            <p style={{ padding: '6px 11px', fontSize: 12, color: '#6f7d8c' }}>
              {status === 'online' ? 'Nobody here yet.' : 'Not connected.'}
            </p>
          ) : (
            users.map((u) => (
              <div key={u.id} className="icq__contact" data-me={me?.id === u.id}>
                <IcqIcon size={18} />
                {u.nick}
                {me?.id === u.id ? ' (you)' : ''}
              </div>
            ))
          )}
        </div>

        <form
          className="icq__nickform"
          onSubmit={(e) => {
            e.preventDefault()
            setNick(nickDraft)
          }}
        >
          <input
            className="xp-input"
            value={nickDraft}
            maxLength={20}
            onChange={(e) => setNickDraft(e.target.value)}
            aria-label="Your nickname"
            placeholder="nickname"
          />
          <button type="submit" className="xp-button" style={{ minWidth: 0, padding: '4px 10px' }}>
            Set
          </button>
        </form>
      </div>

      <div className="icq__session">
        <div className="icq__log xp-scroll" ref={logRef} role="log" aria-live="polite">
          {log.length === 0 ? (
            <p className="icq__line icq__sys">
              No messages yet. Say hello — anyone else with this desktop open will see it.
            </p>
          ) : (
            log.map((entry, i) =>
              entry.type === 'system' ? (
                <p key={`${entry.ts}-${i}`} className="icq__line icq__sys">
                  <span className="icq__time">{hhmm(entry.ts)}</span>
                  {entry.text}
                </p>
              ) : (
                <p key={`${entry.ts}-${i}`} className="icq__line" data-me={me?.id === entry.id}>
                  <span className="icq__time">{hhmm(entry.ts)}</span>
                  <span className="icq__who">{entry.nick}:</span> {entry.text}
                </p>
              ),
            )
          )}
        </div>

        <div className="icq__compose">
          <textarea
            value={draft}
            maxLength={400}
            placeholder={status === 'online' ? 'Type a message…' : 'Waiting for the server…'}
            disabled={status !== 'online'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            aria-label="Message"
          />
          <button
            type="button"
            className="xp-button icq__send"
            onClick={send}
            disabled={status !== 'online' || draft.trim() === ''}
          >
            Send
          </button>
        </div>

        <p className="icq__hint">
          Enter sends, Shift+Enter makes a new line. Your nickname here is the same one that
          appears on the prize leaderboard. Messages are relayed in memory and are not stored.
        </p>
      </div>
    </div>
  )
}
