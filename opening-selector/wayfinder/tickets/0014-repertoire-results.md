---
id: 0014
title: Show results as a repertoire covering every opponent choice
labels: [wayfinder:task]
status: closed
assignee: claude
map: ../map-repertoire-results.md
blocked_by: []
---

## Question

User feedback: the wizard is liked but the results are not good. Choosing 1.e4 gave one top-3
list, not something against each Black reply; Black had the same problem.

Cause: ticket 0003's "top 3 per time control and first move" ranks whole openings, and the
catalog's `color`/style tags are per family, so e.g. every anti-Sicilian was a "Black"
opening that a White player could never be offered.

## Resolution

Decided with the user:
- One pick per opponent choice, with alternatives folded away (supersedes 0003's top 3).
- Black: a defence per White first move, plus what to do against White's systems inside it.
- Best fit per slot with a slight bonus for reusing a set-up.

Built as a hand-curated table (`repertoire.js`) instead of deriving from the catalog. Its
style/level/depth/health/hours values are agent-authored judgement; lines are checked for
legality but not reviewed by a strong player. Time control is now a tab rather than repeated
sections; the depth and Blitz filters demote rather than exclude so no slot is empty.

Also fixed on the same pass: Black pre-selects all White first moves; changing colour resets
them; "matching your style" is only claimed when true; style scale points are labelled; saved
repertoire reachable from the start screen; "Change answers" from the results; search no
longer shows the per-family colour.

Not done: browser Back still leaves the page mid-wizard; no board diagrams (each line links
to Lichess analysis instead).
