import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNet } from './net'
import '../styles/ticker.css'

/* ------------------------------------------------------------------ *
 * $WINDOWS ticker
 *
 * A desk gadget in the Vista mould, but with 1998 hardware: a brushed
 * bezel around a phosphor-green crawl. It shows the contract address,
 * blinks a call to action, and copies the address when pressed.
 *
 * The mint comes from the server over the shared socket. A build can
 * also hard-code one with VITE_TOKEN_CA, which is what you want before
 * the treasury exists.
 * ------------------------------------------------------------------ */

const CA_FALLBACK = (import.meta.env.VITE_TOKEN_CA ?? '').trim()

const COPIED_MS = 1900

function shortCa(value: string): string {
  return value.length > 18 ? `${value.slice(0, 7)}…${value.slice(-7)}` : value
}

/** Animation is decoration here; without it the crawl must still read. */
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return reduced
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // The async clipboard needs a secure context. Over plain http on a
    // LAN address it throws, and the 2003 trick still works.
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.top = '-1000px'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      return ok
    } catch {
      return false
    }
  }
}

export function Ticker({ onClose }: { onClose: () => void }) {
  const board = useNet((s) => s.leaderboard)
  const reduced = usePrefersReducedMotion()

  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef(0)

  const token = board?.token ?? '$WINDOWS'
  // A live server is authoritative; the build-time value is the fallback.
  const ca = (board?.payouts.mint ?? '') || CA_FALLBACK

  const crawl = useMemo(() => {
    if (ca === '') return `${token}   ▪   CONTRACT ADDRESS COMING SOON   ▪   `
    const address = reduced ? shortCa(ca) : ca
    return `CA ${address}   ▪   CLICK TO COPY   ▪   ${token}   ▪   `
  }, [ca, reduced, token])

  // Long addresses need longer to cross, or the crawl reads as a blur.
  const duration = `${Math.max(11, crawl.length * 0.34).toFixed(1)}s`

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onCopy = useCallback(() => {
    if (ca === '') return
    void copyText(ca).then((ok) => {
      setState(ok ? 'copied' : 'failed')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setState('idle'), COPIED_MS)
    })
  }, [ca])

  const label =
    ca === ''
      ? `${token} ticker — no contract address yet`
      : `Copy the ${token} contract address ${ca}`

  return (
    <div className="tick" data-state={state} data-live={ca !== ''}>
      <button
        type="button"
        className="tick__body"
        onClick={onCopy}
        disabled={ca === ''}
        title={ca === '' ? `${token} — contract address coming soon` : `Copy ${ca}`}
        aria-label={label}
      >
        <span className="tick__led" aria-hidden />
        <span className="tick__buy" aria-hidden>
          BUY {token}
        </span>

        <span className="tick__screen">
          <span className="tick__track" style={{ animationDuration: duration }}>
            <span className="tick__run">{crawl}</span>
            {/* The second copy is what makes the loop seamless. */}
            <span className="tick__run" aria-hidden>
              {crawl}
            </span>
          </span>
        </span>

        <span className="tick__copy" aria-hidden>
          {state === 'copied' ? '✔' : state === 'failed' ? '!' : '⧉'}
        </span>
      </button>

      <button
        type="button"
        className="tick__close"
        onClick={onClose}
        aria-label="Hide the ticker"
        title="Hide"
      >
        ×
      </button>

      <span className="tick__bubble" role="status">
        {state === 'copied'
          ? 'Contract address copied'
          : state === 'failed'
            ? 'Could not reach the clipboard'
            : ''}
      </span>
    </div>
  )
}
