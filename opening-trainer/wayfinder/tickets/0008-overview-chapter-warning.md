---
id: 0008
title: Non-blocking warning for book-level overview/index chapters
labels: [wayfinder:task]
status: closed
assignee: claude
map: ../map.md
blocked_by: [1]
---

## Question

A real Chessable-style repertoire export shares one `[Event]` across many "games" that are
really its book's chapters, using `[White]`/`[Black]` headers as chapter titles. Some of those
chapters are "Introduction"/"Overview"/"Quickstarter Guide" content — book-level surveys that
use real RAV variations to illustrate many different replies in one shallow, wide-branching
game, not a real recommended repertoire line. `mergeGamesIntoTree` merges every game's SAN-keyed
moves into one shared tree with no notion of a game's provenance, so such a survey game's
illustrative asides can land as siblings under a real chapter's actual line and corrupt it (e.g.
a real chapter's early node getting a spurious child from an unrelated overview game's aside
about a different opening entirely).

Three fix directions were considered: (a) full game-selection UI before merging, (b) a
non-blocking heuristic warning, (c) per-move provenance tracking so a later chapter could be
un-merged. The requester chose (b): flag likely-overview games so the user knows to go
double-check those chapters, without holding up the upload or requiring the app to model
provenance it doesn't otherwise need.

## Resolution

Added `looksLikeOverviewChapter(game)` to `engine.js` (TDD, 4 new tests, `node --test` at
72/72), a pure heuristic over one already-parsed game (`{headers, movetext}`, the shape
`splitPgnGames` already produces — no new parsing, it reuses `mergeMovetextIntoTree` to build a
throwaway tree for the one game and reasons over that). Signal: how early and how often the game
branches, relative to how deep its lines actually go —

- `OVERVIEW_PLY_WINDOW` (6, the first three full moves): where "early" branching is measured.
- `OVERVIEW_MIN_EARLY_BRANCHES` (4): the raw count of "extra" sibling branches opened within that
  window has to clear this floor first — a chapter noting one or two early tries for the
  opponent is normal, not survey content.
- `OVERVIEW_BRANCHINESS_RATIO` (1): once past that floor, the game is flagged only if its count
  of early extra branches is at least as large as its own single deepest line's length in plies
  — i.e. it opens as many alternative replies before move 3 as the number of plies its deepest
  line actually reaches. A real chapter's early asides are dwarfed by how far its main line (and
  its own deep side-lines) keep going; a survey chapter typically does the opposite.

All three constants are plain, explainable numbers reasoned from the shape of the bug, not
tuned to the real book — the shipped tests use a synthetic fixture PGN, never the real one.
Covered: a normal single-line game (not flagged), a normal game with a couple of real deep
variations (not flagged — the ratio stays low even though the branch count alone might not),
a synthetic wide-shallow survey game modeled on the real bug (flagged), and a movetext-less game
(not flagged, guards the division).

Wired into `app.js`'s upload flow non-blockingly: `handleUpload` now also runs
`splitPgnGames`+`looksLikeOverviewChapter`+`parseHeaders` (all three already exported, reused
as-is) over each uploaded file's games, alongside — not instead of — the existing
`mergeGamesIntoTree` skipped-FEN-chapter check. Flagged games are still merged into the tree
exactly as normal; only the upload's `state.notice` banner changes, gaining a second sentence
(`overviewChaptersNotice`) alongside the existing skipped-chapters sentence
(`skippedGamesNotice`) when both apply, joined by `uploadNotice`. Reused the existing
`state.notice` banner rather than a sibling mechanism, since — unlike ticket 0007's per-turn
variation-switch banner — this is exactly the same "FYI about this upload, dismiss when you've
read it" shape the skipped-FEN-chapters notice already has, not a different lifecycle.

## Verification

Manually verified end-to-end (Playwright, headless Chromium, real app served over
`python3 -m http.server`, not just the pure function in isolation) by uploading the real
untracked book PGN this ticket's investigation is based on (details paraphrased per this repo's
safety rules — never quoted at length, never committed). Result: the upload's `state.notice`
banner flagged exactly the small handful of chapters titled as book-level "Introduction"/
"Overview"/"Sidelines" content, by name; the real Pirc-defense chapter (11 games sharing that
title, none of them shallow) was not among them; the whole ~2.5MB/430-game file uploaded and
merged in well under a second with zero console errors. `node --test` is green (72/72) after
this change.

While verifying, a UI report came in mid-session about a related but separate rendering bug: the
training screen's "new variation" banner (ticket 0007) was appended/removed from the DOM
entirely rather than kept and just hidden, so the board visibly jumped each time the banner
turned on or off — unlike `.training-feedback` right next to it, which already reserves its own
space for exactly this reason (see its own code comment). Fixed the same way: the banner element
is now always rendered, toggling a `--hidden` (`visibility: hidden`) class instead of its
presence, verified in the same Playwright session by comparing the training board's
`getBoundingClientRect()` across a turn that triggered a real variation switch — identical
position before and after.
