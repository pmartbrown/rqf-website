# /pace delayed welcome emails

Plain code, no AI per send. Off unless `PACE_WELCOME_ENABLED` is exactly `true`.

## Mechanism

- `/api/pace` appends the lead to the Sheet (A:P, 16 cells) and sends no email. The old instant
  paul@ email (`PACE_EMAIL_ENABLED`, `lib/pace-email.mjs`) is retired and deleted.
- `server.mjs` starts a poller (`lib/pace-welcome.mjs`) that wakes every 30 s, reads the first
  visible tab (or the tab named in `PACE_SHEET_RANGE`) with the existing service account, and
  sends the welcome from `"Connor, Real Quick Funds" <connor@realquickfunds.com>` via the Gmail
  API. One recipient per email (the row's address), no Cc or Bcc.
- Copy: `lib/pace-welcome-email.mjs` (Paul's emails-v2, sections A, B, C). Call block switches by
  send time at `PACE_WELCOME_CALL_SWITCH` = 2026-12-02T02:00:00Z (7:00 PM MT Dec 1, 2026): tonight
  block before, evergreen block (Funding Hub calendar, no Meet link, no dates) at and after.
- Before the first send of each process it calls Gmail `users/me/profile` and requires
  `connor@realquickfunds.com`. Otherwise it logs `welcome: wrong-mailbox` (plus an ALERT) and sends
  nothing.
- Every email carries `X-RQF-Welcome-Key`, and connor@'s Sent folder is checked for that key before
  every send, so a row is never emailed twice (see "Exactly once").

## Sheet columns and cells

| Cell | Use |
|---|---|
| Q `welcome_sent_at` | MT send time `YYYY-MM-DD HH:MM:SS`; `claim:<instance>:<claimMs>:<expiresMs>` while a process works on the row; `failed:<status>` after a hard Gmail failure; `failed:too-old` for a claimed row that reached 24 h unsent. The old `claim:<instance>:<ms>` form is still read (expires 15 min after `<ms>`). |
| R `welcome_message_id` | Gmail message id |
| Q1, R1 | Header names, written once if both are blank. If they hold anything else the poller stops (`header-mismatch`). |
| S1 | Cycle lock: `claim:<instance>:<lockMs>:<expiresMs>` while one process runs a send cycle, blank otherwise. Old `claim:<instance>:<ms>` expires 3 min after `<ms>`. Do not type in it; anything that is not a claim blocks all sends (`ALERT cycle-lock-mismatch`). |
| T1 | `PAUSE` (any case) stops all sends within 30 s. Paused cycles write nothing. |
| U1 | Status, no PII: `ok <MT time>` after a clean cycle that sent or checked rows (and as an idle heartbeat at most once every 10 min), or `ALERT <MT time> <reason> row=<n>` (`row=-` when not about one row) after any failure. |

## Who gets an email

In order: not paused; row `timestamp_mt` (America/Denver, DST aware) at or after
`PACE_WELCOME_FROM_MT`; not a test row (below); row at least 130 s old and at most 24 h old; Q empty
(or a claim that may be recovered, below); valid email; track `borrower` or `funder`; no other row
with the same email (any case) already sent or claimed, and no welcome to that address in connor@'s
Sent folder in the last 48 h. Deal P.S. only when `deal_call_requested` is `yes`. Caps: 10 rows per
cycle, 300 sends per rolling 24 h. Emails go out about 2:30 to 3:30 after submit (130 s minimum
age, 30 s poll, then the 17 s lock wait and 17 s claim wait).

**Test rows are never emailed** (log `welcome: skip reason=test-row row=<n>`): first or last name
starting with `test` (any case, so "Tester" too), or email `paul@realquickfunds.com`, any
`paul+<anything>@realquickfunds.com`, `pmartbrown@gmail.com`, `paul47ut@gmail.com`, or any
`@example.com` address. The one exception is `PACE_WELCOME_LIVE_TEST_EMAIL`: when set, a row whose
email equals it exactly (case-insensitive) is treated as a real lead. Default unset. Set it only
for the one explicit live test, then remove it.

**Cutover.** Rows before `PACE_WELCOME_FROM_MT` are never written and never emailed. That is how
existing signups are protected. Missing or unparsable value: nothing is sent
(`welcome: off reason=no-cutover` plus `welcome: ALERT no-cutover row=-`).

## Exactly once

Goal: one welcome per eligible lead. Never two; never zero without an ALERT.

**Run the web service as a single Render instance.** Everything below is the safety net for when two
processes overlap anyway (a deploy, a restart, a stuck old process).

**No compare-and-set, so a timed mutex.** The Sheets API has no conditional write. Both the S1 lock
and each row's Q claim use Fischer's timed mutual exclusion: read the cell; if free, write our
claim; if the time from starting that read to the write's acknowledgement was over **16 s**
(`WELCOME_CLAIM_WRITE_MAX_MS`, two 8 s Sheet timeouts), give up and clear our claim; otherwise wait
**17 s** (`WELCOME_CLAIM_WAIT_MS`) and re-read. Any rival that saw the cell free has had its write
land by then, so only the last writer sees its own claim. Nothing else happens between the read and
the write (the Gmail token and mailbox check run before the lock read; that gap was the audit's
remaining race). A claim write that times out is never retried (it may still land); we stop and
clear it if it is ours.

**Claims and the lock expire.** Q claim TTL **5 min**, S1 lock TTL **8 min**. Worst case for one row
from the claim write to the end of the send: claim write 16 s + wait 17 s + Sent check 38 s (30 s
budget + one 8 s call) + final re-read 25 s (Sheet retry budget) + send 15 s = 111 s, plus a 60 s
margin for a timed-out send to land in Sent and 30 s clock skew = 201 s, under 300 s. A row only
starts while the lock has at least one claim TTL left, so a claim never outlives the lock. A
foreign claim or lock counts as expired only after `expiresMs` + 30 s (`WELCOME_CLOCK_SKEW_MS`).

**Per cycle:** read the Sheet (A1:R, T1, S1); plan; if S1 holds a live foreign lock, skip
(`cycle-lock-held`); get the Gmail token and check the mailbox; bring the Sent index up to date; then
take the S1 lock (timed mutex above) and re-read. S1 is cleared at the end only if it still holds
our lock. Idle cycles never touch S1.

**Per row:**
1. Fresh read of Q, S1, T1. S1 must be our lock, T1 not PAUSE, Q unchanged since planning.
2. Write `claim:<instance>:<claimMs>:<expiresMs>` (16 s bound), wait 17 s, re-read Q, S1, T1.
3. Sent check (below). Key found: write the sent mark and message id, log `welcome: recovered`, no
   send. Another row's welcome to the same address found: clear our claim, skip as dup.
4. Final re-read of Q, S1 and T1 in one read, immediately before the send. Send only if Q is exactly
   our claim, S1 is exactly our lock, T1 is not PAUSE, and our claim and lock still have send
   timeout + margin (75 s) left by our clock (`presend-check-failed reason=...` otherwise).
5. Send with header `X-RQF-Welcome-Key: <key>`, then write Q = send time, R = message id (5 tries
   with backoff).

Whenever a row backs out after writing a claim (lost lock, PAUSE, slow write, stop, Sent check
failure, Sheet error), it clears Q **only if Q still holds our claim**, and logs why
(`claim-cleared row=<n> reason=...`). A claim we did not write is never cleared.

**Idempotency key and Sent check.** Key = first 24 hex chars of SHA-256 of
`<sheet id>|<row timestamp_mt>|<lowercased email>`. With only `gmail.send` + `gmail.metadata`,
Gmail `messages.list` does not accept `q=` (Google's API discovery document, revision 20261116:
"Parameter cannot be used when accessing the api using the gmail.metadata scope"), so there is no
search. Instead: `messages.list?labelIds=SENT&maxResults=100` (newest first), then
`messages.get?format=metadata&metadataHeaders=X-RQF-Welcome-Key&metadataHeaders=To` for each id not
seen before. Ids already inspected are cached in memory for 48 h; paging stops at the first known id
or at a message older than 48 h (max 20 pages). The first scan of a process runs at the start of a
cycle, before any lock or claim (120 s budget); later checks are incremental (30 s budget per row).
If the Sent check fails or times out, that row is not sent this cycle (`ALERT sent-check-failed`) and
is retried later with backoff. No new OAuth scope.

**Recovery (nothing stays stuck silently):**
- A claim (anyone's) past its expiry is taken over by the lock holder: `ALERT stale-claim`, then the
  normal path, whose Sent check marks it if it already went out or sends it once if not.
- A dead lock in S1 is taken over after its expiry (`ALERT stale-cycle-lock`).
- Send timeout or network error (`ALERT send-uncertain`): the claim stays; after 90 s
  (`WELCOME_UNCERTAIN_SETTLE_MS`) the same process re-claims, checks Sent, and marks or sends. If
  that process died, the claim expires and another process does the same.
- Sent but the Q/R write failed (`ALERT mark-failed`): the next check finds the key in Sent and marks
  it, even if Q was cleared by hand or the process restarted.
- A claimed row that reaches 24 h unsent: Sent check, then the sent mark or `failed:too-old` with
  `ALERT too-old-unsent`. Rows older than 24 h are never sent.

**Retries.**
- Sheet reads and writes: retried on 429, 5xx, timeouts and network errors with exponential backoff
  (0.5 s, 1 s, 2 s, +-50% jitter), honoring `Retry-After`, 4 attempts within a 25 s budget so a row
  still fits inside its claim. Claim and lock writes are not retried after a timeout.
- Gmail send 429, 5xx, timeout or network error: never retried directly. The claim stays, the row
  backs off (30 s, 60 s, 2 min, ... up to 10 min; at least `Retry-After`, at least 90 s after a
  timeout) and the Sent check runs before any retry. These retries continue until the row is 24 h
  old.
- Gmail hard failures (other 4xx): Q cleared, retried on later cycles, `failed:<status>` after 3
  attempts. `400` (invalid address) fails at once.
- Gmail token refresh, mailbox check, Sheet read or cycle-level Sent check failure: ALERT, no send,
  and the whole poller backs off (30 s, 60 s, ... up to 10 min).

**Alerting.** Every failure path logs one line `welcome: ALERT <reason> row=<n|-> ...` (masked email
only) and sets U1. Reason codes: `no-cutover`, `no-gmail-config`, `header-mismatch`,
`sheet-read-failed`, `token-refresh`, `mailbox-check`, `wrong-mailbox`, `sent-check-failed`,
`cycle-lock-mismatch`, `stale-cycle-lock`, `lock-write-failed`, `stale-claim`, `bad-claim`,
`claim-write-failed`, `claim-clear-failed`, `row-error`, `send-uncertain`, `gmail-transient`,
`gmail-rejected`, `gmail-failed`, `mark-failed`, `claim-reset-failed`, `too-old-unsent`,
`daily-cap`, `cycle-error`, `status-write-failed`. Config problems (`no-cutover`,
`no-gmail-config`, `header-mismatch`) are logged once and do not write to the Sheet.

**Startup grace and shutdown.** A new process does no send cycle (not even a Sheet read) until it has
been up 3 minutes (`welcome: startup-grace wait=180s`), which covers a Render zero-downtime deploy
overlap. On SIGTERM or SIGINT, `server.mjs` stops the poller timer, no new row starts, a row that has
not sent yet backs out and clears its claim, a send in flight finishes and is marked, and the process
exits (hard exit after 25 s; anything cut off is recovered by the Sent check).

**Atomic compare-and-set?** None is available with the existing service account and no new infra:
the account only has the `spreadsheets` scope, and the Sheets API has no conditional write. A true
CAS would need new infra (for example a Cloud Storage object written with `ifGenerationMatch`, or
Firestore transactions). Not added in this job.

To resend a row by hand: check connor@'s Sent folder first, then clear its Q cell. If the welcome is
in Sent (with its key header), the poller marks the row instead of resending. Do not delete welcome
emails from connor@'s Sent folder in the first 48 h: the Sent check relies on them.

Logs never hold names, phones or full emails (`j***@example.com`).

## Env

| Name | Value |
|---|---|
| `PACE_WELCOME_ENABLED` | `true` to run; anything else = off |
| `PACE_WELCOME_FROM_MT` | Cutover, MT `YYYY-MM-DD HH:MM:SS` |
| `PACE_WELCOME_GMAIL_CLIENT_ID` | OAuth client id (RQF Google project) |
| `PACE_WELCOME_GMAIL_CLIENT_SECRET` | OAuth client secret |
| `PACE_WELCOME_GMAIL_REFRESH_TOKEN` | connor@ refresh token, `gmail.send` and `gmail.metadata` scopes |
| `PACE_SHEET_ID`, `GOOGLE_SA_JSON`, `PACE_SHEET_RANGE` | Existing Sheet settings, reused |
| `PACE_WELCOME_LIVE_TEST_EMAIL` | Optional, default unset. The one address allowed through the test-row rule, for the explicit live test only. |

`PACE_EMAIL_ENABLED` and `GMAIL_*` no longer do anything.

## Go-live checklist (Paul's side)

1. **OAuth client.** An OAuth client (type Web or Desktop) in the RQF Google project. Its client id
   and secret go only into Render env (`PACE_WELCOME_GMAIL_CLIENT_ID`,
   `PACE_WELCOME_GMAIL_CLIENT_SECRET`).
2. **Consent as connor@.** Connor (or Paul signed in as connor@realquickfunds.com) completes a
   one-time consent granting exactly `https://www.googleapis.com/auth/gmail.send` and
   `https://www.googleapis.com/auth/gmail.metadata` (read-only headers and labels, no bodies). The
   refresh token goes ONLY into Render env as `PACE_WELCOME_GMAIL_REFRESH_TOKEN`. Nobody pastes it
   in chat or git. `gmail.metadata` is required twice over: the mailbox check (`users/me/profile`)
   and the Sent-key check (`messages.list` / `messages.get` metadata). With `gmail.send` only, the
   poller fails closed: no send, `ALERT mailbox-check` and
   `welcome: gmail-unavailable reason=gmail profile status 403`.
3. **Single instance.** The Render web service runs one instance (no autoscaling above 1).
4. **Retired path off.** Confirm `PACE_EMAIL_ENABLED` is not `true` (it does nothing now anyway) and
   that `PACE_WELCOME_LIVE_TEST_EMAIL` is unset unless you are doing the one live test.
5. **Sheet.** The service account already has edit access. Leave S1, T1 and U1 empty (or T1 =
   `PAUSE` if you want to start paused).
6. **Cutover, then enable.** Set `PACE_WELCOME_FROM_MT` to the activation moment in Mountain Time
   (`YYYY-MM-DD HH:MM:SS`), then `PACE_WELCOME_ENABLED=true`. Render env names, all that is needed:
   `PACE_WELCOME_ENABLED`, `PACE_WELCOME_FROM_MT`, `PACE_WELCOME_GMAIL_CLIENT_ID`,
   `PACE_WELCOME_GMAIL_CLIENT_SECRET`, `PACE_WELCOME_GMAIL_REFRESH_TOKEN` (plus the existing
   `PACE_SHEET_ID`, `GOOGLE_SA_JSON`, optional `PACE_SHEET_RANGE`).
7. **Watch.** Startup log `welcome: on instance=<id> poll=30s grace=180s`; nothing is sent in the
   first 3 minutes. Then U1 should read `ok <time>`. Search the logs for `welcome: ALERT`.

Startup log when off: `welcome: off reason=disabled`.

## Off switch and rollback

- Instant: type `PAUSE` in Sheet cell T1 (within 30 s), or set `PACE_WELCOME_ENABLED` to anything but `true`.
- Rollback: revert the merge commit. Rows already marked stay marked.

## Dry run

    node scripts/pace-welcome-dry-run.mjs test/fixtures/pace-welcome-leads.csv --from "2026-12-01 13:00:00" --now 2026-12-01T21:10:00Z --out /tmp/samples

No network. Prints `row N, would send track/deal/age` or the skip reason, and writes the 8
variants (track x P.S. x call block) as .txt and .html. Fake data only.

## Race tests

`node --test` runs the unit tests plus a seeded virtual-time race batch (`test/pace-welcome-sim.mjs`:
60 chaos runs and 108 runs of the audit's race4 case). The heavy run:

    node scripts/pace-welcome-race.mjs --seeds 1000

Two instances (a third after a simulated crash in about 30% of runs), 2 or 5 rows, a storm phase with
0 to 7.5 s Sheet and Gmail latency, Sheet 429/503, Gmail 429/503 (some 503s that did send), send
timeouts that land late, late Sheet writes, clock skew, random start gaps, then a calm phase; plus
the 864-run race4 grid. It passes only if every address is emailed exactly once and every row ends
marked. No network; fake `@example.net` data.
