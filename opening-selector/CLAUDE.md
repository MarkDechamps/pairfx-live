# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static, client-side chess opening recommender ("PairFX Opening Selector"). No build step,
no framework, no package.json — plain HTML/CSS/JS served as-is, plus a Python pipeline that
generates the data file it loads at runtime.

## Commands

```bash
# Run JS unit tests (engine.js and repertoire.js — no DOM)
node --test

# Serve the app locally (fetch() of the JSON asset requires HTTP, not file://)
python3 -m http.server 8000   # then open http://localhost:8000/index.html

# Run Python tests (catalog-building pipeline)
source .venv/bin/activate
pytest scripts/

# Regenerate wayfinder/assets/opening-catalog.json from lichess-org/chess-openings
source .venv/bin/activate
python3 scripts/build_opening_catalog.py
```

Run a single JS test by name: `node --test --test-name-pattern="<pattern>" engine.test.js`.
Run a single Python test: `pytest scripts/test_build_opening_catalog.py::test_name`.

## Architecture

**Strict separation of question-flow/scoring logic from DOM:**
- `repertoire.js` — hand-curated data (same UMD wrapper, `window.REPERTOIRE`): for each colour
  and White first move, the moves the *opponent* can choose and our candidate lines against
  them, tagged from the player's point of view. This, not the catalog, drives the wizard
  results. `engine.test.js` checks every line is legal.
- `engine.js` — pure functions (no DOM), UMD-wrapped so it loads as `window.Engine` in the
  browser and via `require("./engine.js")` in `node --test`. Owns the question flow order,
  hard-filter/soft-scoring logic, and repertoire building.
- `app.js` — DOM rendering and event wiring only. Holds `state` (answers, step index) and a
  `STEP_RENDERERS` map keyed by step id; re-renders the whole `#app` container on every state
  change rather than doing incremental DOM diffing.
- `engine.test.js` — tests engine.js in isolation via `node --test`, loading
  `wayfinder/assets/opening-sample.json` as fixture data.

**Question flow** (`engine.js: buildSteps`): color → first move(s) → rating → study time →
depth → time control(s) → style axes → longevity. The step list is answer-dependent, not
fixed: `styleAxesForFlow` shows only 2 of the 4 style axes (risk tolerance, tactical/
positional) for Beginner/Intermediate raters, all 4 for Advanced+. Every step requires an
explicit "Continue" click (see `renderContinueRow`); there's no auto-advance on selection.

**Recommendation logic** (`engine.js: buildRepertoire` — see `wayfinder/tickets/0014`):
- The result is a repertoire, not a ranked list: one slot per opponent choice. White gets a
  line per Black reply to the chosen first move; Black gets a defence per White first move,
  each carrying `tries` (what to do against White's systems inside it).
- Each slot is ranked with `scoreOpening` (rating-band distance, style-axis distance — asked
  axes at full weight, defaulted ones reduced — and `healthAtHigherLevels` weighted by
  longevity), plus a small `CONSISTENCY_BONUS` for a `group` already used in another slot.
- The hard filters (depth tolerance for Advanced+; no Deep lines in Bullet/Blitz) demote
  rather than exclude, so no slot is ever empty; a demoted pick shows why.
- The user can swap any slot to an alternative; that is stored in `answers.picks`.
- The ECO catalog is now only used by the search screen. Its `color` field is per family, so
  don't use it to decide who chooses a line.

**Data pipeline** (`scripts/build_opening_catalog.py`): fetches the ECO A-E TSVs from
`lichess-org/chess-openings` (CC0) and produces `wayfinder/assets/opening-catalog.json`
(~3800 rows). Per-family tags (style axes, rating band, depth, health, hours) don't exist as
structured data upstream, so they're hand-authored at the ~150-family level in
`scripts/family_data/volume_{a,b,c,d,e}.py` (one file per ECO volume, each owning a disjoint
set of family keys — enforced by `family_data/__init__.py`'s merge step — so re-researching
different volumes in parallel never produces a merge conflict). Per-row fields are derived
from each row's move length/sub-variation depth relative to its family baseline; a
`NOTABLE_SUBVARIATIONS` entry can override that for a promoted sub-variation. `overview` and
`reputationNotes` are hand-authored, research-backed prose per family, also split by volume
file. When editing family tags/text, edit the matching `volume_*.py` file, then regenerate
the catalog rather than hand-editing the generated JSON.

`wayfinder/assets/opening-sample.json` is a small hand-authored 14-opening fixture (not
generated) spanning ECO A-E, both colors, and the full range of every field — used by
`engine.test.js` and meant to be kept in sync by hand when schema or representative openings
change.

## Wayfinder (spec/ticket tracker)

`wayfinder/` is this repo's local-markdown issue tracker (see `wayfinder/README.md` for the
convention: `map*.md` files are destinations, `tickets/NNNN-slug.md` are child tickets in one
flat globally-numbered folder, tickets carry a `map:` field once more than one map exists).
Maps (all closed):
- `map.md` — the original spec (criteria taxonomy, question-flow design, data schema).
- `map-opening-catalog-research.md` — execution-carrying re-research of the family-level
  tags/overview/reputation data, one ticket per ECO volume (0006-0010).
- `map-start-screen-search.md` — start screen, persisted answers, search (0011-0013).
- `map-repertoire-results.md` — results as a repertoire covering every opponent choice (0014).

Check open tickets in `wayfinder/tickets/` before assuming the schema or flow logic is
final — decisions and their rationale live there, not just in code comments.
