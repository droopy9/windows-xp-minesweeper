import { create } from 'zustand'

/* ------------------------------------------------------------------ *
 * Desktop socket
 *
 * One WebSocket per page, shared by ICQ and the leaderboard. Both need
 * the same identity and the same liveness, and opening two sockets would
 * have every visitor appear twice in the roster.
 * ------------------------------------------------------------------ */

export type Mode = 'beginner' | 'intermediate' | 'expert'

export const MODES: Mode[] = ['beginner', 'intermediate', 'expert']

export const MODE_LABEL: Record<Mode, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  expert: 'Expert',
}

/**
 * The id is a string rather than a counter because the lobby may be
 * shared between several server instances, each numbering its own
 * clients from one. It is only ever compared and used as a key.
 */
export interface ChatUser {
  id: string
  nick: string
}

export type ChatEntry =
  | { type: 'msg'; id: string; nick: string; text: string; ts: number }
  | { type: 'system'; text: string; ts: number }

export interface BoardRow {
  player_id: string
  nick: string
  seconds: number
}

/**
 * Payment is operator-approved, so a prize spends most of its life
 * waiting on a human rather than on the chain.
 */
export type PrizeStatus =
  | 'unclaimed'
  | 'awaiting'
  | 'approved'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'rejected'

export interface Prize {
  id: number
  round_id: number
  mode: Mode
  player_id: string
  nick: string
  wallet: string | null
  seconds: number
  amount: number
  status: PrizeStatus
  signature: string | null
  error: string | null
  created_at: number
}

export interface PayoutStatus {
  /** Always 'manual': nothing is sent without an operator approving it. */
  mode: 'manual'
  configured: boolean
  symbol: string
  mint: string | null
  treasury: string | null
  amounts: Record<Mode, number>
  maxPrize: number
  missing: string[]
  error: string | null
}

export interface LeaderboardState {
  round: { id: number; startedAt: number; endsAt: number; lengthMs: number }
  boards: Record<Mode, BoardRow[]>
  allTime: Record<Mode, BoardRow[]>
  prizes: Prize[]
  payouts: PayoutStatus
  token: string
  amounts: Record<Mode, number>
  totals: { players: number; games: number; wallets: number }
}

export interface Me {
  id: string
  nick: string
  playerId: string
  wallet: string | null
}

/** A pump.fun coin, from either the REST proxy or the live socket. */
export interface PumpCoin {
  mint: string
  name: string
  symbol: string
  description: string
  image: string | null
  marketCap: number | null
  marketCapSol?: number
  athMarketCap: number | null
  created: number | null
  lastTrade: number | null
  replies: number
  twitter: string | null
  website: string | null
  complete: boolean
  creator: string | null
  /** Set only on coins delivered by the socket rather than the poll. */
  live?: boolean
}

const LIVE_MAX = 40

type Status = 'connecting' | 'online' | 'offline'

const PLAYER_KEY = 'desktop.playerId'
const NICK_KEY = 'desktop.nick'

function randomNick(): string {
  const first = ['x', 'dark', 'cool', 'blue', 'cyber', 'lil', 'mega', 'neo', 'sk8r', 'ultra']
  const second = ['wolf', 'ninja', 'angel', 'raver', 'hax0r', 'dragon', 'pixel', 'byte', 'ghost']
  const a = first[Math.floor(Math.random() * first.length)] ?? 'x'
  const b = second[Math.floor(Math.random() * second.length)] ?? 'user'
  return `${a}${b}${Math.floor(Math.random() * 90) + 10}`
}

/** A stable id for this browser, so scores survive a refresh. */
function playerId(): string {
  let id = localStorage.getItem(PLAYER_KEY)
  if (!id) {
    id = crypto.randomUUID?.() ?? `p${Date.now()}${Math.random().toString(36).slice(2, 10)}`
    localStorage.setItem(PLAYER_KEY, id)
  }
  return id
}

function storedNick(): string {
  // Migrate anyone who joined before chat and scores shared an identity.
  const legacy = localStorage.getItem('icq.nick')
  const nick = localStorage.getItem(NICK_KEY) ?? legacy ?? randomNick()
  localStorage.setItem(NICK_KEY, nick)
  return nick
}

interface NetState {
  status: Status
  me: Me | null
  users: ChatUser[]
  chat: ChatEntry[]
  leaderboard: LeaderboardState | null
  /**
   * Whether the server is running the prize side at all.
   *
   * null means it has not said — an old server, or no server. The board
   * stays visible in that case, so a purely static deploy looks the way
   * it always did; only an explicit `false` hides it.
   */
  prizes: boolean | null
  /**
   * How new mints reach the page. 'socket' means the server holds a feed
   * open and pushes them; 'poll' means it cannot — a serverless function
   * gets frozen between requests — and the browser's own refresh is what
   * keeps the board current. null until the server has said.
   */
  pumpFeed: 'socket' | 'poll' | null
  walletError: string | null
  walletPending: boolean
  scoreNotice: string | null
  /** Newest mints pushed by the server, newest first. */
  pumpLive: PumpCoin[]

  say: (text: string) => void
  setNick: (nick: string) => void
  lockWallet: (wallet: string) => void
  submitScore: (mode: Mode, seconds: number) => void
  clearWalletError: () => void
}

let socket: WebSocket | null = null
let started = false

function url(): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}/ws`
}

/** False when the socket is not up, so callers can say so out loud. */
function send(payload: Record<string, unknown>): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify(payload))
  return true
}

/** Guards against a request that is sent but never answered. */
let walletTimer = 0

function failWallet(error: string): void {
  window.clearTimeout(walletTimer)
  useNet.setState({ walletPending: false, walletError: error })
}

function notice(text: string): void {
  useNet.setState({ scoreNotice: text })
  window.setTimeout(() => useNet.setState({ scoreNotice: null }), 6000)
}

export const useNet = create<NetState>((set, get) => ({
  status: 'connecting',
  me: null,
  users: [],
  chat: [],
  leaderboard: null,
  prizes: null,
  pumpFeed: null,
  walletError: null,
  walletPending: false,
  scoreNotice: null,
  pumpLive: [],

  say: (text) => {
    const trimmed = text.trim()
    if (trimmed) send({ type: 'say', text: trimmed })
  },

  setNick: (nick) => {
    const trimmed = nick.trim()
    if (!trimmed) return
    localStorage.setItem(NICK_KEY, trimmed)
    send({ type: 'nick', nick: trimmed })
  },

  lockWallet: (wallet) => {
    const trimmed = wallet.trim()
    if (trimmed === '') return
    set({ walletPending: true, walletError: null })

    if (!send({ type: 'wallet', wallet: trimmed })) {
      failWallet('Not connected to the score server. Try again in a moment.')
      return
    }
    // The server answers every wallet message, but a dropped connection
    // mid-flight would otherwise leave the form spinning for good.
    window.clearTimeout(walletTimer)
    walletTimer = window.setTimeout(() => {
      if (useNet.getState().walletPending) failWallet('No answer from the server. Try again.')
    }, 8000)
  },

  submitScore: (mode, seconds) => {
    if (get().me === null || !send({ type: 'score', mode, seconds })) {
      notice('Offline — that time was not posted to the prize board.')
    }
  },

  clearWalletError: () => set({ walletError: null }),
}))

/** Opens the shared socket. Safe to call more than once. */
export function connectDesktop(): void {
  if (started) return
  started = true

  let attempt = 0

  const open = () => {
    useNet.setState({ status: 'connecting' })

    let next: WebSocket
    try {
      next = new WebSocket(url())
    } catch {
      useNet.setState({ status: 'offline' })
      return
    }
    socket = next

    next.onopen = () => {
      attempt = 0
      next.send(JSON.stringify({ type: 'hello', nick: storedNick(), playerId: playerId() }))
    }

    next.onmessage = (event) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (typeof parsed !== 'object' || parsed === null) return
      const msg = parsed as Record<string, unknown>

      switch (msg.type) {
        case 'welcome': {
          const me = msg.you as Me
          localStorage.setItem(NICK_KEY, me.nick)
          useNet.setState({
            status: 'online',
            me,
            users: (msg.users as ChatUser[]) ?? [],
            chat: (msg.history as ChatEntry[]) ?? [],
            leaderboard: (msg.leaderboard as LeaderboardState) ?? null,
            prizes: msg.prizes === undefined ? null : msg.prizes === true,
            pumpFeed: msg.pumpFeed === 'poll' ? 'poll' : msg.pumpFeed === 'socket' ? 'socket' : null,
          })
          break
        }
        case 'you': {
          const me = msg.you as Me
          localStorage.setItem(NICK_KEY, me.nick)
          useNet.setState((s) => ({ me: s.me ? { ...s.me, ...me } : me }))
          break
        }
        case 'users':
          useNet.setState({ users: (msg.users as ChatUser[]) ?? [] })
          break
        case 'msg':
        case 'system':
          useNet.setState((s) => ({ chat: [...s.chat.slice(-199), msg as unknown as ChatEntry] }))
          break
        case 'leaderboard':
          useNet.setState({ leaderboard: msg.state as LeaderboardState })
          break
        case 'pumpLive': {
          const batch = (msg.coins as PumpCoin[]) ?? []
          if (batch.length === 0) break
          useNet.setState((s) => {
            // A coin arrives twice: once bare, then again once its
            // artwork resolves. Key by mint so the later one wins.
            const byMint = new Map(s.pumpLive.map((c) => [c.mint, c]))
            for (const coin of batch) byMint.delete(coin.mint)
            return {
              pumpLive: [...batch, ...byMint.values()].slice(0, LIVE_MAX),
            }
          })
          break
        }
        case 'walletResult': {
          const okFlag = msg.ok === true
          window.clearTimeout(walletTimer)
          useNet.setState((s) => ({
            walletPending: false,
            walletError: okFlag ? null : ((msg.error as string) ?? 'could not save that address'),
            me: okFlag && s.me ? { ...s.me, wallet: (msg.wallet as string) ?? null } : s.me,
          }))
          break
        }
        case 'scoreResult': {
          const okFlag = msg.ok === true
          useNet.setState({
            scoreNotice: okFlag
              ? `Score submitted for ${String(msg.mode)}.`
              : `Score rejected: ${String(msg.error ?? 'unknown reason')}`,
          })
          window.setTimeout(() => useNet.setState({ scoreNotice: null }), 6000)
          break
        }
        default:
          break
      }
    }

    next.onclose = () => {
      useNet.setState({ status: 'offline' })
      if (useNet.getState().walletPending) failWallet('Connection lost. Try that address again.')
      socket = null
      attempt = Math.min(attempt + 1, 6)
      window.setTimeout(open, 500 * 2 ** (attempt - 1))
    }

    next.onerror = () => next.close()
  }

  open()
}
