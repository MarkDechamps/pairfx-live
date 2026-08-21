// Pure opening-trainer logic: no DOM, no network, no chess.js — see CONTEXT.md for the
// Repertoire/Node/Path glossary and docs/adr/0001 for why a Node's identity is its SAN path
// rather than a FEN (no automatic transposition merging). Every function here takes plain data
// in and returns plain data out, which is what makes `node --test` sufficient for it — see
// engine.test.js. app.js (DOM glue) is the only place chess.js gets involved, purely to turn a
// SAN path into a FEN for the on-screen board — same split as opening-tree/engine.js.

const RESULT_TOKENS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

/**
 * Splits one uploaded PGN file's text into its games. A file can hold one game (a header
 * block, a blank line, then movetext) or many, each separated by a blank line. Movetext that
 * itself contains a blank line (rare — inside a `{...}` comment) would incorrectly split here;
 * v1 doesn't guard against that, matching the simplifying assumption opening-tree's own PGN
 * handling already makes.
 */
export function splitPgnGames(pgnText) {
  const paragraphs = pgnText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const games = [];
  let headers = null;
  let movetextParts = [];

  const flush = () => {
    if (headers !== null) games.push({ headers, movetext: movetextParts.join(" ") });
  };

  for (const paragraph of paragraphs) {
    if (/^\[\w+\s/.test(paragraph)) {
      flush();
      headers = paragraph;
      movetextParts = [];
    } else {
      movetextParts.push(paragraph);
    }
  }
  flush();

  return games;
}

/** A header block ("[Tag \"value\"]" per line) -> a plain {Tag: value} object. */
export function parseHeaders(headerBlock) {
  const headers = {};
  for (const match of headerBlock.matchAll(/\[(\w+)\s+"([^"]*)"\]/g)) {
    headers[match[1]] = match[2];
  }
  return headers;
}

const COMMENT_PLACEHOLDER = "COMMENT";

/** Removes ChessBase-style annotation-drawing commands ("[%csl Ce7]", "[%cal Yb1a3]") — this
 * app has no board arrows/highlights to render them as, so they're just noise in displayed
 * comment text — then collapses the whitespace left behind. */
function stripAnnotationCommands(text) {
  return text.replace(/\[%[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Movetext -> a flat token stream of SAN moves, "(", ")", and comment placeholders — move
 * numbers ("1.", "1..."), `$n` NAGs, and result tokens are stripped entirely (never becoming
 * tokens at all) before the recursive variation parser (playTokens) ever sees them, so that
 * parser only has to deal with moves, variation boundaries, and comments. A `{...}` comment
 * becomes a placeholder token referencing `comments` by index, rather than being stripped
 * outright: playTokens attaches its text to whichever Node is current when it's encountered
 * (see mergeMovetextIntoTree's `comments` parameter — populated here as a side effect).
 */
function tokenizeMovetext(movetext, comments) {
  const withPlaceholders = movetext.replace(/\{([^}]*)\}/g, (_, text) => {
    const cleaned = stripAnnotationCommands(text);
    if (!cleaned) return " ";
    const index = comments.length;
    comments.push(cleaned);
    return ` ${COMMENT_PLACEHOLDER}${index} `;
  });
  const spaced = withPlaceholders.replace(/([()])/g, " $1 ");

  return spaced
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => {
      if (token === "(" || token === ")") return true;
      if (token.startsWith(COMMENT_PLACEHOLDER)) return true;
      if (RESULT_TOKENS.has(token)) return false;
      if (/^\d+\.(\.\.)?$/.test(token)) return false; // move numbers: "1." / "1..."
      if (/^\$\d+$/.test(token)) return false; // NAGs
      return true;
    })
    // Traditional annotation glyphs ("e4!", "Nf3?!", ...) are appended straight onto the move
    // itself rather than expressed as a separate "$n" NAG — strip them so the SAN stays a valid
    // tree key.
    .map((token) =>
      token === "(" || token === ")" || token.startsWith(COMMENT_PLACEHOLDER) ? token : token.replace(/[!?]+$/, ""),
    );
}

function emptyNode() {
  return { children: {} };
}

function childOf(node, san) {
  if (!node.children[san]) node.children[san] = emptyNode();
  return node.children[san];
}

/**
 * Recursive-descent RAV parser: walks `tokens` from `pos.i` onward, playing moves out of
 * `node` until it hits the `)` that closes the variation it was called for (or the end of the
 * token stream, for the outermost call). A `(` branches from the position *before* the most
 * recently played move — i.e. it's a sibling of that move, not a child of it — so entering one
 * recurses with `beforeLastMove` as its starting node; the recursive call consumes its own
 * closing `)` and returns, and this loop then resumes exactly where it left off (`current`,
 * `beforeLastMove` are both untouched by a nested variation's own moves). A comment placeholder
 * attaches its (already-cleaned) text to `current` — the Node the move right before it just
 * reached — same rule PGN readers use themselves: a comment describes the move just played, not
 * the one about to be. Two games commenting the same Node get both comments, space-joined,
 * rather than one overwriting the other.
 */
function playTokens(tokens, pos, node, comments) {
  let current = node;
  let beforeLastMove = node;

  while (pos.i < tokens.length) {
    const token = tokens[pos.i];

    if (token === ")") {
      pos.i += 1;
      return;
    }

    if (token === "(") {
      pos.i += 1;
      playTokens(tokens, pos, beforeLastMove, comments);
      continue;
    }

    if (token.startsWith(COMMENT_PLACEHOLDER)) {
      const text = comments[Number(token.slice(COMMENT_PLACEHOLDER.length))];
      current.comment = current.comment ? `${current.comment} ${text}` : text;
      pos.i += 1;
      continue;
    }

    beforeLastMove = current;
    current = childOf(current, token);
    pos.i += 1;
  }
}

/** Merges one game's movetext (mainline + any RAV variations) into `root`, in place. */
export function mergeMovetextIntoTree(root, movetext) {
  const comments = [];
  const tokens = tokenizeMovetext(movetext, comments);
  playTokens(tokens, { i: 0 }, root, comments);
}

/**
 * Merges every game in every given PGN file's text into one Repertoire tree, keyed by SAN path
 * (ADR 0001 — no FEN/transposition merging; games only share nodes where their SAN paths are
 * literally identical prefixes, the same way opening-tree/engine.js's buildTree merges games).
 */
/**
 * Merges every ordinary game in one PGN file's text into `root`, in place — same as
 * `buildRepertoireTree` does per file, but as its own function because it also has to *not*
 * merge some games: one documenting a transposition via `[SetUp "1"]`/`[FEN "..."]` headers,
 * common in repertoire-book PGN exports, has no leadup moves in its movetext at all (it starts
 * mid-game, from that FEN) — this app's SAN-path tree (ADR 0001) has no correct place to put
 * such a game's first recorded move, and blindly merging it anyway used to insert that move
 * straight under the tree's root, which is *always* wrong and corrupts browsing/training for
 * every other line sharing that root. Skipped games are returned (their parsed headers) so the
 * caller can tell the user what got left out, rather than silently dropping content.
 */
export function mergeGamesIntoTree(root, pgnText) {
  const skipped = [];
  for (const game of splitPgnGames(pgnText)) {
    const headers = parseHeaders(game.headers);
    if (headers.SetUp === "1" || headers.FEN) {
      skipped.push(headers);
      continue;
    }
    mergeMovetextIntoTree(root, game.movetext);
  }
  return skipped;
}

export function buildRepertoireTree(pgnTexts) {
  const root = emptyNode();
  for (const pgnText of pgnTexts) mergeGamesIntoTree(root, pgnText);
  return root;
}

// ---------------------------------------------------------------------------
// looksLikeOverviewChapter — a Chessable-style repertoire export can bundle in book-level
// "Introduction"/"Overview"/"Quickstarter Guide" chapters alongside its real repertoire
// chapters: one game, sharing the export's `[Event]`, that uses real RAV variations to survey
// many different replies for the reader rather than recommend one line. Because
// mergeGamesIntoTree has no notion of which game a move came from, such a survey game's
// illustrative asides can land as siblings under an unrelated real chapter's actual line and
// corrupt it (wayfinder ticket 0008). This is a heuristic, non-blocking signal only — the game
// is still merged normally; a flagged game just gets a heads-up in the upload notice so the
// user can go double-check that chapter.
// ---------------------------------------------------------------------------

/** How many plies deep "early" branching is judged over — the first three full moves. A real
 * repertoire chapter has typically settled into its one recommended plan well before this, even
 * one that also carries a couple of legitimate deep side-variations noted along the way. */
const OVERVIEW_PLY_WINDOW = 6;

/** Below this many "extra" sibling branches (siblings beyond the first at a node) opened within
 * OVERVIEW_PLY_WINDOW, a game isn't unusual enough to flag — a chapter noting one or two early
 * tries for the opponent is normal, not survey content. */
const OVERVIEW_MIN_EARLY_BRANCHES = 4;

/** A game is flagged once its count of early extra branches reaches its own deepest line's
 * length, in plies — i.e. it opens at least as many alternative replies before move 3 as the
 * number of plies its single deepest line actually reaches. A real chapter's few early asides
 * are dwarfed by how far its main line (and its own deep side-lines) keep going; a book's
 * survey chapter typically does the opposite: many early replies, none pursued deeply. */
const OVERVIEW_BRANCHINESS_RATIO = 1;

/** Counts "extra" sibling branches (a node's child count minus one, when it has any children at
 * all) opened at any node reached within `plyLimit` plies of the root — a plain count of how
 * many alternative replies this game bothers to illustrate early on, on top of whichever one it
 * continues with. */
function countExtraBranchesBeforePly(node, plyLimit, depth = 0) {
  if (depth >= plyLimit) return 0;
  const kids = Object.values(node.children);
  let count = kids.length > 1 ? kids.length - 1 : 0;
  for (const kid of kids) count += countExtraBranchesBeforePly(kid, plyLimit, depth + 1);
  return count;
}

/** The length, in plies, of this game's single deepest line — mainline or variation alike. */
function deepestLineLength(node, depth = 0) {
  const kids = Object.values(node.children);
  if (!kids.length) return depth;
  return Math.max(...kids.map((kid) => deepestLineLength(kid, depth + 1)));
}

/**
 * Heuristic: does this game look like an index/overview chapter — a book-level survey
 * illustrating many different replies shallowly — rather than a real recommended repertoire
 * line? Signal: how early and how often it branches, relative to how deep its lines actually go
 * (see the OVERVIEW_* constants above). Reuses this file's own movetext parsing
 * (mergeMovetextIntoTree) on this one game's movetext in isolation, rather than reparsing
 * anything or inventing a second parser. `game` is one entry as produced by splitPgnGames
 * (`{headers, movetext}`).
 */
export function looksLikeOverviewChapter(game) {
  const root = emptyNode();
  mergeMovetextIntoTree(root, game.movetext);

  const earlyBranches = countExtraBranchesBeforePly(root, OVERVIEW_PLY_WINDOW);
  if (earlyBranches < OVERVIEW_MIN_EARLY_BRANCHES) return false;

  const deepestLine = deepestLineLength(root);
  if (deepestLine === 0) return false;

  return earlyBranches / deepestLine >= OVERVIEW_BRANCHINESS_RATIO;
}

/** The moves tracked out of `node`, in first-encountered order (typically: mainline first). */
export function childrenOf(node) {
  return Object.entries(node.children).map(([san, child]) => ({ san, node: child }));
}

/** Walks `path` (an array of SAN moves) down from `root`; null if the tree doesn't contain it. */
export function nodeAtPath(root, path) {
  let node = root;
  for (const san of path) {
    node = node.children[san];
    if (!node) return null;
  }
  return node;
}

// ---------------------------------------------------------------------------
// Card lifecycle — simplified SM-2, binary correct/incorrect grading (docs/adr/0002). A Card
// lives on a Node once it's been trained at least once (see CONTEXT.md); untrained nodes have
// no `card` and count as "new" to pickNextDue below.
// ---------------------------------------------------------------------------

const DEFAULT_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
const MAX_INTERVAL_DAYS = 365;

/** A fresh Card, immediately due. */
export function initCard(now = new Date()) {
  return { due: now.toISOString(), interval: 0, ease: DEFAULT_EASE, reps: 0, lapses: 0 };
}

export function isDue(card, now = new Date()) {
  return new Date(card.due).getTime() <= now.getTime();
}

function addDays(date, days) {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/**
 * Grades a Card after one training attempt. Correct: the interval grows by the current ease
 * factor (or starts at 1 day, the first time this Card is ever answered correctly) and ease
 * nudges up. Incorrect: the interval resets to 0 (so the card is due again immediately — see
 * `pickNextDue`'s `excludePath`, which is how a session avoids repeating it back-to-back) and
 * ease nudges down; `reps` (consecutive correct answers) resets too, matching SM-2's own
 * "a lapse restarts learning" rule. Ease is clamped to `[MIN_EASE, MAX_EASE]` either direction.
 */
export function gradeCard(card, correct, now = new Date()) {
  if (correct) {
    const interval = card.interval === 0 ? 1 : Math.min(Math.round(card.interval * card.ease), MAX_INTERVAL_DAYS);
    return {
      due: addDays(now, interval).toISOString(),
      interval,
      ease: Math.min(card.ease + 0.1, MAX_EASE),
      reps: card.reps + 1,
      lapses: card.lapses,
    };
  }

  return {
    due: now.toISOString(),
    interval: 0,
    ease: Math.max(card.ease - 0.2, MIN_EASE),
    reps: 0,
    lapses: card.lapses + 1,
  };
}

// ---------------------------------------------------------------------------
// Scope resolution and session ordering (CONTEXT.md's Scope/Method). "review-in-order" needs no
// function of its own: nodesInScope's own pre-order walk (self, then children in childrenOf's
// first-encountered order) already *is* that traversal.
// ---------------------------------------------------------------------------

function collectDescendants(node, path) {
  const result = [];
  for (const { san, node: child } of childrenOf(node)) {
    const childPath = [...path, san];
    result.push({ path: childPath, node: child });
    result.push(...collectDescendants(child, childPath));
  }
  return result;
}

/**
 * Every trainable node at or under `path` (default: the whole tree) — a flat, pre-order list of
 * `{path, node}`. The node at `path` itself is included only when `path` is non-empty: the bare
 * root has no move to produce, so it's never itself trainable (matching CONTEXT.md: "every Node
 * *except the root* represents a move a trainee must produce").
 */
export function nodesInScope(root, path = []) {
  const startNode = nodeAtPath(root, path);
  if (!startNode) return [];

  const self = path.length > 0 ? [{ path, node: startNode }] : [];
  return [...self, ...collectDescendants(startNode, path)];
}

/**
 * The "Least recent/unseen first" Method (ChessTempo manual §17.15.1 — see
 * `wayfinder/research/0001`; there is no real "random" method, which an earlier version of
 * this app invented instead). Every never-trained (card-less) entry sorts ahead of every
 * trained one, in whatever order they were given (typically `nodesInScope`'s own pre-order,
 * i.e. main-lines-first) — relies on `Array.prototype.sort` being stable, guaranteed since
 * ES2019. Trained entries then sort by their Card's `due` date, earliest first: an
 * approximation of "least recently reviewed" using the scheduling data this app already has,
 * rather than a separate last-reviewed timestamp.
 */
export function leastRecentFirst(entries) {
  return entries.slice().sort((a, b) => {
    const aSeen = Boolean(a.node.card);
    const bSeen = Boolean(b.node.card);
    if (aSeen !== bSeen) return aSeen ? 1 : -1;
    if (!aSeen) return 0;
    return new Date(a.node.card.due) - new Date(b.node.card.due);
  });
}

function pathKey(path) {
  return path.join(">");
}

/**
 * The "spaced-repetition" Method's live picker: the most-overdue Card among `nodes`, or — if
 * nothing is due yet — the first card-less (never-trained) node, introducing new material. Pass
 * `excludePath` (the node just answered) so a lapsed card, due again immediately, doesn't repeat
 * on the very next turn; it's still eligible again on the turn after that. Returns null once
 * every node has an unexpired Card and there's nothing new left to introduce.
 */
export function pickNextDue(nodes, { now = new Date(), excludePath } = {}) {
  const excludeKey = excludePath ? pathKey(excludePath) : null;
  const candidates = excludeKey ? nodes.filter((entry) => pathKey(entry.path) !== excludeKey) : nodes;

  let mostOverdue = null;
  for (const entry of candidates) {
    const card = entry.node.card;
    if (!card || !isDue(card, now)) continue;
    if (!mostOverdue || new Date(card.due) < new Date(mostOverdue.node.card.due)) {
      mostOverdue = entry;
    }
  }
  if (mostOverdue) return mostOverdue;

  return candidates.find((entry) => !entry.node.card) ?? null;
}

/**
 * Whether `nextPath` is a genuine variation switch away from `previousPath` — the "we've moved
 * to training a different variation" transition a Training Session should surface — rather than
 * a continuation of the same line. `nextPath` continues `previousPath` when `previousPath` is an
 * exact prefix of it (same moves so far, just deeper); anything else — diverging at a shared
 * ancestor (a sibling variation branching off), belonging to an unrelated opening entirely, or
 * even just being shallower (jumping back up the tree) — is a switch.
 *
 * This is exactly what distinguishes `advanceSession`'s well-known-move auto-play (which always
 * steps deeper along the very line it's already on, so this returns false for it) from a session
 * at a Scope broader than one branch moving on to an unrelated line once the current one is
 * exhausted (this returns true).
 */
export function isVariationSwitch(previousPath, nextPath) {
  if (nextPath.length < previousPath.length) return true;
  return !previousPath.every((san, i) => san === nextPath[i]);
}

/**
 * Click-to-move state machine for the browsing board — ported verbatim from
 * opening-tree/engine.js, whose doc comment this one matches. Only the *browsing* board uses
 * this: it only ever needs to move to a tracked child, so a click either matches one of the
 * given `moves` or it doesn't, with no chess-legality checking here at all. The *training*
 * board (ticket 0005) can't reuse this — it needs to accept a genuinely wrong move so wrong-move
 * handling has something to catch — so it drives chess.js's full legal-move list directly
 * instead.
 */
export function resolveSquareClick(selectedSquare, square, moves) {
  if (selectedSquare) {
    const move = moves.find((m) => m.from === selectedSquare && m.to === square);
    if (move) return { selection: null, san: move.san };
  }

  const hasMoveFromSquare = moves.some((m) => m.from === square);
  const selection = hasMoveFromSquare && square !== selectedSquare ? square : null;
  return { selection, san: null };
}

// ---------------------------------------------------------------------------
// Trainee Nodes (CONTEXT.md): only a move of the Repertoire's own color ever gets quizzed. The
// opponent's replies are auto-played during a Training Session instead of tested.
// ---------------------------------------------------------------------------

/**
 * Whether the move that leads to a node at `path` was played by `color` — i.e. whether that
 * node is a Trainee Node. The 1st ply (path length 1) is always White's move, so the mover who
 * just played is White on every odd path length, Black on every even one.
 */
export function isTraineeMove(path, color) {
  const lastMoverIsWhite = path.length % 2 === 1;
  return lastMoverIsWhite ? color === "white" : color === "black";
}

/**
 * Like nodesInScope, but keeping only Trainee Nodes — the set a Training Session ever quizzes.
 * A Training Session doesn't need a separate "auto-play the opponent's move" step: each entry's
 * own `path` already replays every move, opponent's included, exactly as some uploaded game
 * played it — app.js gets there by replaying that path through chess.js, the same way browsing
 * does (see computeFen there).
 */
export function trainableNodesInScope(root, color, path = []) {
  return nodesInScope(root, path).filter((entry) => isTraineeMove(entry.path, color));
}

/**
 * A move solved correctly at least this many times *in a row* (`card.reps` — which, per
 * `gradeCard`, resets to 0 on any lapse) counts as well known: ChessTempo manual §17.15.3's
 * "Don't show start moves threshold" (`wayfinder/research/0001`), fixed here rather than a
 * user-tunable setting (deferred — see `wayfinder/map.md`'s Not yet specified).
 */
export const WELL_KNOWN_REPS = 3;

export function isWellKnown(card) {
  return Boolean(card) && card.reps >= WELL_KNOWN_REPS;
}

/**
 * "How well do we know this line": tallies every Trainee Node at or under `path` (default: the
 * whole Repertoire) into new (no Card yet), learning (a Card, not yet well known), or known
 * (`isWellKnown`) — plus a separate `dueCount` of Cards that are due right now, since a Node
 * can be both "known" and "due" at once (due just means its scheduled review has arrived, not
 * that it's forgotten).
 */
export function summarizeMastery(root, color, path = []) {
  const summary = { new: 0, learning: 0, known: 0, dueCount: 0 };
  for (const entry of trainableNodesInScope(root, color, path)) {
    const card = entry.node.card;
    if (!card) summary.new += 1;
    else if (isWellKnown(card)) summary.known += 1;
    else summary.learning += 1;
    if (card && isDue(card)) summary.dueCount += 1;
  }
  return summary;
}
