import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../art/icons'
import { useNet, type PumpCoin } from '../os/net'
import './explorer.css'
import './pump.css'

/* ------------------------------------------------------------------ *
 * Internet Explorer — a pump.fun browser
 *
 * pump.fun cannot be iframed (`frame-ancestors 'self'`) and its API
 * refuses any request carrying a browser Origin, so the page is rendered
 * here from live data fetched through this project's own proxy. Typing
 * any other address gets the authentic IE failure page: pump.fun is the
 * only site this browser knows how to reach.
 * ------------------------------------------------------------------ */

/** The shape is shared with the socket, so it lives in os/net.ts. */
export type Coin = PumpCoin

type SortKey = 'new' | 'active' | 'top'

const SORT_LABEL: Record<SortKey, string> = {
  new: 'Newly created',
  active: 'Recently active',
  top: 'Top market cap',
}

const HOME = 'https://pump.fun/board'

function money(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  return `$${value.toFixed(0)}`
}

function ago(ts: number | null): string {
  if (!ts) return '—'
  const secs = Math.max(0, (Date.now() - ts) / 1000)
  if (secs < 60) return `${Math.floor(secs)}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86_400) return `${Math.floor(secs / 3600)}h ago`
  return `${Math.floor(secs / 86_400)}d ago`
}

/** True for an address this browser is willing to load. */
function isPumpUrl(value: string): boolean {
  const v = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '')
  return v === 'pump.fun' || v.startsWith('pump.fun/')
}

export function Browser() {
  const [sort, setSort] = useState<SortKey>('new')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [coins, setCoins] = useState<Coin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Coin | null>(null)

  const [address, setAddress] = useState(HOME)
  const [addressDraft, setAddressDraft] = useState(HOME)
  /** Set when the user navigates somewhere that is not pump.fun. */
  const [blocked, setBlocked] = useState<string | null>(null)

  const reqId = useRef(0)

  const pumpLive = useNet((s) => s.pumpLive)
  const netStatus = useNet((s) => s.status)
  const pumpFeed = useNet((s) => s.pumpFeed)

  /**
   * The socket delivers new mints faster than the poll does, so on the
   * newest board they go straight to the top. Keyed by mint, because a
   * coin the socket announced will later turn up in the REST feed too.
   */
  const visible = useMemo(() => {
    if (sort !== 'new' || query.trim() || selected) return coins
    const known = new Set(coins.map((c) => c.mint))
    return [...pumpLive.filter((c) => !known.has(c.mint)), ...coins]
  }, [coins, pumpLive, query, selected, sort])

  const load = useCallback(async (nextSort: SortKey, nextQuery: string) => {
    const id = ++reqId.current
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ sort: nextSort })
      if (nextQuery.trim()) params.set('q', nextQuery.trim())
      const res = await fetch(`/api/pump/coins?${params.toString()}`)
      if (!res.ok) throw new Error(`server responded ${res.status}`)
      const body: unknown = await res.json()
      if (id !== reqId.current) return // a newer request already won

      const list =
        typeof body === 'object' && body !== null && Array.isArray((body as { coins?: unknown }).coins)
          ? ((body as { coins: Coin[] }).coins)
          : []
      setCoins(list)
    } catch (err) {
      if (id !== reqId.current) return
      setError(err instanceof Error ? err.message : String(err))
      setCoins([])
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (blocked) return
    void load(sort, query)
  }, [load, sort, query, blocked])

  // Keep the board fresh the way the real site does.
  useEffect(() => {
    if (blocked || selected) return
    const t = window.setInterval(() => void load(sort, query), 30_000)
    return () => window.clearInterval(t)
  }, [load, sort, query, blocked, selected])

  const goHome = useCallback(() => {
    setBlocked(null)
    setSelected(null)
    setAddress(HOME)
    setAddressDraft(HOME)
  }, [])

  const navigate = useCallback(
    (value: string) => {
      if (isPumpUrl(value)) {
        goHome()
        return
      }
      setBlocked(value.trim() || 'about:blank')
    },
    [goHome],
  )

  const openCoin = useCallback((coin: Coin) => {
    setSelected(coin)
    const url = `https://pump.fun/coin/${coin.mint}`
    setAddress(url)
    setAddressDraft(url)
  }, [])

  const backToBoard = useCallback(() => {
    setSelected(null)
    setAddress(HOME)
    setAddressDraft(HOME)
  }, [])

  const submitSearch = useCallback(() => {
    setSelected(null)
    setQuery(draft)
  }, [draft])

  return (
    <div className="explorer">
      {/* -- IE chrome ------------------------------------------------ */}
      <div className="explorer__toolbar">
        <button
          type="button"
          className="explorer__tool"
          disabled={!selected && !blocked}
          onClick={() => (blocked ? goHome() : backToBoard())}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3 5 8l5 5z" fill={selected || blocked ? '#1f7a1f' : '#a4a49a'} />
          </svg>
          Back
        </button>
        <div className="explorer__tool-sep" />
        <button
          type="button"
          className="explorer__tool"
          onClick={() => void load(sort, query)}
          disabled={Boolean(blocked)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M13 8a5 5 0 1 1-1.6-3.7"
              fill="none"
              stroke="#2f6fc4"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M13 2v4h-4z" fill="#2f6fc4" />
          </svg>
          Refresh
        </button>
        <button type="button" className="explorer__tool" onClick={goHome}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 2 2 8h2v6h3v-4h2v4h3V8h2z" fill="#c8a02c" stroke="#8a6c10" strokeWidth="0.8" />
          </svg>
          Home
        </button>
      </div>

      <form
        className="explorer__address"
        onSubmit={(e) => {
          e.preventDefault()
          navigate(addressDraft)
        }}
      >
        <span className="explorer__address-label">Address</span>
        <div className="explorer__address-field" style={{ padding: 0, gap: 0 }}>
          <Icon name="internet" size={20} style={{ margin: '0 5px' }} />
          <input
            className="xp-input"
            value={addressDraft}
            onChange={(e) => setAddressDraft(e.target.value)}
            spellCheck={false}
            aria-label="Address"
            style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent' }}
          />
        </div>
        <button type="submit" className="explorer__tool" style={{ flex: 'none' }}>
          Go
        </button>
      </form>

      {/* -- Page ----------------------------------------------------- */}
      {blocked ? (
        <CannotDisplay address={blocked} onHome={goHome} />
      ) : (
        <div className="pump">
          <div className="pump__bar">
            <div className="pump__brand">
              pump<span>.fun</span>
              <span
                className="pump__live"
                data-on={netStatus === 'online' && pumpFeed !== 'poll'}
                title={
                  netStatus !== 'online'
                    ? 'Live feed offline, falling back to polling'
                    : pumpFeed === 'poll'
                      ? 'This server cannot hold the mint feed open — the board refreshes on a poll instead'
                      : 'Live feed connected — new mints arrive over the socket'
                }
              >
                <i />
                live
              </span>
            </div>
            <div className="pump__tabs">
              {(['new', 'active', 'top'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="pump__tab"
                  data-active={sort === key}
                  onClick={() => {
                    setSelected(null)
                    setSort(key)
                  }}
                >
                  {SORT_LABEL[key]}
                </button>
              ))}
            </div>
            <div className="pump__search">
              <input
                value={draft}
                placeholder="search name, ticker or mint"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    submitSearch()
                  }
                }}
                aria-label="Search pump.fun"
              />
              <button type="button" onClick={submitSearch}>
                Search
              </button>
            </div>
          </div>

          <div className="pump__body xp-scroll">
            {selected ? (
              <CoinDetail coin={selected} onBack={backToBoard} />
            ) : loading && coins.length === 0 ? (
              <p className="pump__state">
                <span className="pump__spinner" />
                Loading coins from pump.fun…
              </p>
            ) : error ? (
              <p className="pump__state">
                Could not reach pump.fun: {error}
                <br />
                <br />
                The desktop&apos;s API server provides this feed — start it with{' '}
                <code>bun run dev:api</code>.
              </p>
            ) : visible.length === 0 ? (
              <p className="pump__state">
                No coins matched {query ? `“${query}”` : 'this view'}.
              </p>
            ) : (
              <>
                {query ? (
                  <p style={{ margin: '0 0 12px', color: '#8b98a5', fontSize: 13 }}>
                    {visible.length} result{visible.length === 1 ? '' : 's'} for “{query}”
                    {' · '}
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('')
                        setDraft('')
                      }}
                      style={{
                        border: 0,
                        background: 'none',
                        color: '#57d97c',
                        cursor: 'default',
                        font: 'inherit',
                        padding: 0,
                      }}
                    >
                      clear
                    </button>
                  </p>
                ) : null}
                <div className="pump__grid">
                  {visible.map((coin) => (
                    <button
                      key={coin.mint}
                      type="button"
                      className="pump__card"
                      data-live={coin.live === true}
                      onClick={() => openCoin(coin)}
                    >
                      <Thumb coin={coin} />
                      <span className="pump__card-main">
                        <span className="pump__name">
                          {coin.name || 'Untitled'}{' '}
                          <span className="pump__ticker">${coin.symbol}</span>
                        </span>
                        <span className="pump__desc">{coin.description || 'No description.'}</span>
                        <span className="pump__meta">
                          <span className="pump__mc">{money(coin.marketCap)}</span>
                          {coin.live ? (
                            <span className="pump__live-tag">new</span>
                          ) : (
                            <span>{coin.replies} replies</span>
                          )}
                          <span>{ago(coin.created)}</span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="statusbar">
        <div className="statusbar__pane statusbar__pane--grow">
          {blocked ? 'Cannot find server' : loading ? 'Opening page…' : `Done — ${address}`}
        </div>
        <div className="statusbar__pane">Internet</div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Thumb({ coin, big = false }: { coin: Coin; big?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (!coin.image || failed) {
    return (
      <span className="pump__thumb pump__thumb--empty" style={big ? { width: 148, height: 148 } : {}}>
        ?
      </span>
    )
  }
  // Served through the proxy: cached, shrunk, and not a request to a
  // third-party host from the visitor's browser.
  return (
    <img
      className="pump__thumb"
      src={`/api/pump/img?u=${encodeURIComponent(coin.image)}`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={big ? { width: 148, height: 148 } : {}}
    />
  )
}

function CoinDetail({ coin, onBack }: { coin: Coin; onBack: () => void }) {
  return (
    <div className="pump__detail">
      <button type="button" className="pump__back" onClick={onBack}>
        ← Back to the board
      </button>

      <div className="pump__detail-head">
        <Thumb coin={coin} big />
        <div style={{ minWidth: 0 }}>
          <h1>{coin.name || 'Untitled'}</h1>
          <div className="pump__ticker" style={{ fontSize: 17 }}>
            ${coin.symbol}
          </div>
          <p style={{ color: '#8b98a5', lineHeight: 1.6, margin: '10px 0 0' }}>
            {coin.description || 'No description.'}
          </p>
        </div>
      </div>

      <dl className="pump__stats">
        <div className="pump__stat">
          <dt>Market cap</dt>
          <dd className="pump__mc">{money(coin.marketCap)}</dd>
        </div>
        <div className="pump__stat">
          <dt>All-time high</dt>
          <dd>{money(coin.athMarketCap)}</dd>
        </div>
        <div className="pump__stat">
          <dt>Replies</dt>
          <dd>{coin.replies}</dd>
        </div>
        <div className="pump__stat">
          <dt>Created</dt>
          <dd style={{ fontSize: 15 }}>{ago(coin.created)}</dd>
        </div>
        <div className="pump__stat">
          <dt>Last trade</dt>
          <dd style={{ fontSize: 15 }}>{ago(coin.lastTrade)}</dd>
        </div>
        <div className="pump__stat">
          <dt>Bonding curve</dt>
          <dd style={{ fontSize: 15 }}>{coin.complete ? 'Complete' : 'In progress'}</dd>
        </div>
      </dl>

      <p className="pump__mint">
        <strong style={{ color: '#e6edf3' }}>Mint:</strong> {coin.mint}
      </p>

      <div className="pump__links">
        <a href={`https://pump.fun/coin/${coin.mint}`} target="_blank" rel="noreferrer noopener">
          Open on pump.fun ↗
        </a>
        {coin.twitter ? (
          <a href={coin.twitter} target="_blank" rel="noreferrer noopener">
            Twitter ↗
          </a>
        ) : null}
        {coin.website ? (
          <a href={coin.website} target="_blank" rel="noreferrer noopener">
            Website ↗
          </a>
        ) : null}
      </div>
    </div>
  )
}

/** The genuine IE 6 failure page, near enough word for word. */
function CannotDisplay({ address, onHome }: { address: string; onHome: () => void }) {
  return (
    <div className="ie-error xp-scroll">
      <h1>The page cannot be displayed</h1>
      <p>
        The page you are looking for is currently unavailable. This browser has been configured to
        reach <strong>pump.fun</strong> and nothing else.
      </p>
      <hr />
      <p>Please try the following:</p>
      <ul>
        <li>Click the Refresh button, or try again later.</li>
        <li>
          If you typed the address <strong>{address}</strong>, make sure that it is spelled
          correctly — and that it is pump.fun.
        </li>
        <li>
          Click{' '}
          <button
            type="button"
            onClick={onHome}
            style={{
              border: 0,
              background: 'none',
              padding: 0,
              font: 'inherit',
              color: '#00c',
              textDecoration: 'underline',
              cursor: 'default',
            }}
          >
            Home
          </button>{' '}
          to go to the start page.
        </li>
      </ul>
      <hr />
      <p style={{ color: '#555' }}>
        Cannot find server or DNS Error
        <br />
        Internet Explorer
      </p>
    </div>
  )
}
