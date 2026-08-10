# Turning the prizes on

The desktop is live at **https://nostalgicxp.xyz** with the prize side switched off. This is
how you switch it on, in order. Nothing here is reversible-by-accident: the switch is one
environment variable, and until you set it no score, wallet or prize is recorded at all.

Read step 0 before doing anything else.

---

## 0. What you are agreeing to

Two facts that decide how much money you should put behind this.

**Times are self-reported.** The browser that played the game tells the server what it scored.
The server rejects the physically impossible and rate-limits submissions, but somebody
determined can still post a time they did not earn. Verifying properly would mean running
Minesweeper on the server.

**That is survivable because nothing pays itself.** A won round writes a *prize row*. It sits
there until you personally approve it and run a payment. A faked win costs you nothing unless
you approve it.

So: **read every prize before you approve it**, and set `MAX_PRIZE` to a number you could
stand to lose to a cheater. That variable is a backstop against a typo and a fraud, not a
policy.

---

## 1. Launch the token

On pump.fun. The mint address only exists once the token is live — you cannot configure any of
this in advance.

Copy the mint address. It looks like `7GCih...pump`.

---

## 2. Check the token can actually be paid

```bash
bun run treasury inspect <mint>
```

Answers payable-or-not in one line. Do this **before** you fund anything.

pump.fun tokens are Token-2022, not classic SPL, and carry extensions. The reader judges each
one on whether it changes what the winner receives:

- **refused** — non-transferable, a transfer hook, or accounts frozen by default. A prize
  could never arrive. Do not proceed.
- **disclosed** — a transfer fee. The prize arrives smaller than promised, and every later
  command shows you what actually lands.
- **warned** — permanent delegate, pausable, mint close authority. Harmless to the transfer,
  worth knowing you are paying in it.

---

## 3. Make a treasury wallet

```bash
bun run treasury new
```

This prints a public address and a secret key **once** and writes nothing to disk. If you lose
the secret, the money in that wallet is gone — there is no recovery.

Create a file called `.env` in the project root:

```
TREASURY_SECRET_KEY=<the secret it printed>
```

`.env` is git-ignored. It never leaves your laptop, and it never goes into Vercel. That split
is the entire security design of this thing: compromising the website gets an attacker the
leaderboard, not the treasury.

---

## 4. Put money in it

Send to the treasury's **public** address:

- **The tokens** you intend to pay out.
- **SOL.** Not just for fees. The first time any given winner is paid, a token account has to
  be created for them at about **0.002 SOL of rent**. Run out of SOL and payouts start failing
  while your token balance still looks perfectly healthy. Budget for every winner being new.

You also need a **real RPC endpoint** — Helius, QuickNode, Alchemy. The public mainnet RPC is
rate-limited hard and will fail you at the worst moment.

---

## 5. Fill in the rest of `.env`

```
# The secret — this file only, never Vercel
TREASURY_SECRET_KEY=<from step 3>

# Public configuration
SOLANA_RPC_URL=<your Helius/QuickNode/... url>
WINDOWS_TOKEN_MINT=<the mint from step 1>
TREASURY_ADDRESS=<the public address from step 3>

# Tokens paid to each round's winner
PRIZE_BEGINNER=0
PRIZE_INTERMEDIATE=0
PRIZE_EXPERT=0

# Refuses any single prize larger than this
MAX_PRIZE=1000000
```

`.env.example` has the same list with longer notes.

---

## 6. Verify it against the real chain

```bash
bun run treasury check
```

This is the step that catches mistakes before they cost anything. It confirms the mint, the
treasury, the balances, and tells you **how many rounds your current balances actually fund** —
in tokens and, separately, in SOL. Those two numbers are usually different, and the smaller one
is your real answer.

Do not continue until this is clean.

---

## 7. Tell Vercel the public half

The website needs the same configuration, minus the secret. Set these in the Vercel dashboard
(**vercel.com → xp-desktop → Settings → Environment Variables**, tick **Production**), or from
the terminal, which prompts for each value:

```bash
vercel env add WINDOWS_TOKEN_MINT production
vercel env add TREASURY_ADDRESS production
vercel env add SOLANA_RPC_URL production
vercel env add PRIZE_BEGINNER production
vercel env add PRIZE_INTERMEDIATE production
vercel env add PRIZE_EXPERT production
vercel env add MAX_PRIZE production
```

**`TREASURY_SECRET_KEY` is not on that list and must never be.** The server has no code that
could use it, and a test fails the build if that ever changes — but a key that is not on the
host cannot leak from the host.

Leave `PRIZES_ENABLED` alone for now.

---

## 8. Flip the switch

```bash
vercel env add PRIZES_ENABLED production      # value: true
vercel deploy --prod
```

**The deploy is required.** Vercel bakes environment variables in at build time, so adding a
variable does nothing to the live site until something rebuilds it.

Then check it took:

```bash
curl -s https://nostalgicxp.xyz/api/leaderboard
```

Before: `{"enabled":false}`. After: a round id, three boards and your prize amounts. Open the
site and the leaderboard should be pinned to the right of the desktop with a ten-minute
countdown running.

---

## 9. Running it, from here on

Rounds settle themselves every ten minutes and write prize rows. Money only ever moves when you
run these:

```bash
bun run treasury prizes            # the queue — who is owed what
bun run treasury approve 7 8       # release specific ones, or --all
bun run treasury reject 9 "faked"  # decline one, with a reason
bun run treasury pay               # send everything approved
```

`pay` prints the whole batch, the treasury balance and the SOL on hand, then makes you type
`yes`. It refuses outright if the total exceeds the balance, if any single prize is above
`MAX_PRIZE`, or if there is not enough SOL to open accounts for the winners.

A winner who never entered a wallet is recorded `unclaimed` — there is nobody to pay, and it
does not sit in the queue pretending a transfer is coming.

### If a payment is interrupted

Nothing bad happens, and you do not need to work out what landed. The signature is written to
the database *before* the transaction is confirmed, so the next `pay` finds it and asks the
chain what became of it instead of sending a second time. Just run `pay` again.

---

## Turning it back off

```bash
vercel env rm PRIZES_ENABLED production
vercel deploy --prod
```

The board disappears, no scores or wallets are recorded, and the database is left exactly as it
was. Prizes already in the queue are still there when you turn it back on.
