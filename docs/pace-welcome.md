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
  `connor@realquickfunds.com`. Otherwise it logs `welcome: wrong-mailbox` and sends nothing.

## Sheet columns and cells

| Cell | Use |
|---|---|
| Q `welcome_sent_at` | MT send time `YYYY-MM-DD HH:MM:SS`; `claim:<instance>:<ms>` while sending; `failed:<status>` after 3 Gmail errors |
| R `welcome_message_id` | Gmail message id |
| Q1, R1 | Header names, written once if both are blank. If they hold anything else the poller stops (`header-mismatch`). |
| S1 | Cycle lock: `claim:<instance>:<ms>` while one process runs a send cycle, blank otherwise. Do not type in it. |
| T1 | `PAUSE` (any case) stops all sends within 30 s |

## Who gets an email

In order: not paused; row `timestamp_mt` (America/Denver, DST aware) at or after
`PACE_WELCOME_FROM_MT`; row at least 130 s old and at most 24 h old; Q empty; valid email; track
`borrower` or `funder`; no other row with the same email (any case) already sent or claimed.
Deal P.S. only when `deal_call_requested` is `yes`. Caps: 10 sends per cycle, 300 per rolling 24 h.
With a 30 s poll, emails go out about 2:10 to 2:40 after submit.

**Cutover.** Rows before `PACE_WELCOME_FROM_MT` are never written and never emailed. That is how
existing signups are protected. Missing or unparsable value: nothing is sent
(`welcome: off reason=no-cutover`).

## At most once

**Run the web service as a single Render instance.** The S1 cycle lock is the safety net if two
processes overlap (for example during a deploy). A cycle that has rows to send first checks S1:
empty (or our own claim) is free; a foreign `claim:` newer than 3 min means skip the cycle
(`cycle-lock-held`); a `claim:` older than 3 min is treated as free (`stale-cycle-lock`, that
process is assumed dead); anything else is never overwritten and the cycle is skipped
(`cycle-lock-mismatch`). Then write our claim to S1, wait 1.5 s, re-read the Sheet; only if S1
is exactly our claim does the cycle go on (else `cycle-lock-lost`). S1 is re-checked before each
row, no new row starts after 90 s, and S1 is cleared at the end (also after PAUSE or a cap stop)
only if it still holds our claim. Idle cycles never write S1.

Per row: re-read Q right before claiming; if it is not empty (another claim or a sent mark), skip
(`claim-lost`) without writing. Then claim Q, wait 1.5 s, re-read Q (and T1). Only if the claim is still ours, send. On success write Q
and R (5 tries with backoff; if all fail, log `sent-but-unmarked` and never resend in this process;
the claim stays in Q so no other process sends either). Gmail non-2xx: clear Q and retry on later
cycles, 3 attempts total, then `failed:<status>`. Timeout or network error: leave the claim, log
`uncertain`, never resend. Claims older than 15 min are logged `stale-claim` and left for a human.
To resend a row by hand, clear its Q cell (only after checking connor@'s Sent folder).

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

`PACE_EMAIL_ENABLED` and `GMAIL_*` no longer do anything.

## Activation checklist (Paul's side)

1. Connor (or Paul signed in as connor@realquickfunds.com) completes a one-time Google OAuth
   consent with the `gmail.send` scope for an OAuth client in the RQF Google project. The refresh
   token goes ONLY into Render env as `PACE_WELCOME_GMAIL_REFRESH_TOKEN`, with the client id and
   secret in the two companion vars. Nobody pastes it in chat or git.
   Scope note: the mailbox check calls `users/me/profile`, which Google does not allow with
   `gmail.send` alone (it needs `gmail.metadata`, `gmail.readonly`, `gmail.compose` or
   `gmail.modify`). Grant `gmail.send` plus `gmail.metadata` (read-only headers, no bodies).
   With `gmail.send` only, the check fails closed: nothing is sent and the log shows
   `welcome: gmail-unavailable reason=gmail profile status 403`.
2. Render env: set `PACE_WELCOME_FROM_MT` to the activation moment in Mountain Time, then
   `PACE_WELCOME_ENABLED=true`. Confirm `PACE_EMAIL_ENABLED` is not `true` (retired path).
3. Make sure the Sheet service account has edit access (it already writes rows).

Startup log: `welcome: on instance=<id> poll=30s` or `welcome: off reason=disabled`.

## Off switch and rollback

- Instant: type `PAUSE` in Sheet cell T1 (within 30 s), or set `PACE_WELCOME_ENABLED` to anything but `true`.
- Rollback: revert the merge commit. Rows already marked stay marked.

## Dry run

    node scripts/pace-welcome-dry-run.mjs test/fixtures/pace-welcome-leads.csv --from "2026-12-01 13:00:00" --now 2026-12-01T21:10:00Z --out /tmp/samples

No network. Prints `row N, would send track/deal/age` or the skip reason, and writes the 8
variants (track x P.S. x call block) as .txt and .html. Fake data only.
