# Windows XP — browser edition

A single web page that *is* a Windows XP desktop. Open the URL and you get Bliss, desktop
icons, a Start menu and a taskbar. Everything else happens in draggable windows inside that
page — Minesweeper, 3D Pinball, Paint, Winamp, a live pump.fun browser, and an ICQ chat
shared with everyone else who has the page open.

```bash
bun install
bun run dev          # web on :5173, API + chat on :8787
```

`bun run dev` starts two processes: Vite for the page, and `server/index.mjs` for the
back end. Vite proxies `/api` and `/ws` to it, so you only ever open the Vite URL.

```bash
bun run build && bun run start   # one process, one origin, on :8787
bun run typecheck
bun run music                    # re-render the Winamp tracks
bun run test                     # payouts, the prize state machine, the shared lobby
```

Deep link straight to an app with `?app=minesweeper` (`?app=browser`, `?app=icq`,
`?app=explorer&arg=myPictures`, …). The desktop is still underneath it.

## What's installed

**Minesweeper** — Beginner 9×9/10, Intermediate 16×16/40, Expert 30×16/99 and Custom.
First click is never a mine. Right-click flags, right-click again for `?`. Both mouse
buttons — or the middle button — chord a satisfied number. Losing reveals the field and
crosses out the flags you got wrong; winning offers the Best Times table, which persists.

**3D Pinball — Space Cadet** — the whole table, simulated: a plunger you charge, two
flippers on a rotating capsule solver, pop bumpers, a drop-target bank that raises the
multiplier, three rank lanes that promote you from Cadet to Fleet Admiral, a Hyperspace
saucer, and a tilt meter that punishes a third nudge. Z and `/` flip, Space launches, X and
C nudge, F2 starts, F3 pauses. High scores persist.

**Token ticker** — a desk gadget above the taskbar: a phosphor crawl of the $WINDOWS contract
address with a blinking call to action. Click it to copy the address. It reads the mint the
API publishes, or `VITE_TOKEN_CA` from the build when there is no server. Right-click the
desktop to hide it.

**Paint** — a real canvas. Pencil, brush, eraser, airbrush, flood fill, colour picker, line,
rectangle, filled rectangle, ellipse; four brush sizes; the classic 28-colour palette; undo,
flip, invert, and Save As PNG. Left button paints foreground, right button background.

**Winamp** — plays four chiptune tracks with a working transport, seek, volume, shuffle and
repeat. The green bars are a real FFT of the audio via a WebAudio `AnalyserNode`, not an
animation.

**Internet Explorer** — a live pump.fun browser: newly created, recently active and top
market cap, with search over name, ticker, mint and description, and a detail page per coin.
Type any other address and you get the authentic *"The page cannot be displayed"* — pump.fun
is the only site this browser knows.

**ICQ** — a shared lobby. Everyone with the page open is in the same room; the server owns
nicknames, presence and the last 60 messages. Nothing is stored on disk.

**Explorer, Notepad, Picture and Fax Viewer** — folders that open into folders with a back
stack and the blue XP task pane; a real editable Notepad; and a picture viewer for the memes
in My Pictures.

## The $WINDOWS prize leaderboard

An arcade high-score table is pinned to the right of the desktop from the moment the page
loads — black field, cyan heading, the classic per-rank colour cycle, three-letter initials
(full nickname on hover) and a CREDIT line. It shows a ten-minute countdown, a board per mode,
and a field to enter a Solana address. Finish a game
and your time posts automatically; when the clock hits zero the fastest run in each mode wins
that mode's prize and a new round starts.

Scores, players, wallets, rounds and prize records live in Postgres, so standings survive a
restart and are shared across every visitor — and across every server, which is what lets the
prize side run somewhere with no disk of its own.

### How payment works

**Nothing is ever sent automatically.** When a round ends the winner is recorded as a prize
row, and there it stays until a human approves it. That is a deliberate answer to the trust
problem below: a fabricated time can win a round, but it cannot move a token on its own.

Two processes, with different privileges:

| | reads | can it sign? |
|---|---|---|
| the web server | mint, amounts, treasury **address** | **no** |
| `tools/treasury.mjs` | those plus `TREASURY_SECRET_KEY` | yes, when you run it |

`server/` contains no keypair handling, no signing and no import of `tools/chain.mjs` — a test
asserts that and fails the suite if it ever changes. Compromising the public server gets an
attacker the leaderboard, not the treasury.

A prize moves through:

```
unclaimed                    winner never entered a wallet — nobody to pay
awaiting  → approved         you released it
          → rejected         you declined it
approved  → sending          submitted, signature recorded before confirming
sending   → sent             confirmed on chain
          → approved         never landed; safe to try again
failed    → approved         you retried it
```

The signature is written to the database **before** confirmation is awaited. If the process
dies mid-payment, the next run finds that signature and asks the chain what happened instead
of sending a second transfer. `(round_id, mode)` is unique, so settling the same round twice
cannot create a second obligation either.

### Running a payout

```bash
node tools/treasury.mjs new                 # generate a treasury keypair
node tools/treasury.mjs inspect <mint>      # can prizes be paid in this token?
node tools/treasury.mjs check               # verify config against the chain
node tools/treasury.mjs prizes              # the queue
node tools/treasury.mjs approve 7 8         # release two, or --all
node tools/treasury.mjs reject 9 "faked"    # decline one
node tools/treasury.mjs pay                 # send everything approved
node tools/treasury.mjs send <wallet> 100   # a one-off, outside the queue
```

`pay` prints the whole batch, the treasury balance and the SOL on hand, then asks you to type
`yes`. It refuses the batch outright if the total exceeds the balance, if a single prize is
above `MAX_PRIZE`, or if there is not enough SOL to open token accounts for the winners. Pass
`--yes` only when you mean it.

### What the treasury needs

1. **The token to exist.** On pump.fun the mint address only appears once it is live.
2. **A treasury keypair** — `node tools/treasury.mjs new` prints the secret once and writes
   nothing to disk. Put it in `.env`, which is git-ignored.
3. **Tokens in the treasury's associated account** for that mint.
4. **SOL in the treasury.** Not just for fees: the first time any given winner is paid, a
   token account is created for them at about **0.002 SOL of rent**. Run out of SOL and
   payouts fail while the token balance still looks healthy.
5. **A real RPC endpoint.** The public mainnet RPC is rate-limited hard.

`node tools/treasury.mjs check` verifies all of it against the live chain and reports how many
rounds the current balances fund.

### pump.fun tokens are Token-2022

Tokens launched on pump.fun are **not** classic SPL — they are Token-2022 mints carrying
`MetadataPointer` and `TokenMetadata` extensions. The token program is read off the mint
account rather than assumed, and each extension is judged on whether it changes what the
winner receives:

- **refused** — `NonTransferable`, a set `TransferHook`, or accounts that default to frozen.
  A transfer either could not be built correctly or could never arrive.
- **disclosed** — `TransferFeeConfig`. The prize arrives smaller, so `check` and `pay` show
  what actually lands rather than what was promised.
- **warned** — `PermanentDelegate`, `PausableConfig`, `MintCloseAuthority`. Harmless to the
  transfer, worth knowing you are paying in.

Run `inspect` on the mint before wiring it up; it answers payable or not in one line.

### Two things to know before funding a treasury

1. **Times are self-reported.** The browser that played the game tells the server what it
   scored. `server/leaderboard.mjs` rejects the physically impossible (per-mode floors) and
   rate-limits submissions, but a determined player can still post a fabricated time.
   Verifying properly would mean running the game itself on the server. The approval queue is
   what makes this survivable with real funds — **read every prize before you approve it**,
   and keep `MAX_PRIZE` set to something you could stand to lose.
2. **A winner with no wallet cannot be paid.** Those prizes are recorded as `unclaimed`
   rather than sitting in a queue pretending a transfer is coming.

## Deploying

The desktop, the games, the pump.fun browser and chat need no database. The **prize side**
does, and that is the only part that constrains where this can run.

`PRIZES_ENABLED` decides which of those two applications you are deploying. Unless it is
exactly `"true"`, the server opens no database, records no score or wallet, answers
`/api/leaderboard` and `/api/payouts` with `{ "enabled": false }`, and the browser hides the
board. That is the mode the live site runs in until the token exists.

### One process, one box

`bun run build && bun run start` serves the page, the proxy and the socket from one port.
Point `DATABASE_URL` at any Postgres and the prize side works; leave the lobby unconfigured
and it stays in memory, which is correct when there is only one of you.

### Vercel

`vercel deploy --prod` and nothing else. `vercel.json` sends `/api/*` and `/ws` to
`api/index.mjs`, which hands Vercel the same `node:http` server with the WebSocket already
attached; the built site is served from the CDN. Vercel Functions have supported WebSockets
since Fluid Compute, so chat works — this is tested, not assumed.

Serverless means *several* servers, and three things in here assumed there was only one:

| | on one process | on many |
|---|---|---|
| scores, prizes | a SQLite file | Postgres — `DATABASE_URL` |
| chat roster and history | a Map and an array | Redis — `KV_REST_API_URL` + `KV_REST_API_TOKEN` |
| new pump.fun mints | a socket held open | the browser's own poll |

The first two are seams, and each falls back to the single-process behaviour when its
environment variable is absent — so the same build runs both ways and a missing variable
degrades rather than crashes.

**The lobby polls rather than subscribes.** A Redis `SUBSCRIBE` is a connection held open, and
a function frozen between requests cannot hold one; reading a short sorted set once a second
is what survives being frozen. An instance with nobody connected polls nothing. The cost is
that a message reaches the sender's own instance at once and everyone else within a second.

**The live mint feed is off on Vercel by default.** Holding a socket to pumpportal needs a
process that stays awake; every cold start would open another one, and only the instance
holding it could push anything anyway. The board still fills and stays current through the
REST proxy — what is lost is the green `NEW` outline on a coin that landed seconds ago, and
the lamp beside the wordmark says which of the two you are getting.

Set `PUMP_LIVE=true` to hold the socket anyway. While a browser is connected the instance is
alive and it does work; you are trading a connection per cold start for the `NEW` cards.
`PUMP_LIVE=false` turns it off on a long-lived host too.

Whichever you pick, `tools/` stays on your machine. The host never sees `TREASURY_SECRET_KEY`.

## Why there is a server

Two things the browser cannot do alone, so `server/index.mjs` does them:

1. **pump.fun.** The site sets `frame-ancestors 'self'`, so it cannot be iframed, and its
   API returns **403 to any request carrying a browser `Origin`**. Live data needs a
   server-side hop. The proxy also pages the feed and filters it, because the upstream
   ignores its own `searchTerm` parameter.

   Coin art comes from whatever host the creator used and is routinely multi-megabyte
   artwork for a 74px box, so `/api/pump/img` caches and shrinks it to a 168px WebP. That
   endpoint only serves URLs that have actually appeared in a feed response, so it cannot be
   driven as an open proxy.

2. **Chat, the leaderboard and the live coin feed.** A single WebSocket at `/ws` carries all
   three: nickname collision handling, presence, chat history, score submission, wallet
   lock-in, live standings, and new pump.fun mints. One socket per page, shared by every app —
   two would make each visitor appear twice in the roster.

### The live pump.fun feed

`server/pumplive.mjs` holds a socket open to `wss://pumpportal.fun/api/data` and forwards new
mints to every open browser as they land, so "Newly created" fills in real time instead of
waiting for the 30-second poll. Cards that arrived over the socket are outlined in green and
tagged `NEW`; the lamp beside the pump.fun wordmark shows whether the socket is up.

Three things that needed handling:

- **The relay repeats itself** — the same mint arrives several times. Everything is keyed by
  mint, server-side and client-side.
- **Market caps come in SOL, not USD.** Rather than take on a price feed, the rate is derived
  from the REST payload, which carries both numbers for the same coin.
- **Artwork lives behind the token's metadata URI.** That is fetched lazily with a concurrency
  cap and cached, never on the hot path of a socket message; the coin is pushed a second time
  once its image resolves.

Set `PUMP_WS_URL` to point at a different relay. If the socket is down the board silently
falls back to polling.

In production the same process also serves `dist/`, so page, proxy and socket share one
origin. If you deploy, the host must support WebSockets — a purely static host will give you
the desktop with a permanently "Disconnected" ICQ and an IE that cannot reach pump.fun.

## Structure

```
server/
├── index.mjs      HTTP + WebSocket: routing, chat relay, static serving
├── images.mjs     coin thumbnail proxy — allow-list, resize, cache
├── pumplive.mjs   live mint feed over a socket to pumpportal
├── db.mjs         the queries — players, rounds, scores, prizes
├── schema.mjs     tables and migrations, one statement each
├── sql.mjs        the driver seam: Neon over HTTP, PGlite everywhere else
├── lobby.mjs      the lobby seam: in memory alone, Redis when shared
├── leaderboard.mjs  rounds, score validation, settlement (records, never pays)
└── payouts.mjs    prize config and wallet validation — holds no key, cannot sign
tools/
├── treasury.mjs   the operator's console: queue, approve, pay
├── chain.mjs      the only module that can sign — deliberately outside server/
├── queue.mjs      when a prize may be sent, and when it must not be
└── make-music.mjs the chiptune renderer
test/
├── treasury.test.mjs  amounts, the prize state machine, the double-pay guard
└── lobby.test.mjs     two instances over a fake Redis, relaying to each other
src/
├── os/            store.ts (zustand window manager), net.ts (shared socket),
│                  Window, Desktop, Taskbar, StartMenu, Menu, Dialog,
│                  ContextMenu, Leaderboard, Ticker
├── apps/
│   ├── minesweeper/  engine.ts (pure rules) · sprites.ts (pixel art)
│   ├── pinball/      table.ts (geometry) · engine.ts (physics) · render.ts · audio.ts
│   ├── manifest.ts   app metadata: default geometry, resizability
│   ├── filesystem.ts the folder tree, documents and pictures
│   └── Paint · Winamp · Browser · Icq · Explorer · Notepad · Viewer
├── art/icons.tsx  the Luna icon set, as SVG
└── styles/        theme (tokens + bevels), window, desktop, shutdown
```

`src/apps/minesweeper/engine.ts` has no imports and no DOM access — the rules are a pure
function of board state, which is what makes them testable and keeps the React layer thin.

## On the artwork and the audio

Nothing here is copied from Windows.

- **Icons** are hand-authored SVG on a 32px grid, drawn to Luna's conventions.
- **Game sprites** — mine, flag, question mark, the four smileys, the seven-segment counter
  digits — are painted pixel by pixel onto a canvas at native size and handed to CSS as data
  URLs. Scaling is integer-only with `image-rendering: pixelated`.
- **The wallpaper and the memes in My Pictures** are generated, not the originals.
- **The leaderboard typeface** is Press Start 2P, self-hosted at `public/fonts/` under the SIL
  Open Font License 1.1 (licence bundled beside it). It is the one asset here not authored in
  this repo.
- **The music** is synthesised from scratch by `tools/make-music.mjs`: two pulse channels, a
  triangle bass and a noise channel — the voice layout of a 4-channel tracker. Original and
  unencumbered. Edit the note patterns and run `bun run music` to re-render.

## Scale

The shell is drawn about a third larger than real XP — `--fs-ui` is 14px rather than the
native 8pt — because the original is unreadable on a modern display. Every metric derives
from the tokens at the top of `src/styles/theme.css`; change those and the whole desktop
follows. The Minesweeper board renders at exactly 2× when it fits, 1× when it doesn't, so it
is always an integer multiple of the original bitmap.

## Accessibility

Authenticity stops where it would lock people out. The minefield is a focusable grid: arrow
keys move, Enter opens (chording when the number is satisfied), `F` flags, `F2` restarts.
Windows, menus and dialogs are keyboard reachable, dialogs trap Escape and Enter, and
`prefers-reduced-motion` disables the animations. On touch devices a single tap opens icons,
holding a square flags it, and the board doubles in size.

Not affiliated with Microsoft, AOL, Nullsoft or pump.fun.
