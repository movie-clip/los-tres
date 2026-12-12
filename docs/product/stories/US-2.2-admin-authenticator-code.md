# S2.2 Admin signs in with an authenticator-app code

Status: **approved 2026-12-12 (D-22) and built, pending the merge.** Drafted on 2026-12-12 from the framing the owner answered the same day (run `2026-12-12-23-admin-totp`, decisions D-1 to D-25, cited below as D-n and restated in words in § Owner rulings, so this file reads without the run). The build is on branch `23-admin-authenticator-code`; the integration, design and acceptance reviews passed. A human merges. Board status follows the human's own move.
Epic: E2 Admin access (#10) · Priority: P1 · Size: L proposed (the board's size is the human's)
Issue: #23 · Tickets: T2.2.1 (#661), T2.2.2 (#662), T2.2.3 (#663), T2.2.4 (#664), T2.2.5 (#665), T2.2.6 (#666) (§ Tickets)
Depends on: S2.1 (#22, admin sign-in; built). No open dependency.
Blocks: one line of the go-live checklist (`docs/product/mvp.md` § Before going live, "Admin second factor"). It is necessary for deploying the admin area, not sufficient: feed-URL encryption (S10.3) and the rest of the checklist remain. *Note 2026-12-12: S10.3 is built; the rest of the checklist remains.*
Source: issue #23 (its text was read after the draft, by the orchestrator, and matches this story); the owner's request of the run (cited as "the request"); decisions D-1 to D-21 of the run; the delivery brief `03-product.md`, the recon `01-recon.md` and the framework recon `02-recon.md` of the run; `docs/decisions/0012-admin-authentication.md` (with 0009, 0014 and 0006); `docs/product/mvp.md` § Admin area and § Before going live; `docs/product/stories/US-2.1-admin-sign-in.md`; guardrails 3 and 5.

## Open decisions

Neither point blocked ticketing. Each carries one recommendation. OD-2 was approved on 2026-12-12 (D-22); OD-1 is still unanswered.

- **OD-1. The demo server's shared team password (D-12 is unanswered).** The owner ruled that it is left as it is and not counted as a second factor. The fact is still missing: does such a server exist, and is the admin reachable on it? This story does not depend on the answer and changes no server. Recommendation: the owner says it in one line. If the admin is reachable on such a server, that sits against the standing rule "No admin deploy before the go-live checklist is done" and is the owner's to handle outside this story.
- **OD-2. The final text of the amendment to decision 0012 and of the two `CLAUDE.md` lines (D-13 approved the direction; the wording comes with the story).** Both are written in full in the run's report `04-story.md`, § "Amendment to decision 0012, final text" and § "CLAUDE.md lines, final text". `CLAUDE.md` says a change to a Stack line is the owner's call. Recommendation: approve both with this text. If refused, only the docs ticket (T2.2.6) changes; the code tickets do not wait on it.

## Owner rulings

The owner answered "yes to all" on 2026-12-12 to the framing's Q1 to Q14 (D-1 to D-14), and did not object to the assumed list A1 to A7 (D-15 to D-21). None is reopened here. "Departs from the brief" marks a place where the run's ruling differs from the first delivery brief; the ruling wins.

| D | Ruling | Departs from the brief | ACs it moves |
|---|---|---|---|
| D-1 | The second factor is a small module of our own, not the framework's plugin; no new dependency. The password and the code are both checked before any session exists. Exactly one place may call the framework's password-only sign-in, pinned by a test (replaced by D-23, below: no place calls it) | no | 43 to 46, 65 |
| D-2 | One page with three fields (email, password, code). Every failure shows one identical message. A fixed line, shown to everyone, explains the code and the lock | no | 20 to 36 |
| D-3 | The previous, current and next 30-second code count. Each is accepted once. The last step used is stored. Two simultaneous requests cannot both pass | no | 37 to 42 |
| D-4 | An admin with no second factor cannot sign in and gets the usual refusal. No self-enrolment page | no | 33, 47 |
| D-5 | The lock: 5 wrong codes lock 15 minutes; the third lock in a row stays until a command clears it; only wrong codes sent with the right password count; a locked admin sees the usual refusal. Stated to and accepted by the owner: password guessing stays unlimited; whoever has the password can lock the admin out; a real sign-in resets the count, so up to 14 guesses fit between two real sign-ins | yes: the brief said "15 in all" | 49 to 59 |
| D-6 | A lost phone is reset by command on the server only. No recovery codes | no | 7, 9, 59 |
| D-7 | A separate enrol command (working name `enrol-admin`): takes the email, prints a 32-character key once, replaces any old key at once, ends that admin's sessions. `create-admin` still handles the password. No QR. The docs name the safe way to run it | no | 1 to 14, 77 |
| D-8 | The key is encrypted at rest under a new key setting separate from `AUTH_SECRET`, reusable by S10.3 later | no | 15 to 19 |
| D-9 | The database change that ships with this story ends every existing admin session once. Everyone signed in is signed out | yes: the brief said only the enrol command ends them | 48 |
| D-10 | The session token is not hashed in this story; only the sentence in 0012 is corrected | no | 71 |
| D-11 | The minimum password length is 12 in `create-admin` only. Old passwords keep working until replaced. This reverses the S2.1 ruling of 6 | no | 12, 13 |
| D-12 | The demo server's shared password is left as it is and is not a second factor. The fact that it exists is not answered | no | OD-1 |
| D-13 | The amendment to 0012 and two `CLAUDE.md` lines: direction approved, final wording with the story | no | 71, 72 |
| D-14 | One story, one pull request, the code first and then the lock; the owner approves this text before any build | no | all |
| D-15 | Codes are 6 digits, every 30 seconds | no | 23, 37 |
| D-16 | The browser-test count stays 76 (measured: `Total: 76 tests in 26 files`). New cases join four tests of `admin.spec.ts`: the command, the identical failure message, the origin check, the single cookie | no | § Test plan |
| D-17 | Tests that only need an admin session create one directly. Tests about sign-in use a secret invented at run time, never saved or printed | no | 66, 67 |
| D-18 | A missing encryption key shows Unavailable to everyone; a stored secret that cannot be read gives the usual failure message | no | 18, 19 |
| D-19 | Every failure does the same work, tested by counting operations, not by timing | no | 44 |
| D-20 | Starting a lock writes one log line with no email and nothing about the caller | no | 57 |
| D-21 | Running `create-admin` again also clears a lock | no | 14 |

Rulings after this table was written, all of 2026-12-12: D-22, the owner approved this text, the amendment to 0012 (its introduction also says the password minimum changes) and the two `CLAUDE.md` lines. D-23, the framework's password-only sign-in is switched off and no file calls it, which replaces "exactly one place" in D-1 and in AC 45, and the conditional update of a code also inserts the session. D-24, many simultaneous sign-ins with the right password can be told apart by careful timing; this is accepted and written in 0012 under "What stays unprotected". D-25, the fixed line keeps the sentence that each code works once (AC 26).

## Standing constraints

These bind this story and everything built from it. The first six are the request's "Fixed, not open" lines.

- No IP address, user agent or other personal data of the caller is stored or logged.
- No new cookie on any public page.
- No SMS, no email code, no third-party service.
- The failure message never says which factor was wrong.
- A code cannot be used twice.
- The secret is shown once and never appears in a log, a test output or an error.
- The admin area is not deployed by this story, and no server is changed (the request, Out of scope). Nothing here proposes accounts for visitors, passkeys, a screen to manage admins or any change to a public page.
- A new dependency needs the owner's word. The rulings need none (D-1).
- The admin has no phone layout and its look does not matter. Function and the guardrails are still checked.
- Decision 0006 holds: no retry, sleep, reload or longer timeout in any test. The browser-test ceiling is 76 and full. The check budget (90 s) is not changed, the worker count is not changed, and no test is removed.
- Another run works on the home page (#582). No public page is touched.

## Sources

Facts read from the repository and run against the installed framework (version 1.7.12) are in `01-recon.md` and `02-recon.md` of the run. What this story relies on: the framework plugin accepts one code twice, creates and deletes a session row before the code is checked, sets a cookie between password and code, and lets an admin who never enrolled in with the password alone (so it is not used, D-1); the session cookie is the token plus a signature made with `AUTH_SECRET`, so a database dump alone opens no session (D-10); the sign-in form posts and redirects with script off (checked in a browser during framing; the comment at `SignInForm.tsx:31` is true and needs no correction); feed addresses are stored in plain text today and S10.3 is deferred, so this story introduces the first encrypted column and claims nothing about feed addresses.

## Story

As one of the three team members, I sign in at the admin area with my email, my password and the six-digit code my authenticator app shows, so that someone who has stolen my password alone cannot open the admin area.

## Scope

In:

- A command that gives an admin a key for an authenticator app, prints it once, and replaces any earlier key. It works for a new admin (after `create-admin`) and for one who already has an account.
- The sign-in form gains a code field, on the same page. The code is checked with the password; every failure is one identical refusal.
- Each code is accepted once, also when two requests arrive at the same moment.
- An admin with no key cannot sign in.
- The lock after repeated wrong codes, with its hard stop, cleared only by a command.
- The key stored encrypted under its own key setting.
- Every session that exists when the change is applied ends once.
- `create-admin` refuses passwords shorter than 12 characters; older passwords keep working.
- The amendment to decision 0012 and the docs that name the verbs and the go-live checklist.

Out (later stories or not in the MVP):

- Recovery codes (D-6), a QR image (D-7), a second step on its own page (D-2), a self-enrolment page (D-4).
- Hashing the session token (D-10).
- Encrypting feed addresses (S10.3). This story only leaves the key setting ready for it. *Note 2026-12-12: S10.3 (#56) now covers this, with the same key setting (decision 0012, amendment of S10.3).*
- Passkeys, SMS, email codes, visitor accounts, a screen to manage admins, "remember this device".
- Any deployment of the admin area, any server change, and the demo server's shared password (OD-1).
- Any public page, the privacy text, or any public message key.
- A slower or throttled password step. Nothing about the caller is stored, so nothing can slow one caller.
- Raising the browser-test ceiling, changing the check budget or the worker count.

## What stays unprotected

In plain words, so the owner approves them knowingly:

- **Password guessing is not limited.** Wrong passwords are not counted, because counting them would let anyone who knows an email lock that admin out, and nothing about the caller may be stored. The only brake is the cost of one password check for the server (about 75 ms of one processor core, so about 13 tries a second per core) and the strength of the password. This is why the command now needs 12 characters. Old shorter passwords keep working until replaced.
- **A thief who has the password has a limited number of tries at the code.** A guess at the code hits about 3 times in a million (three codes are valid at once). Between two real sign-ins of the admin, an attacker fits at most 14 guesses before the third lock would stop them: about 4 in 100,000 per such round. A real sign-in resets the count, so the same round can start again. Without any lock the same guessing would succeed within a day.
- **Whoever has the password can keep the admin out on purpose.** Wrong codes sent with the right password lock the account, and after three locks in a row only a command opens it. Under any lock design that counts wrong codes, such a person can hold the admin out; the hard stop only changes who has to act.
- **The person who runs the enrol command sees the key.** The code protects against a remote thief, not against the operator. With three admins the owner trusts the operator.
- **A stolen live session is not touched.** A session lasts 8 hours, absolute (decision 0012).
- **A phone lost away from the server waits** for someone with shell access (D-6).
- **A shared team password in front of an admin on a server, if one exists, is outside this repository** and is not a second factor (D-12).
- **A wrong scan locks that admin out** until the enrol command runs again, because the key works at once and no first code confirms it (D-7).

## Acceptance criteria

Enrolment by command

1. Running the enrol command (working name `enrol-admin`) with the email of an existing admin prints one key of 32 characters, as text, once, and exits 0.
2. The key printed differs on every run.
3. The command reads the email from standard input and takes no argument; given an argument it prints a usage line, exits 2 and changes nothing.
4. For an email that has no account the command exits 2, prints a refusal that names the rule and not the value, and creates nothing.
5. The command's output holds no email, no password and no link, on success and on failure.
6. When the command fails after a key was made, its output and its error hold no key and no code.
7. Running the command ends every open session of that admin and of no other admin.
8. The key works as soon as the command ends: an admin signs in with a code from it without any first code to confirm it.
9. Running the command again for the same email makes codes from the earlier key refused from then on.
10. For a new admin, running `create-admin` and then the enrol command, then signing in with email, password and a code, reaches the admin shell.
11. For an admin who already has an account, running the enrol command alone leaves the password as it was, and that admin then signs in with the same password and a code.
12. `create-admin` refuses a password of fewer than 12 characters, with a refusal that names the rule and not the value, and creates or changes nothing.
13. `create-admin` accepts a password of exactly 12 characters, and an account made before this story with a shorter password still signs in with a right code until its password is replaced.
14. Running `create-admin` again for an existing email clears that admin's lock and its count of wrong codes (the password replacement and the ending of sessions are as in S2.1).

The key, stored

15. The key is stored encrypted: reading the stored second-factor data of an enrolled admin shows no value that contains the key as text.
16. The key is encrypted under its own key setting, a different value from `AUTH_SECRET`, generated by `npm run env:init`, listed in `.env.example` and named in the docs.
17. Nothing in the application shows the key again after the command printed it: no page, action, command or log returns it.
18. When the key setting is missing, the admin sign-in page and the admin pages show the Unavailable screen to everyone, the enrol command exits 1 with a short code and prints no secret, and the public pages are unaffected.
19. When a stored key cannot be read (the key setting was changed), the sign-in shows the usual refusal and the server log gets a short code and no value.

The form

20. The sign-in page has an email field, a password field and a code field, all labelled in es-ES, with one submit control.
21. The code field accepts digits, is marked as a one-time code for password managers and phones, and does not show a letter keyboard where the device has a numeric one.
22. Submitting with the code empty shows a Spanish message for that field and starts nothing, as an empty password does today.
23. Submitting a code that is not six digits shows a Spanish message for that field, performs no account lookup and starts nothing.
24. After any refusal the email stays in its field and the password and the code fields are empty.
25. Every string of the new field, its messages and the fixed line comes from the es-ES message files, in the admin section, with no inline string, and none of the words banned in admin copy by the existing wording test.
26. A fixed line on the sign-in page tells everyone that the code comes from the authenticator app, that each code works once ("Cada código sirve una sola vez: si acabas de usarlo, espera al siguiente.", approved, D-25) and that repeated wrong codes lock the account for a while. It is the same text in every state of the page, before and after a refusal, and for every account.
27. With script off, posting the three fields signs in with a right set (redirect to the admin shell with the session cookie), and shows the refusal block with the email kept for every refusal kind (AC 29).
28. A sign-in posted from another origin, or from none, is refused as in S2.1, with the code field present.

One refusal for every failure

29. Each of these shows the same Spanish refusal text, the same kind of response, sets no cookie and starts no session: a wrong password; an email with no account; a right password with a wrong code; a right password with a code already used; an admin with no key; a locked account; a stored key that cannot be read.
30. The refusal text and the page do not say, hint or show by any difference which of the fields or factors was wrong, and do not say that a password was right.
31. A right email, right password and right code lands the admin in the admin shell.
32. A refusal is not a server error: none of the cases in AC 29 answers with an error status.
33. An admin account made by `create-admin` and not yet enrolled cannot sign in with its right password and any code, and sees the refusal of AC 29.
34. The sign-in page and a refused sign-in set no cookie.
35. A successful sign-in sets exactly one cookie, the same one as in S2.1 with the same attributes and the same 8-hour lifetime.
36. The existing sign-out, the 8-hour absolute lifetime and the session checks of S2.1 are unchanged.

The code, checked once

37. A code of the previous, the current and the next 30-second step is accepted, and a code two steps away in either direction is refused.
38. A code that signed an admin in is refused when it is sent again, whether the second request comes seconds later or in the same 30 seconds.
39. When two requests with the same right code reach the server at the same moment, exactly one signs in and the other is refused.
40. A code of an earlier step than the last one that signed that admin in is refused, even inside the three-step window.
41. A code made from a key that was replaced is refused (AC 9).
42. A wrong code and a refused already-used code each count as one wrong code toward the lock (AC 49).

The same work on every failure

43. The password check and the code check both finish before any session record exists: after any refusal the admin sessions hold no new record and no record was created and deleted along the way.
44. Every failure kind of AC 29 does the same number of password hashes and of database statements, measured by counting them and not by timing. An unknown email hashes a dummy password and checks a dummy key.
45. The framework's password-only sign-in is switched off and cannot be called from any place in the application, and a test fails when a place calls it (D-23).
46. Nothing in the application can sign an admin in with a password alone.

Sessions made before the change

47. Without a key, no sign-in succeeds (AC 33), so no password-only session can start after this story.
48. Applying the story's database change ends every admin session that exists at that moment: a request that carries the cookie of such a session is treated as no cookie. A session made after the change still passes after the migration command runs again.

The lock

49. A wrong code, or an already-used code, sent together with the right password counts toward the lock. A wrong password, an email with no account, an admin with no key and a malformed code field count nothing.
50. Someone who knows only an admin's email and sends any number of wrong passwords does not change that admin's ability to sign in with a right password and code afterwards.
51. After five wrong codes in a row, the sixth attempt is refused without checking the code, even if its code is right, and the refusal is the usual one.
52. A lock lasts 15 minutes. After that, a right code signs the admin in (time controlled by the test).
53. After a third lock in a row, with no right code between the locks, the account stays refused after 15 minutes, until a command clears it.
54. A right code resets the count of wrong codes and the count of locks in a row.
55. While an account is locked, attempts count nothing and do not lengthen the lock.
56. When more requests with wrong codes reach the server at the same moment than the limit allows, no more than five codes are checked and the rest are refused unchecked.
57. Starting a lock, and starting the hard stop, each write one log line with a short code, no email and nothing about the caller. A refusal during a lock writes none.
58. The lock is held per admin: one admin's lock, count and last code do not affect another admin.
59. Running the enrol command (AC 7) clears that admin's lock and counts, and so does `create-admin` (AC 14). No third command is needed.
60. Nothing about the lock shows to a visitor: no page, header or response differs between a locked and an unlocked account for the same wrong input.

Personal data, logs and secrets

61. After a sign-in of any outcome, a lock, and the enrol command, nothing stored or logged holds an IP address, a user agent or any other personal data of the caller; the sessions still hold no IP and no user agent.
62. No log line from the enrol command, the sign-in (any outcome), a lock or a key problem contains the key, a code, an email, a password, a session value or a cookie. A test plants recognisable sentinel values and finds none in the captured output.
63. No error thrown or printed by the enrol command or the sign-in contains the key or a code.
64. Sign-in and the enrol command send no SMS, no email and no request to an outside service.
65. The change adds no dependency to `package.json`.

Tests and admin checks

66. A test that only needs a signed-in admin makes the session directly, with no key and no code, and the ~30 test files that sign in today keep their call sites.
67. A test about sign-in enrols through the same function the command calls, keeps the key in memory only and computes the code from it. It never writes the key to a file or to output, and its assertions never print it.
68. Every admin page and every admin action still checks the role on the server first: the existing enumeration of admin routes and actions passes unchanged, and an anonymous request still gets no admin content.
69. No public page and no public message key changes, including the privacy text, and no public page sets a cookie.
70. No admin route is added: the code check and the commands add no HTTP route.

Docs

71. `docs/decisions/0012-admin-authentication.md` gains the dated amendment of the run's final text, and the sentence about the database and live sessions is corrected there.
72. `CLAUDE.md` carries the two lines of the final text, and its Commands table lists the enrol command and the 12-character minimum.
73. `docs/development/local-setup.md` and the README give, for a new admin and for an existing admin, the order of the two commands and the sign-in.
74. The same docs name the safe way to run the enrol command: inside the running app container first, a `run --rm` second; never redirected to a file; the terminal's scrollback and any screen sharing named as places the key can stay; and the check of the phone's clock when every code is refused.
75. The same docs name the line a `.env` made before this story must gain for the new key setting, and say what the admin pages show without it.
76. `docs/product/mvp.md` (Admin area, the deferred list, Before going live) no longer lists S2.2 as deferred, and still lists the other go-live items.
77. The verbs of the entrypoint, `package.json` and the docs that list them include the enrol command.

## Test plan

Test targets (core § 2) with what each must cover. The tech lead settles each one's interface and level (0006 rule 9). Time is controlled by the test, never read (0006 rules 1 and 2); nothing sleeps or retries.

- **The code check (unit, public test vectors).** Codes against the public RFC 6238 vectors; the previous, current and next step accepted and two steps away refused; the matched step is what single use relies on; a wrong length or a letter is refused. (ACs 37, 40)
- **Single use (integration, database).** The same code twice refused; an older step than the last used refused; two requests with one right code at the same moment, exactly one signs in. (ACs 38 to 40)
- **The lock (integration, database, controlled time).** Counted only after a right password; five wrong codes lock for 15 minutes and the sixth is refused unchecked; the lock ends at 15 minutes; the third lock in a row stays; a right code resets everything; nothing counts during a lock; one admin's lock does not touch another's; wrong passwords from someone who knows only the email change nothing. (ACs 49 to 55, 58)
- **Simultaneous wrong codes against the limit (integration).** More simultaneous requests than the limit: at most five codes checked. This is the riskiest test of the story and is written with the lock, not after. (AC 56)
- **One refusal for every failure (integration through the sign-in action; e2e).** Text, response kind, no cookie, no session record created or deleted, for each kind of AC 29; and that no kind is a server error. (ACs 29 to 32, 43)
- **The same work on every failure (integration).** The number of hashes and of database statements is equal across failure kinds. No timing assertion. (AC 44)
- **No second factor, no sign-in; no caller of the password-only sign-in, which is switched off (integration; seams unit test).** (ACs 33, 45, 46)
- **Sessions ended by the database change (integration, migration test).** Sessions inserted before applying are gone after; a session made after survives a second migrate. (AC 48)
- **The enrol command (integration, compiled CLI like `admin-create-admin.test.ts`; e2e in the container).** Prints one key once; a new key replaces the old at once; ends that admin's sessions only; clears the lock; refuses an unknown email and any argument; prints no email, password or link; its failure output holds no key; runs in the image. (ACs 1 to 9, 14, 59)
- **The two walks (integration; e2e).** A new admin: `create-admin`, enrol, sign in with a code. An existing admin: enrol alone, same password, sign in with a code. (ACs 10, 11)
- **`create-admin` password rule (integration).** 11 characters refused, 12 accepted, an older short password still signs in with a right code. (ACs 12, 13)
- **The key at rest (integration).** The stored value does not contain the key; a missing key setting gives Unavailable and public pages answer; an unreadable stored key gives the usual refusal and a short code in the log. (ACs 15, 18, 19)
- **Logs and secrets (integration; the existing `admin-logs` case list extended).** Sentinel email, password, key and code never appear in captured output for the enrol command, every sign-in outcome, a lock and a key problem. (ACs 61 to 63)
- **Cookies (integration; e2e).** None before sign-in, none on a refusal with a right password and a wrong code, exactly one after success with the same attributes. (ACs 34, 35)
- **Seams (unit).** No caller of the password-only sign-in, which is switched off (D-23); the new stored data has one writer; nothing reads the key back out; the compiled-CLI import graph of the new files holds no `next/headers`. (ACs 17, 45)
- **Copy (unit).** New admin keys exist and obey the wording ban; no inline strings in the form. (ACs 20, 25)

**Criteria that are not test targets and carry no test** (the acceptance review reads the code): ACs 16, 21, 26, 65, 70, 71 to 77. AC 26 (the fixed line) is checked once in the browser journey of `admin.spec.ts` as part of the page snapshot that already exists, not as a new test. AC 27 is covered by the raw post of `admin.spec.ts` line 176 (below), which is the post a script-off browser sends; the framing already checked the two-field form in a real browser.

**Browser tests: the count stays 76** (measured: `Total: 76 tests in 26 files`). No new browser test. New cases join four existing tests of `admin.spec.ts` (D-16), all frozen guardrail tests under 0006 rule 11:

- The command test (line 27): runs the enrol command for the account it makes, checks the output holds one key and neither email nor password, signs in with a code from that key (the new-admin walk, AC 10), then sends the same code again and sees the usual refusal (AC 38).
- The wrong password and unknown email test (line 127): gains a right password with a wrong code, with the same message and no cookie (ACs 29, 30, 34).
- The origin test (line 176): the raw post carries the code field; the own-origin post sets the session cookie (ACs 27, 28).
- The one cookie test (line 230): signs in with a code and still sees exactly one cookie with the same attributes (AC 35).

The four assertions that would fail on a second cookie or a second step (`admin.spec.ts` lines 158, 198, 211, 263) stay true as written, except line 198, which gains the code field. The existing browser tests that only need an admin page get their session without the form (D-17); the setup that makes those sessions and the enrolled admins for the four tests above is test work (T2.2.4). `createAdminWithCommand` stays called once, in `admin.spec.ts`. The real `Total`, printed by `npx playwright test --list` at integration, is 76.

**Check time.** Before, measured on this tree during framing: 94.4, 91.3 and 97.0 s for `npm run check`, all over the 90 s budget (Vitest 74.4 to 79.9 s of it). **After is owed at integration**: the integration review wraps its one `npm run check` in `time` and reports it next to these numbers. The framing estimated the change between minus 2 s and plus 2 s (the direct session helper saves one 75 ms password check per sign-in in about 30 files; the sign-in tests with codes add some), an estimate, not a measurement. The budget is not changed, the worker count is not changed, no test is removed, and under 0006 rule 14 a step over its budget never blocks this story.

## Tickets

Ordered, contracts before consumers; the code first, then the lock (D-14). Each traces to ACs. The tech lead's design may merge, split or rename them. A test rides in the ticket of the code it tests; the test lane's ticket is tests-only work. No ticket instructs anyone to commit or to run a gate on its own work; the human runs the suite and commits, and the orchestrator dispatches the gates. Slice 1 (T2.2.1 to T2.2.4) must not be deployed without slice 2 (T2.2.5): a code check without a lock can be guessed.

1. **T2.2.1 backend. The key setting, the stored encrypted key, the code check and the enrol command; `create-admin` with 12 characters.** ACs 1 to 9, 12, 13, 15 to 19, 61 to 65, 77. Carries the unit tests of the code check and the integration tests of the command.
2. **T2.2.2 backend. Sign-in checks the code: single use, the window, one refusal, no session before both checks, the password-only sign-in switched off with no caller (D-23), and the database change that ends every existing session.** ACs 29 to 33, 36 to 48, 61 to 63. Carries the integration tests of single use, simultaneous use, the same work on every failure and the migration.
3. **T2.2.3 frontend. The sign-in form: the code field, its messages, the refusal, the fixed line and the script-off post, in Spanish.** ACs 20 to 28, 34, 35. Carries the form's unit tests; copy follows the ux lane's spec.
4. **T2.2.4 test. Test support and the browser cases: a direct session for tests that only need one, enrolled admins and secrets invented at run time for sign-in tests, and the new cases in the four tests of `admin.spec.ts`.** ACs 10, 11, 66, 67 and the browser cases listed above. Lands with T2.2.2; the suite is red between them unless the design merges them.
5. **T2.2.5 backend. The lock: counting, the 15-minute lock, the hard stop, the simultaneous limit, clearing by both commands, the log line and the lock's invisibility.** ACs 14, 49 to 60, and the same-work rule kept (AC 44). Carries the integration tests of the lock, of the simultaneous wrong codes and of the invisibility.
6. **T2.2.6 docs. Close-out: the amendment to 0012 and the two `CLAUDE.md` lines (the run's final text), the Commands table, `mvp.md`, `local-setup.md`, the README, the verb lists, the packs and the "Local-only until S2.2" notes of earlier stories.** ACs 71 to 77. Written from the diff, and it waits for the owner's answer to OD-2.

## Docs to reconcile at close-out

The docs lane reconciles from the actual diff: `docs/decisions/0012-admin-authentication.md` (the amendment of the run's final text); `CLAUDE.md` (Stack line "Admin sign-in", Always line "No admin deploy…", Commands table: the enrol command, the 12-character minimum, the new key setting); `docs/product/mvp.md` (Admin area, deferred list, Before going live); `docs/development/local-setup.md` (the admin sign-in section, the order of the commands, the safe way to run the enrol command, the line an older `.env` needs); README § 5; `docs/feeds/catalogue-file.md` line 101 ("The admin area is password-only until S2.2") and its list of verbs; the entrypoint's usage line and the tests that pin it; the "Local-only until S2.2" notes of US-2.1, US-2.4, US-3.1, US-3.7, US-3.9, US-4.2, US-7.1, US-7.6, US-18.1 and US-18.2; the capability packs that name the verbs and the e2e admin (backend, testing, ux). The privacy text `Privacy.adminsBody` is checked against what was built and expected to stay unchanged (AC 69). This story file is not an index and is not edited by the docs lane except for its status.

## Notes for the human

- The lock sentence, the fixed line, the refusal text and the enrol command's output text are the ux lane's to write, within the constraints above; this story fixes what they must and must not say, not the words.
- Names of the storage, the key setting and the functions are the design pass's; only the command's working name `enrol-admin` is fixed here, and the docs follow whatever the build settles.
- Every existing admin account, including the five in the development database and the team's, cannot sign in until the enrol command has been run for it (AC 33), and everyone signed in is signed out once when the change is applied (AC 48). Every `.env` made before this story, in every checkout, needs one new line (AC 75).
- The pull request body carries `Closes #23` and a line for every ticket the run creates.
