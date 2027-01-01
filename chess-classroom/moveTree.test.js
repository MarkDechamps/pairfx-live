import test from "node:test";
import assert from "node:assert/strict";
import pgnParserPkg from "@mliebelt/pgn-parser";
import { Chess } from "chess.js";
import {
  ROOT_PATH,
  pathKey,
  parseGame,
  parseGames,
  buildGameTree,
  isCollapsedByDefault,
  createCursor,
  continuationsFrom,
  findContinuationBySan,
  formatMoveLabel,
  formatSequentialMoveLabel,
  sanitizeCyrillicHomoglyphs,
  normalizeEvaluationSymbols,
  stripUnrecognizedMoveGlyphs,
  sanitizePgnText,
  splitPgnGames,
  promoteLeadingBracketedLine,
  replaceGameInPgnText,
  addMove,
  serializeGameTree,
  formatCommentForDisplay,
  findDiagrams,
  parseDiagramMarker,
  formatNags,
  decideBoardMove,
} from "./moveTree.js";

// Plays `san` on a fresh chess.js instance seeded at `fen` and returns the
// shape `addMove` expects — the same shape app.js's tryPlayBoardMove already
// builds from a real board move (fenBefore/fen plus chess.js's own move
// result fields).
function playMoveResult(fen, san) {
  const scratch = new Chess(fen);
  const move = scratch.move(san);
  return { san: move.san, from: move.from, to: move.to, fenBefore: fen, fen: scratch.fen() };
}

const { parse } = pgnParserPkg;

// A Ruy Lopez with a top-level sideline (3...Nf6, the Berlin), a sideline
// nested inside that sideline, comments on several moves, and one embedded
// %cal/%csl annotation — exercises every piece of ticket 0005's spec.
const RUY_LOPEZ_PGN = `[Event "Club Training"]
[White "Teacher"]
[Black "Student"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 {The Ruy Lopez.} a6 (3... Nf6 {The Berlin Defence.}
4. O-O Nxe4 (4... Be7 {A quieter Berlin move order.}) 5. d4 {[%cal Gd4e5,Rb5c6][%csl Ge4]}
Nd6) 4. Ba4 Nf6 5. O-O Be7 *`;

function buildTree() {
  const parsed = parseGame(parse, RUY_LOPEZ_PGN);
  return buildGameTree(Chess, parsed);
}

test("parseGame delegates to the injected parser with startRule: game", () => {
  const game = parseGame(parse, RUY_LOPEZ_PGN);
  assert.equal(game.tags.White, "Teacher");
  assert.equal(game.moves.length, 10); // mainline plies only, not sideline moves
});

test("splitPgnGames returns one chunk for a single-game file", () => {
  assert.deepEqual(splitPgnGames(RUY_LOPEZ_PGN), [RUY_LOPEZ_PGN]);
});

test("splitPgnGames splits at a blank line followed by a new tag section, not at every '['", () => {
  const twoGames = `${RUY_LOPEZ_PGN}\n\n[Event "Second"]\n1. d4 d5 *`;
  const chunks = splitPgnGames(twoGames);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].trim(), RUY_LOPEZ_PGN.trim());
  assert.equal(chunks[1].trim(), '[Event "Second"]\n1. d4 d5 *');
});

test("parseGames returns { games, failures } with one entry even for a single-game file", () => {
  const { games, failures } = parseGames(parse, RUY_LOPEZ_PGN);
  assert.equal(games.length, 1);
  assert.equal(games[0].tags.Event, "Club Training");
  assert.deepEqual(failures, []);
});

test("parseGames splits a multi-game file into one entry per game", () => {
  const twoGames = `${RUY_LOPEZ_PGN}\n\n[Event "Second"]\n1. d4 d5 *`;
  const { games, failures } = parseGames(parse, twoGames);
  assert.equal(games.length, 2);
  assert.equal(games[1].tags.Event, "Second");
  assert.deepEqual(failures, []);
});

// Real-world bug report: a 155-game book export had one single game with a
// genuinely unbalanced parenthesis (a variation opened with "(" and never
// closed before the game ends) — an authoring defect in the source file
// that can't be safely auto-corrected (there's no reliable way to guess
// where the missing ")" belongs). Before this fix, @mliebelt/pgn-parser
// parses "games" as a single grammar pass over the whole file, so one
// malformed game took down all 155. parseGames now parses each game
// independently so one bad game doesn't sink the rest of the library.
test("parseGames isolates a single malformed game instead of failing the whole batch", () => {
  const unbalanced = `[Event "Broken"]\n\n1. e4 e5 2. Nf3 (2. Bc4 *`; // "(" never closed
  const threeGames = `${RUY_LOPEZ_PGN}\n\n${unbalanced}\n\n[Event "Third"]\n1. d4 d5 *`;

  const { games, failures } = parseGames(parse, threeGames);

  assert.equal(games.length, 2, "the two well-formed games still load");
  assert.deepEqual(games.map((g) => g.tags.Event), ["Club Training", "Third"]);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].index, 1);
  assert.match(failures[0].message, /Expected|expected/);
});

// ---- replaceGameInPgnText (persisting a Lock-PGN-off deviation back into --
// its correct slot within a multi-game library entry's raw text) ----------

test("replaceGameInPgnText swaps out a single-game file's only chunk entirely", () => {
  const result = replaceGameInPgnText(RUY_LOPEZ_PGN, 0, '[Event "New"]\n\n1. d4 *');
  const { games } = parseGames(parse, result);
  assert.equal(games.length, 1);
  assert.equal(games[0].tags.Event, "New");
});

test("replaceGameInPgnText replaces only the targeted game, leaving the other games' text untouched", () => {
  const threeGames = [
    RUY_LOPEZ_PGN,
    '[Event "Second"]\n\n1. d4 d5 *',
    '[Event "Third"]\n\n1. c4 c5 *',
  ].join("\n\n");

  const result = replaceGameInPgnText(threeGames, 1, '[Event "Second — edited"]\n\n1. d4 d5 2. c4 *');
  const { games, failures } = parseGames(parse, result);

  assert.deepEqual(failures, []);
  assert.equal(games.length, 3, "still three games — none dropped or merged");
  assert.equal(games[0].tags.Event, "Club Training", "game 0 (Ruy Lopez) is untouched");
  assert.equal(games[1].tags.Event, "Second — edited", "game 1 got the new content");
  assert.equal(games[1].moves.length, 3, "game 1's new move (2.c4) is present");
  assert.equal(games[2].tags.Event, "Third", "game 2 is untouched");
});

test("replaceGameInPgnText throws on an out-of-range index instead of silently corrupting the file", () => {
  assert.throws(() => replaceGameInPgnText(RUY_LOPEZ_PGN, 1, "anything"), RangeError);
  assert.throws(() => replaceGameInPgnText(RUY_LOPEZ_PGN, -1, "anything"), RangeError);
});

// Real-world bug report: a book-sourced PGN (copy/OCR'd from a Russian-language
// source) had a handful of Cyrillic look-alike characters standing in for
// Latin ones inside actual move text — visually identical, but @mliebelt/
// pgn-parser's strict SAN grammar (and chess.js's own move parser) reject
// them outright. Cyrillic а/е/о/р/с/х/у and А/В/Е/К/М/Н/О/Р/С/Т/У/Х are
// confusable with Latin a/e/o/p/c/x/y and A/B/E/K/M/H/O/P/C/T/Y/X.
test("sanitizeCyrillicHomoglyphs replaces confusable Cyrillic letters with their Latin look-alikes", () => {
  // "Qхb4" — Cyrillic х (U+0445) standing in for Latin x, as found in
  // the reported file.
  const withHomoglyph = "2. Qхb4 Rb8";
  assert.equal(sanitizeCyrillicHomoglyphs(withHomoglyph), "2. Qxb4 Rb8");
});

test("sanitizeCyrillicHomoglyphs leaves ordinary ASCII PGN text untouched", () => {
  assert.equal(sanitizeCyrillicHomoglyphs(RUY_LOPEZ_PGN), RUY_LOPEZ_PGN);
});

test("parseGame tolerates a Cyrillic homoglyph inside a move instead of throwing", () => {
  const pgnWithHomoglyph = `[Event "Test"]
[White "A"]
[Black "B"]
[Result "*"]

1. e4 d5 2. eхd5 *`;

  const game = parseGame(parse, pgnWithHomoglyph);
  assert.equal(game.moves[2].notation.notation, "exd5"); // [e4, d5, exd5]
});

// Same real-world file also used superscript-digit evaluation symbols (²/³)
// as informal shorthand for "slight edge to White/Black", directly attached
// to a move with no separating space (e.g. "17.h4² Nd7"). The grammar
// doesn't recognize ²/³ but does recognize the standard NAG glyphs ±/∓ for
// exactly this meaning, so normalize to those rather than dropping the
// annotation entirely.
test("normalizeEvaluationSymbols maps superscript ²/³ to the grammar's own accepted ±/∓ glyphs", () => {
  assert.equal(normalizeEvaluationSymbols("17.h4² Nd7"), "17.h4± Nd7");
  assert.equal(normalizeEvaluationSymbols("20...Bc5³"), "20...Bc5∓");
});

test("normalizeEvaluationSymbols leaves ordinary ASCII PGN text untouched", () => {
  assert.equal(normalizeEvaluationSymbols(RUY_LOPEZ_PGN), RUY_LOPEZ_PGN);
});

test("sanitizePgnText composes Cyrillic-homoglyph and evaluation-symbol normalization", () => {
  const messy = "2. Qхb4² Rb8";
  assert.equal(sanitizePgnText(messy), "2. Qxb4± Rb8");
});

test("parseGame tolerates a superscript evaluation symbol glued directly to a move", () => {
  const pgnWithGluedSymbol = `[Event "Test"]
[Result "*"]

1. e4² e5 *`;

  const game = parseGame(parse, pgnWithGluedSymbol);
  assert.equal(game.moves[0].notation.notation, "e4");
  assert.deepEqual(game.moves[0].nag, ["$16"]); // ± normalizes to NAG $16
});

// Same real-world file also had a few other stray symbols glued directly to
// moves (e.g. "Qxc5µ" — a micro sign, U+00B5) that aren't Cyrillic
// homoglyphs and don't map to any recognizable NAG glyph either — most
// likely leftover font-mapping noise from however the book's PGN was
// generated. Rather than growing an ever-longer per-character map for each
// new garbage symbol that turns up, strip anything the grammar doesn't
// accept, but ONLY outside `{...}` comments and `"..."` header strings —
// both of which the grammar already treats as opaque text (confirmed:
// Cyrillic/accented prose inside either survives untouched today), so this
// must never touch genuine comment prose or header values.
test("stripUnrecognizedMoveGlyphs removes a stray unrecognized symbol glued to a move", () => {
  assert.equal(stripUnrecognizedMoveGlyphs("25.Bxc5 Bxc4 26.Bxc4 Qxc5µ)"), "25.Bxc5 Bxc4 26.Bxc4 Qxc5)");
});

test("stripUnrecognizedMoveGlyphs never touches text inside a comment", () => {
  const withComment = "12.Be2 {Ünïcödé prose — the µ sign, ² and ³ can appear here freely.} Qd7";
  assert.equal(stripUnrecognizedMoveGlyphs(withComment), withComment);
});

test("stripUnrecognizedMoveGlyphs never touches text inside a quoted header value", () => {
  const withHeader = '[Black "Stefan Кuipers µ 2440"]\n\n1. e4 *';
  assert.equal(stripUnrecognizedMoveGlyphs(withHeader), withHeader);
});

test("stripUnrecognizedMoveGlyphs leaves the grammar's own accepted glyphs alone outside comments", () => {
  const withNag = "17.h4± Nd7";
  assert.equal(stripUnrecognizedMoveGlyphs(withNag), withNag);
});

test("sanitizePgnText composes all three normalization passes", () => {
  const messy = '[Black "Кuipers"]\n\n2. Qхb4² Qxc5µ Rb8';
  // Header "Кuipers" -> "Kuipers": the Cyrillic-homoglyph pass runs globally
  // (translation, not deletion, so it's safe everywhere including headers —
  // see sanitizeCyrillicHomoglyphs above). Only the strip-unrecognized pass
  // is scoped to skip headers/comments, since it deletes rather than
  // translates.
  assert.equal(sanitizePgnText(messy), '[Black "Kuipers"]\n\n2. Qxb4± Qxc5 Rb8');
});

// Real-world bug report: a puzzle-exercise PGN writes its answer entirely
// inside parentheses with no real move preceding them - e.g.
// "{Aanval op gepend stuk!} ( 1. ... Rc8 )" - instead of a normal mainline.
// This isn't valid PGN (a "(...)" variation needs a preceding mainline move
// to branch from) and the grammar rejects it outright, but the intent is
// unambiguous: the bracketed line *is* the answer. Promote it by stripping
// that specific matched pair of parens - the ones wrapping the *entire*
// movetext with no move before them - leaving any other, legitimately
// nested parens (real sidelines to a real move) untouched.
// Exact trailing whitespace where a stripped paren used to be isn't the
// behavior under test (the grammar doesn't care) - trim it per line so the
// assertion stays focused on "parens gone, content preserved".
function trimTrailingSpaces(text) {
  return text.replace(/ +$/gm, "");
}

test("promoteLeadingBracketedLine strips parens wrapping the entire movetext", () => {
  const pgn = `[Event "Test"]
[Result "*"]

{Aanval op gepend stuk!} ( 1. ... Rc8 )
0-1`;
  assert.equal(
    trimTrailingSpaces(promoteLeadingBracketedLine(pgn)),
    `[Event "Test"]
[Result "*"]

{Aanval op gepend stuk!}  1. ... Rc8
0-1`
  );
});

test("promoteLeadingBracketedLine leaves normal movetext (no leading parens) untouched", () => {
  assert.equal(promoteLeadingBracketedLine(RUY_LOPEZ_PGN), RUY_LOPEZ_PGN);
});

test("promoteLeadingBracketedLine only strips the outer pair, keeping any nesting inside intact", () => {
  const pgn = `[Event "Test"]
[Result "*"]

( 1. e4 (1. d4) e5 )
*`;
  assert.equal(
    trimTrailingSpaces(promoteLeadingBracketedLine(pgn)),
    `[Event "Test"]
[Result "*"]

 1. e4 (1. d4) e5
*`
  );
});

test("promoteLeadingBracketedLine leaves an unbalanced leading paren alone rather than guessing", () => {
  const pgn = `[Event "Test"]
[Result "*"]

( 1. e4 e5
*`;
  assert.equal(promoteLeadingBracketedLine(pgn), pgn);
});

test("parseGame promotes and parses a whole real-world puzzle-answer game end to end", () => {
  const pgn = `[Event "Aanval op gepend stuk."]
[Result "0-1"]
[SetUp "1"]
[FEN "4rbk1/1p4p1/p3qpnp/P3p3/1PN1P3/7P/Q1PB1PP1/5RK1 b - - 0 1"]

{Aanval op gepend stuk!} ( 1. ... Rc8 )
0-1`;
  const game = parseGame(parse, pgn);
  assert.equal(game.moves.length, 1);
  assert.equal(game.moves[0].notation.notation, "Rc8");

  const tree = buildGameTree(Chess, game);
  assert.equal(tree.rootFen, "4rbk1/1p4p1/p3qpnp/P3p3/1PN1P3/7P/Q1PB1PP1/5RK1 b - - 0 1");
  assert.equal(tree.mainLine[0].san, "Rc8");
});

test("buildGameTree replays a move that arrived with a Cyrillic homoglyph in it", () => {
  const pgnWithHomoglyph = `[Event "Test"]
[White "A"]
[Black "B"]
[Result "*"]

1. e4 d5 2. eхd5 *`;

  const tree = buildGameTree(Chess, parseGame(parse, pgnWithHomoglyph));
  assert.equal(tree.mainLine[2].san, "exd5"); // [e4, d5, exd5]
});

test("buildGameTree replays the mainline through chess.js and records the resulting FEN", () => {
  const tree = buildTree();
  assert.equal(tree.tags.Event, "Club Training");
  assert.equal(tree.mainLine.length, 10);
  assert.equal(tree.mainLine[0].san, "e4");

  const chess = new Chess();
  chess.move("e4");
  assert.equal(tree.mainLine[0].fen, chess.fen());
});

// Real-world bug report: the same book export includes tactics-exercise
// entries that start from a mid-game diagram (a `[FEN "..."]` header tag)
// rather than move 1 of a full game — a normal, legitimate PGN feature
// chess.js supports directly (`new Chess(fen)`), but buildGameTree always
// started from the standard position, so every one of these entries failed
// with a spurious "illegal move" (the puzzle's first move genuinely isn't
// legal from the *standard* start position — it was never meant to be).
test("buildGameTree starts from a [FEN] tag's position when present, instead of assuming a new game", () => {
  const puzzlePgn = `[Event "Exercise position"]
[White "Exercise position"]
[Black "Black to move"]
[Result "*"]
[FEN "5rk1/5ppp/3Q4/4p1P1/1p2P3/1p6/qP5P/2KR3R b - - 0 1"]

1... Qa8 *`;
  const parsed = parseGame(parse, puzzlePgn);
  const tree = buildGameTree(Chess, parsed);

  assert.equal(tree.rootFen, "5rk1/5ppp/3Q4/4p1P1/1p2P3/1p6/qP5P/2KR3R b - - 0 1");
  assert.equal(tree.mainLine[0].san, "Qa8");
});

test("buildGameTree still defaults to the standard starting position when no [FEN] tag is present", () => {
  const tree = buildTree();
  assert.equal(tree.rootFen, new Chess().fen());
});

// Real-world bug report: a book export includes entries that are entirely
// prose - a preface "game" with zero moves, just a long pre-move comment
// (@mliebelt/pgn-parser puts this in `gameComment`, not on any move, since
// there is no move to attach it to). Before this fix, buildGameTree
// discarded gameComment entirely, so these entries showed "No note for
// this move" with the actual text nowhere to be found.
test("buildGameTree captures a pre-move gameComment for games with zero moves", () => {
  const prefacePgn = `[Event "Preface"]
[White "Preface"]
[Black "Sergei Tiviakov"]
[Result "*"]

{How was the idea of this book born?} {More text.} *`;
  const tree = buildGameTree(Chess, parseGame(parse, prefacePgn));
  assert.equal(tree.mainLine.length, 0);
  assert.equal(tree.gameComment, "How was the idea of this book born? More text.");
});

test("buildGameTree also captures a pre-move-1 gameComment on a game that does have moves", () => {
  const introPgn = `[Event "Test"]
[Result "*"]

{Intro text before move 1.} 1. e4 e5 *`;
  const tree = buildGameTree(Chess, parseGame(parse, introPgn));
  assert.equal(tree.gameComment, "Intro text before move 1.");
});

test("buildGameTree's gameComment is null when there is no pre-move comment", () => {
  const tree = buildTree();
  assert.equal(tree.gameComment, null);
});

test("mainline move paths are single-element and pathKey-addressable", () => {
  const tree = buildTree();
  assert.deepEqual(tree.mainLine[0].path, [0]);
  assert.equal(tree.mainLine[0].pathKey, "0");
  assert.equal(tree.nodesByPath.get("0"), tree.mainLine[0]);
});

test("a top-level sideline is attached to the move it replaces, with a nested path", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4]; // 3. Bb5
  assert.equal(bb5.san, "Bb5");
  const aSix = tree.mainLine[5]; // 3... a6 (the mainline continuation)
  assert.equal(aSix.san, "a6");
  assert.equal(aSix.variations.length, 1, "3...a6 has the Berlin as a sideline");

  const berlin = aSix.variations[0];
  assert.equal(berlin[0].san, "Nf6");
  assert.equal(berlin[0].commentAfter, "The Berlin Defence.");
  assert.deepEqual(berlin[0].path, [5, "v0", 0]);
  assert.equal(pathKey(berlin[0].path), "5.v0.0");
});

test("a variation nested inside a variation gets a doubly-nested path and depth 2", () => {
  const tree = buildTree();
  const berlin = tree.mainLine[5].variations[0]; // Nf6, O-O, Nxe4, d4, Nd6
  const nxe4 = berlin[2]; // 4... Nxe4
  assert.equal(nxe4.san, "Nxe4");
  assert.equal(nxe4.variations.length, 1, "4...Nxe4 has the Be7 alternative nested under it");

  const be7Line = nxe4.variations[0];
  assert.equal(be7Line[0].san, "Be7");
  assert.equal(be7Line[0].commentAfter, "A quieter Berlin move order.");
  assert.equal(be7Line[0].variationDepth, 2);
  assert.deepEqual(be7Line[0].path, [5, "v0", 2, "v0", 0]);
});

test("click-to-jump reaches the exact position at any nesting depth (ticket 0005)", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  const be7Line = tree.mainLine[5].variations[0][2].variations[0];

  cursor.jumpTo(be7Line[0].path);
  assert.equal(cursor.getCurrentNode().san, "Be7");

  const chess = new Chess();
  chess.move("e4"); chess.move("e5"); chess.move("Nf3"); chess.move("Nc6");
  chess.move("Bb5"); chess.move("Nf6"); chess.move("O-O"); chess.move("Be7");
  assert.equal(cursor.getCurrentFen(), chess.fen());
});

test("jumpTo an unknown path throws rather than silently landing somewhere wrong", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  assert.throws(() => cursor.jumpTo([99, "v0", 0]));
});

test("%cal/%csl annotations are parsed into cm-chessboard-shaped arrows/markers", () => {
  const tree = buildTree();
  const d4Move = tree.mainLine[5].variations[0][3]; // 5. d4 inside the Berlin
  assert.equal(d4Move.san, "d4");
  assert.deepEqual(d4Move.arrows, [
    { color: "success", from: "d4", to: "e5" },
    { color: "danger", from: "b5", to: "c6" },
  ]);
  assert.deepEqual(d4Move.markers, [{ color: "success", square: "e4" }]);
});

test("comments (before/after a move) are exposed as commentBefore/commentAfter", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4];
  assert.equal(bb5.commentAfter, "The Ruy Lopez.");
});

test("isCollapsedByDefault: mainline moves are never collapsed", () => {
  const tree = buildTree();
  tree.mainLine.forEach((node) => assert.equal(isCollapsedByDefault(node), false));
});

test("isCollapsedByDefault: first 2 plies of a sideline stay expanded, the rest collapse", () => {
  const tree = buildTree();
  const berlin = tree.mainLine[5].variations[0]; // Nf6, O-O, Nxe4, d4, Nd6
  assert.equal(isCollapsedByDefault(berlin[0]), false); // ply 1: Nf6
  assert.equal(isCollapsedByDefault(berlin[1]), false); // ply 2: O-O
  assert.equal(isCollapsedByDefault(berlin[2]), true); // ply 3: Nxe4 — collapses by default
  assert.equal(isCollapsedByDefault(berlin[3]), true); // ply 4: d4 — still collapsed
});

test("cursor.stepForward walks the mainline one ply at a time from the start", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  assert.equal(cursor.getCurrentNode(), null); // start position
  assert.equal(cursor.stepForward().san, "e4");
  assert.equal(cursor.stepForward().san, "e5");
});

test("cursor.stepBackward from a sideline's first move returns to the branch point, not the start", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  const berlin = tree.mainLine[5].variations[0];
  cursor.jumpTo(berlin[0].path); // 3...Nf6 (Berlin)
  const back = cursor.stepBackward();
  // The Berlin replaces 3...a6, which itself follows 3.Bb5 — stepping back
  // from the sideline's first move must land on 3.Bb5, not on the game start.
  assert.equal(back.san, "Bb5");
});

test("cursor.stepBackward from the mainline's first move returns to the start (null node)", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  cursor.jumpTo([0]);
  assert.equal(cursor.stepBackward(), null);
  assert.equal(cursor.getCurrentPathKey(), "start");
});

test("cursor.stepForward inside a sideline continues that sideline, not the mainline", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  const berlin = tree.mainLine[5].variations[0];
  cursor.jumpTo(berlin[0].path); // 3...Nf6
  assert.equal(cursor.stepForward().san, "O-O");
});

test("ROOT_PATH maps to the 'start' pathKey", () => {
  assert.equal(pathKey(ROOT_PATH), "start");
});

test("continuationsFrom the start position offers only the mainline's first move when there's no sideline there", () => {
  const tree = buildTree();
  const options = continuationsFrom(null, tree.mainLine);
  assert.deepEqual(options.map((n) => n.san), ["e4"]);
});

test("continuationsFrom a branch point offers the mainline continuation plus every attached sideline", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4]; // 3. Bb5
  const options = continuationsFrom(bb5, tree.mainLine);
  // 3...a6 is the mainline reply; 3...Nf6 (Berlin) is the attached sideline.
  assert.deepEqual(options.map((n) => n.san), ["a6", "Nf6"]);
});

test("continuationsFrom the end of a line (no more moves) is empty", () => {
  const tree = buildTree();
  const last = tree.mainLine[tree.mainLine.length - 1];
  assert.deepEqual(continuationsFrom(last, tree.mainLine), []);
});

test("findContinuationBySan matches a board move against the loaded tree, mainline or sideline", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4];
  assert.equal(findContinuationBySan(bb5, tree.mainLine, "Nf6").commentAfter, "The Berlin Defence.");
  assert.equal(findContinuationBySan(bb5, tree.mainLine, "a6").san, "a6");
});

test("findContinuationBySan returns null for a move that deviates from the loaded tree entirely", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4];
  assert.equal(findContinuationBySan(bb5, tree.mainLine, "Qh5"), null);
});

test("moveNumber/turn are derived from the FEN, correct even for pgn-parser's null black moveNumber", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4]; // 3.Bb5
  assert.equal(bb5.turn, "w");
  assert.equal(bb5.moveNumber, 3);
  const aSix = tree.mainLine[5]; // 3...a6
  assert.equal(aSix.turn, "b");
  assert.equal(aSix.moveNumber, 3);
});

test("from/to squares are recorded on every node (needed for last-move highlighting)", () => {
  const tree = buildTree();
  assert.equal(tree.mainLine[0].from, "e2");
  assert.equal(tree.mainLine[0].to, "e4");
});

test("formatMoveLabel matches the prototype's notation exactly: '8.c3' / '8...d6', no space", () => {
  const tree = buildTree();
  assert.equal(formatMoveLabel(tree.mainLine[4]), "3.Bb5");
  assert.equal(formatMoveLabel(tree.mainLine[5]), "3...a6");
  assert.equal(formatMoveLabel(null), null);
});

// Standard chess-notation convention (the requester's own report): a black
// move only needs the "N..." ellipsis when something separates it from its
// own white move in the rendered sequence — a comment, a sideline entry
// point, a "show more" resume point. Immediately after its own white move,
// in the same rendered line, plain SAN reads correctly on its own: "1.d4
// Nf6", not "1.d4 1...Nf6".
test("formatSequentialMoveLabel: white always gets 'N.san', regardless of what precedes it", () => {
  const tree = buildTree();
  assert.equal(formatSequentialMoveLabel(tree.mainLine[4], tree.mainLine[3]), "3.Bb5");
  assert.equal(formatSequentialMoveLabel(tree.mainLine[0], null), "1.e4");
});

test("formatSequentialMoveLabel: black omits the ellipsis right after its own white move", () => {
  const tree = buildTree();
  // mainLine[4] = 3.Bb5, mainLine[5] = 3...a6, consecutive in the same line.
  assert.equal(formatSequentialMoveLabel(tree.mainLine[5], tree.mainLine[4]), "a6");
});

test("formatSequentialMoveLabel: black keeps the ellipsis at the start of a rendered segment (no previous node)", () => {
  const tree = buildTree();
  const berlin = tree.mainLine[5].variations[0]; // the 3...Nf6 sideline
  assert.equal(formatSequentialMoveLabel(berlin[0], null), "3...Nf6");
});

test("formatSequentialMoveLabel: black keeps the ellipsis when the previous node isn't its own white move", () => {
  const tree = buildTree();
  // Contrived: a black move whose "previous" is another black move (e.g.
  // resumed after a collapse-and-expand at the wrong parity, or simply a
  // caller passing the wrong neighbor) must not be misread as adjacent.
  assert.equal(formatSequentialMoveLabel(tree.mainLine[5], tree.mainLine[5]), "3...a6");
});

// ---- addMove ("Lock PGN" off: free play grows the tree) -------------------

test("addMove extends a line that currently ends at the cursor (no existing continuation)", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  const last = tree.mainLine[tree.mainLine.length - 1]; // 5...Be7, the end of the loaded line
  assert.equal(continuationsFrom(last, tree.mainLine).length, 0, "sanity: nothing recorded past this point");

  const moveResult = playMoveResult(last.fen, "d3");
  const newNode = addMove(tree, last, moveResult);

  assert.equal(newNode.san, "d3");
  assert.deepEqual(newNode.path, [10]);
  assert.equal(newNode.pathKey, "10");
  assert.equal(newNode.indexInLine, 10);
  assert.equal(newNode.lineNodes, last.lineNodes, "extends the same line array the cursor was on");
  assert.equal(tree.mainLine[10], newNode, "mainLine itself grew");
  assert.equal(tree.nodesByPath.get("10"), newNode, "addressable like any other node");
  assert.equal(newNode.entryPointKey, last.entryPointKey);
});

test("addMove from the very start (no moves loaded yet) appends the tree's first move", () => {
  const parsed = parseGame(parse, `[Event "Empty"]\n\n*`);
  const tree = buildGameTree(Chess, parsed);
  assert.equal(tree.mainLine.length, 0);

  const moveResult = playMoveResult(tree.rootFen, "e4");
  const newNode = addMove(tree, null, moveResult);

  assert.deepEqual(newNode.path, [0]);
  assert.equal(newNode.entryPointKey, "start");
  assert.equal(tree.mainLine[0], newNode);
});

test("addMove creates a new sideline when the cursor's position already has a different recorded continuation", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4]; // 3.Bb5 — already has "a6" (mainline) and "Nf6" (Berlin sideline)
  const aSix = tree.mainLine[5];
  assert.equal(aSix.variations.length, 1, "sanity: one sideline (the Berlin) already attached");

  const moveResult = playMoveResult(bb5.fen, "d6"); // a third, never-before-seen reply
  const newNode = addMove(tree, bb5, moveResult);

  assert.equal(aSix.variations.length, 2, "the new reply is attached as a second sideline off 3...a6");
  assert.equal(aSix.variations[1][0], newNode);
  assert.equal(newNode.san, "d6");
  assert.deepEqual(newNode.path, [5, "v1", 0]);
  assert.equal(newNode.pathKey, "5.v1.0");
  assert.equal(newNode.entryPointKey, bb5.pathKey, "stepping back from it returns to 3.Bb5, same as the Berlin does");
  assert.equal(tree.nodesByPath.get("5.v1.0"), newNode);
});

test("addMove creates a new sideline off the mainline's very first move when played from the start position", () => {
  const tree = buildTree();
  assert.equal(tree.mainLine[0].variations.length, 0, "sanity: no sideline recorded on 1.e4 yet");

  const moveResult = playMoveResult(tree.rootFen, "d4"); // deviates from 1.e4 itself
  const newNode = addMove(tree, null, moveResult);

  assert.equal(tree.mainLine[0].variations.length, 1);
  assert.equal(tree.mainLine[0].variations[0][0], newNode);
  assert.deepEqual(newNode.path, [0, "v0", 0]);
  assert.equal(newNode.entryPointKey, "start");
});

test("addMove: the newly added node is navigable afterward via the cursor, like any other node", () => {
  const tree = buildTree();
  const cursor = createCursor(tree);
  const bb5 = tree.mainLine[4];
  const moveResult = playMoveResult(bb5.fen, "d6");
  const newNode = addMove(tree, bb5, moveResult);

  cursor.jumpTo(newNode.path);
  assert.equal(cursor.getCurrentNode(), newNode);
  assert.equal(cursor.getCurrentFen(), moveResult.fen);
  const back = cursor.stepBackward();
  assert.equal(back, bb5, "stepping back from the newly-added sideline returns to the branch point");
});

test("addMove: a continuation added while unlocked is then found by findContinuationBySan (Lock PGN back on sees it)", () => {
  const tree = buildTree();
  const bb5 = tree.mainLine[4];
  const moveResult = playMoveResult(bb5.fen, "d6");
  addMove(tree, bb5, moveResult);

  const match = findContinuationBySan(bb5, tree.mainLine, "d6");
  assert.ok(match, "the move added while Lock PGN was off is now a legitimate tree continuation");
  assert.equal(match.san, "d6");
});

// ---- serializeGameTree (persisting a grown tree back to PGN text) --------

test("serializeGameTree round-trips the fixture unchanged: comments, %cal/%csl, and nested variations survive re-parsing", () => {
  const tree = buildTree();
  const pgnText = serializeGameTree(tree);

  const reparsed = buildGameTree(Chess, parseGame(parse, pgnText));

  function plain(nodes) {
    return nodes.map((n) => ({
      san: n.san,
      commentBefore: n.commentBefore,
      commentAfter: n.commentAfter,
      arrows: n.arrows,
      markers: n.markers,
      variations: n.variations.map(plain),
    }));
  }

  assert.deepEqual(plain(reparsed.mainLine), plain(tree.mainLine));
  assert.equal(reparsed.tags.Event, tree.tags.Event);
});

test("serializeGameTree includes a move added via addMove, so it survives a reload", () => {
  const tree = buildTree();
  const last = tree.mainLine[tree.mainLine.length - 1];
  const moveResult = playMoveResult(last.fen, "d3");
  addMove(tree, last, moveResult);

  const pgnText = serializeGameTree(tree);
  const reparsed = buildGameTree(Chess, parseGame(parse, pgnText));

  assert.equal(reparsed.mainLine.length, 11);
  assert.equal(reparsed.mainLine[10].san, "d3");
});

test("move annotations (!, ?, !?, NAGs) are imported, shown, and round-tripped", () => {
  const tree = buildGameTree(Chess, parseGame(parse, "1. e4! e5?? 2. Nf3 $1 $14 *"));
  const [e4, e5, nf3] = tree.mainLine;
  assert.equal(formatMoveLabel(e4), "1.e4!");
  assert.equal(formatMoveLabel(e5), "1...e5??");
  assert.equal(formatMoveLabel(nf3), "2.Nf3!⩲");
  assert.match(serializeGameTree(tree), /e4 \$1 e5 \$4 Nf3 \$1 \$14/);
});

test("ChessBase's [#] diagram marker is hidden in displayed comments", () => {
  assert.equal(formatCommentForDisplay("Key position. [#] White is better."), "Key position. White is better.");
  assert.equal(formatCommentForDisplay("[#]"), "");
  assert.equal(formatCommentForDisplay(null), "");
});

test("parseDiagramMarker recognises [#], leading # and #[caption]", () => {
  assert.deepEqual(parseDiagramMarker("x [#] y"), { caption: "" });
  assert.deepEqual(parseDiagramMarker("#[The Petroff]This is"), { caption: "The Petroff" });
  assert.deepEqual(parseDiagramMarker("# text"), { caption: "" });
  assert.equal(parseDiagramMarker("plain # in the middle"), null);
});

test("formatCommentForDisplay drops leading # and caption marker", () => {
  assert.equal(formatCommentForDisplay("#[The Petroff]This is solid."), "This is solid.");
});

test("findDiagrams covers after-move, before-move, start comment, and sidelines", () => {
  const tree = buildGameTree(
    Chess,
    parseGame(parse, "{#[Start]} 1. e4 e5 {[#]} 2. Nf3 (2. Bc4 {x [#]}) {# before} 2... Nc6 *")
  );
  const found = findDiagrams(tree);
  assert.deepEqual(
    found.map((d) => [d.pathKey, d.node ? formatMoveLabel(d.node) : null, d.caption]),
    [["start", null, "Start"], ["1", "1...e5", ""], ["2.v0.0", "2.Bc4", ""], ["2", "2.Nf3", ""]]
  );
});

test("a leading #<digit> is mate notation, not a diagram marker", () => {
  assert.equal(parseDiagramMarker("#3 mate in three"), null);
  assert.equal(formatCommentForDisplay("#3 mate in three"), "#3 mate in three");
});

test("findDiagrams reports one button per position and caption", () => {
  const tree = buildGameTree(Chess, parseGame(parse, "1. e4 e5 {[#]} {[#]} 2. Nf3 *"));
  assert.equal(findDiagrams(tree).length, 1);
});

function treeFrom(pgn) {
  return buildGameTree(Chess, parseGame(parse, pgn));
}

test("formatNags: concatenates, ignores unknown codes, tolerates missing nags", () => {
  assert.equal(formatNags({ nags: ["$1", "$14"] }), "!⩲");
  assert.equal(formatNags({ nags: ["$22"] }), "");
  assert.equal(formatNags({}), "");
  assert.equal(formatNags(null), "");
});

test("annotations and diagram markers survive serialize -> reparse", () => {
  const original = treeFrom("{#[Start]} 1. e4! e5 {[#] key} 2. Nf3 $14 (2. Bc4?! {x [#]}) 2... Nc6 *");
  const again = treeFrom(serializeGameTree(original));
  assert.deepEqual(again.mainLine.map((n) => n.nags), original.mainLine.map((n) => n.nags));
  assert.deepEqual(
    findDiagrams(again).map((d) => [d.pathKey, d.caption]),
    findDiagrams(original).map((d) => [d.pathKey, d.caption])
  );
  assert.deepEqual(again.mainLine[2].variations[0][0].nags, ["$6"]);
});

test("addMove gives the new node empty nags and serializes next to annotated moves", () => {
  const tree = treeFrom("1. e4! e5 *");
  const last = tree.mainLine[1];
  const chess = new Chess(last.fen);
  const result = chess.move("Nf3");
  addMove(tree, last, { san: result.san, from: result.from, to: result.to, fenBefore: last.fen, fen: chess.fen() });
  const added = tree.mainLine[2];
  assert.deepEqual(added.nags, []);
  assert.match(serializeGameTree(tree), /e4 \$1 e5 Nf3/);
});

test("a marker in the comment after a sideline's first move points at that move", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4 {#} Nf6) 2... Nc6 *");
  const [d] = findDiagrams(tree);
  assert.equal(d.pathKey, "2.v0.0");
});

test("a sideline's own first move with a before-comment jumps to the branch point", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 ({[#]} 2. Bc4) 2... Nc6 *");
  const found = findDiagrams(tree);
  assert.equal(found.length, 1);
  assert.equal(found[0].pathKey, tree.mainLine[1].pathKey);
});

test("a before-move marker on move 1 points at the start position", () => {
  const found = findDiagrams(treeFrom("1. e4 {[#]} e5 *"));
  assert.ok(found.every((d) => d.pathKey !== undefined));
  const first = findDiagrams(treeFrom("{[#]} 1. e4 *"));
  assert.deepEqual(first.map((d) => [d.pathKey, d.node]), [["start", null]]);
});

test("formatSequentialMoveLabel leaves glyphs to the caller for black-after-white", () => {
  const tree = treeFrom("1. e4! e5? *");
  const [w, b] = tree.mainLine;
  assert.equal(formatSequentialMoveLabel(b, w), "e5");
  assert.equal(formatSequentialMoveLabel(w, null), "1.e4!");
});

test("serializeGameTree keeps the game's opening comment", () => {
  const again = treeFrom(serializeGameTree(treeFrom("{Intro text} 1. e4 *")));
  assert.equal(again.gameComment, "Intro text");
});

// ---- cursor edge cases, error paths, board-move decisions -----------------

test("stepBackward from a sideline's first move returns to the branch point", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 *");
  const cursor = createCursor(tree);
  cursor.jumpToPathKey("2.v0.0"); // 2.Bc4
  const back = cursor.stepBackward();
  assert.equal(back.pathKey, tree.mainLine[1].pathKey); // 1...e5, the move the sideline branches after
  cursor.jumpToPathKey(tree.mainLine[0].pathKey);
  assert.equal(cursor.stepBackward(), null); // 1.e4 -> start
  assert.equal(cursor.getCurrentPathKey(), "start");
  assert.equal(cursor.stepBackward(), null); // already at start
});

test("jumpToPathKey throws on an unknown path and leaves the cursor alone", () => {
  const cursor = createCursor(treeFrom("1. e4 *"));
  assert.throws(() => cursor.jumpToPathKey("9.v3.1"), /Unknown path/);
  assert.equal(cursor.getCurrentPathKey(), "start");
});

test("buildGameTree names the illegal move and where it is", () => {
  assert.throws(() => treeFrom("1. e4 e5 2. Ke4 *"), /Illegal move "Ke4" at path 2/);
});

test("promoteLeadingBracketedLine leaves an unclosed comment untouched", () => {
  const text = '[Event "x"]\n\n{never closed ( 1. e4 )';
  assert.equal(promoteLeadingBracketedLine(text), text);
});

test("formatSequentialMoveLabel and formatMoveLabel return null for no node", () => {
  assert.equal(formatSequentialMoveLabel(null, null), null);
  assert.equal(formatMoveLabel(null), null);
});

test("decideBoardMove: illegal move is rejected", () => {
  const tree = treeFrom("1. e4 e5 *");
  assert.deepEqual(decideBoardMove(Chess, tree, null, true, "e2", "e5"), { action: "reject", reason: "illegal" });
});

test("decideBoardMove: a move already in the tree jumps, locked or not", () => {
  const tree = treeFrom("1. e4 e5 *");
  for (const lock of [true, false]) {
    assert.deepEqual(decideBoardMove(Chess, tree, null, lock, "e2", "e4"), {
      action: "jump",
      pathKey: tree.mainLine[0].pathKey,
    });
  }
});

test("decideBoardMove: a deviating move is rejected when locked, added when unlocked", () => {
  const tree = treeFrom("1. e4 e5 *");
  assert.deepEqual(decideBoardMove(Chess, tree, null, true, "d2", "d4"), { action: "reject", reason: "locked" });
  const decision = decideBoardMove(Chess, tree, null, false, "d2", "d4");
  assert.equal(decision.action, "add");
  assert.equal(decision.moveResult.san, "d4");
  assert.equal(decision.moveResult.fenBefore, tree.rootFen);
  assert.match(decision.moveResult.fen, /^rnbqkbnr\/pppppppp\/8\/8\/3P4/);
  // and the result is exactly what addMove accepts
  const node = addMove(tree, null, decision.moveResult);
  assert.equal(node.san, "d4");
});

test("decideBoardMove: a move matching a sideline jumps into it", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4) 2... Nc6 *");
  const e5 = tree.mainLine[1];
  const decision = decideBoardMove(Chess, tree, e5, true, "f1", "c4");
  assert.deepEqual(decision, { action: "jump", pathKey: "2.v0.0" });
});

test("decideBoardMove from the start of an empty game works", () => {
  const tree = treeFrom("*");
  assert.deepEqual(decideBoardMove(Chess, tree, null, true, "e2", "e4"), { action: "reject", reason: "locked" });
  assert.equal(decideBoardMove(Chess, tree, null, false, "e2", "e4").action, "add");
});

// ---- display + navigation helpers ------------------------------------------
import { displayFor, visibleMoves, stepForKey, entryWithGrownGame, navigate, navState } from "./moveTree.js";

test("displayFor: start position, a move, and no game at all", () => {
  const tree = treeFrom("1. e4! e5 *");
  const cursor = createCursor(tree);
  assert.deepEqual(displayFor(tree, cursor, "STARTFEN"), {
    node: null,
    fen: tree.rootFen,
    lastMove: null,
    moveLabel: null,
  });
  cursor.stepForward();
  const shown = displayFor(tree, cursor, "STARTFEN");
  assert.equal(shown.moveLabel, "1.e4!");
  assert.deepEqual(shown.lastMove, { from: "e2", to: "e4" });
  assert.equal(shown.fen, tree.mainLine[0].fen);
  assert.deepEqual(displayFor(null, null, "STARTFEN"), { node: null, fen: "STARTFEN", lastMove: null, moveLabel: null });
});

test("visibleMoves: a mainline is never folded and each move knows its predecessor", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *");
  const { shown, folded } = visibleMoves(tree.mainLine, false);
  assert.equal(folded, null);
  assert.equal(shown.length, 6);
  assert.equal(shown[0].previousNode, null);
  assert.equal(shown[1].previousNode, tree.mainLine[0]);
});

test("visibleMoves: a sideline folds after its first two plies, unless forced open", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4 Nf6 3. d3 d6 4. c3) 2... Nc6 *");
  const sideline = tree.mainLine[2].variations[0];
  const folded = visibleMoves(sideline, true);
  assert.equal(folded.shown.length, 2);
  assert.equal(folded.folded.length, 3);
  assert.equal(folded.folded[0].san, "d3");
  const open = visibleMoves(sideline, true, true);
  assert.equal(open.folded, null);
  assert.equal(open.shown.length, 5);
});

test("visibleMoves: a short sideline and an empty line", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4) 2... Nc6 *");
  assert.equal(visibleMoves(tree.mainLine[2].variations[0], true).folded, null);
  assert.deepEqual(visibleMoves([], true), { shown: [], folded: null });
});

test("stepForKey: arrows step, other keys do nothing, end of line does not re-render", () => {
  const tree = treeFrom("1. e4 e5 *");
  const cursor = createCursor(tree);
  assert.equal(stepForKey(cursor, "x"), false);
  assert.equal(stepForKey(cursor, "ArrowRight"), true);
  assert.equal(cursor.getCurrentPathKey(), "0");
  assert.equal(stepForKey(cursor, "ArrowRight"), true);
  assert.equal(stepForKey(cursor, "ArrowRight"), false); // already at the last move
  assert.equal(stepForKey(cursor, "ArrowLeft"), true);
  assert.equal(cursor.getCurrentPathKey(), "0");
});

test("entryWithGrownGame rewrites only that game's slot and remembers the selection", () => {
  const text = "[Event \"One\"]\n[Result \"*\"]\n\n1. e4 *\n\n[Event \"Two\"]\n[Result \"*\"]\n\n1. d4 *\n";
  const games = splitPgnGames(text);
  assert.equal(games.length, 2);
  const tree = buildGameTree(Chess, parseGame(parse, games[1]));
  const grown = addMove(tree, tree.mainLine[0], (() => {
    const c = new Chess(tree.mainLine[0].fen);
    const r = c.move("d5");
    return { san: r.san, from: r.from, to: r.to, fenBefore: tree.mainLine[0].fen, fen: c.fen() };
  })());
  assert.equal(grown.san, "d5");
  const entry = { id: "x", name: "n", pgnText: text, selectedGameIndex: 0, createdAt: 1 };
  const updated = entryWithGrownGame(entry, 1, tree, 1);
  assert.equal(updated.selectedGameIndex, 1);
  assert.equal(updated.id, "x");
  const [first, second] = splitPgnGames(updated.pgnText);
  assert.equal(first.trim(), games[0].trim());
  assert.match(second, /d4 d5/);
  assert.equal(entry.pgnText, text); // the input entry is not mutated
});

test("a game after an unreadable one is written back to its own slot, not its neighbour's", () => {
  const broken = '[Event "Broken"]\n\n1. e4 (( *';
  const text = `[Event "One"]\n\n1. e4 *\n\n${broken}\n\n[Event "Three"]\n\n1. d4 *`;
  const { games, slots } = parseGames(parse, text);
  assert.deepEqual(slots, [0, 2]);

  const tree = buildGameTree(Chess, games[1]); // "Three"
  addMove(tree, tree.mainLine[0], playMoveResult(tree.mainLine[0].fen, "d5"));
  const updated = entryWithGrownGame({ id: "x", pgnText: text, selectedGameIndex: 0 }, 1, tree, slots[1]);

  assert.equal(updated.selectedGameIndex, 1); // still counted among the readable games
  const [one, two, three] = splitPgnGames(updated.pgnText).map((g) => g.trim());
  assert.match(one, /"One"[^]*1\. e4/);
  assert.equal(two, broken);
  assert.match(three, /"Three"[^]*d4 d5/);
});

test("cursor.reset returns to the start position", () => {
  const cursor = createCursor(treeFrom("1. e4 e5 *"));
  cursor.stepForward();
  cursor.reset();
  assert.equal(cursor.getCurrentPathKey(), "start");
  assert.equal(cursor.getCurrentNode(), null);
});

test("navigate: first/prev/next/last move the cursor and say whether anything changed", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 Nc6 *");
  const cursor = createCursor(tree);
  assert.equal(navigate(cursor, "first"), false); // already at the start
  assert.equal(navigate(cursor, "prev"), false);
  assert.equal(navigate(cursor, "next"), true);
  assert.equal(navigate(cursor, "last"), true);
  assert.equal(cursor.getCurrentNode().san, "Nc6");
  assert.equal(navigate(cursor, "last"), false); // already at the end
  assert.equal(navigate(cursor, "next"), false);
  assert.equal(navigate(cursor, "prev"), true);
  assert.equal(cursor.getCurrentNode().san, "Nf3");
  assert.equal(navigate(cursor, "first"), true);
  assert.equal(cursor.getCurrentPathKey(), "start");
  assert.equal(navigate(cursor, "bogus"), false);
});

test("navigate 'last' stays within the current sideline", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4 Nf6 3. d3) 2... Nc6 *");
  const cursor = createCursor(tree);
  cursor.jumpToPathKey("2.v0.0"); // 2.Bc4
  navigate(cursor, "last");
  assert.equal(cursor.getCurrentNode().san, "d3");
});

test("navState reflects the start, the middle, and the end of a line; empty games can't move", () => {
  const tree = treeFrom("1. e4 e5 *");
  const cursor = createCursor(tree);
  assert.deepEqual(navState(tree, cursor), { canGoBack: false, canGoForward: true });
  cursor.stepForward();
  assert.deepEqual(navState(tree, cursor), { canGoBack: true, canGoForward: true });
  cursor.stepForward();
  assert.deepEqual(navState(tree, cursor), { canGoBack: true, canGoForward: false });
  const empty = treeFrom("*");
  assert.deepEqual(navState(empty, createCursor(empty)), { canGoBack: false, canGoForward: false });
});

test("Home and End keys jump to the start and end", () => {
  const tree = treeFrom("1. e4 e5 *");
  const cursor = createCursor(tree);
  assert.equal(stepForKey(cursor, "End"), true);
  assert.equal(cursor.getCurrentNode().san, "e5");
  assert.equal(stepForKey(cursor, "Home"), true);
  assert.equal(cursor.getCurrentPathKey(), "start");
});

test("visibleMoves: after a sideline, black's move loses its predecessor so it gets the ellipsis", () => {
  const tree = treeFrom("1. e4 e5 2. Nf3 (2. Bc4) 2... Nc6 3. Bb5 *");
  const { shown } = visibleMoves(tree.mainLine, false);
  const nf3 = shown[2];
  const nc6 = shown[3];
  assert.equal(nf3.node.san, "Nf3");
  assert.equal(nc6.previousNode, null); // Nf3 has a sideline
  assert.equal(formatSequentialMoveLabel(nc6.node, nc6.previousNode), "2...Nc6");
  assert.equal(shown[4].previousNode, nc6.node); // plain continuation keeps it
  assert.equal(formatSequentialMoveLabel(shown[2].node, shown[2].previousNode), "2.Nf3");
});

// ---- deleteFromMove (variations panel: remove a move and what follows) ----

import { deleteFromMove } from "./moveTree.js";

const reparse = (tree) => buildGameTree(Chess, parseGame(parse, serializeGameTree(tree)));
const sortedKeys = (tree) => [...tree.nodesByPath.keys()].sort();

test("deleteFromMove on a sideline's first move removes the whole sideline and returns the branch position", () => {
  const tree = buildTree();
  const a6 = tree.mainLine[5];

  const backTo = deleteFromMove(tree, a6.variations[0][0]);

  assert.equal(backTo, "4"); // 3.Bb5, where the Berlin branched off
  assert.equal(a6.variations.length, 0);
  assert.equal(tree.mainLine.length, 10);
  assert.doesNotMatch(serializeGameTree(tree), /Berlin|Nxe4/);
  assert.deepEqual(sortedKeys(tree), sortedKeys(reparse(tree)));
});

test("deleteFromMove halfway a line removes that move and everything after it, keeping the moves before", () => {
  const tree = buildTree();
  const berlin = tree.mainLine[5].variations[0];

  const backTo = deleteFromMove(tree, berlin[2]); // 4...Nxe4, with 4...Be7 attached

  assert.equal(backTo, "5.v0.1");
  assert.deepEqual(berlin.map((n) => n.san), ["Nf6", "O-O"]);
  assert.deepEqual(sortedKeys(tree), sortedKeys(reparse(tree)));
});

test("deleteFromMove renumbers the sidelines after the removed one, so a later addMove cannot collide", () => {
  const tree = buildGameTree(Chess, parseGame(parse, "1. e4 e5 (1... c5 2. Nf3 (2. c3 d5)) (1... e6 2. d4 (2. d3 d5)) *"));
  const e5 = tree.mainLine[1];

  deleteFromMove(tree, e5.variations[0][0]);
  addMove(tree, tree.mainLine[0], playMoveResult(tree.mainLine[0].fen, "d5"));

  assert.deepEqual(e5.variations.map((line) => line[0].san), ["e6", "d5"]);
  const fresh = reparse(tree);
  assert.deepEqual(sortedKeys(tree), sortedKeys(fresh));
  for (const [key, node] of tree.nodesByPath) {
    assert.equal(node.pathKey, key);
    assert.equal(node.san, fresh.nodesByPath.get(key).san);
    assert.equal(node.entryPointKey, fresh.nodesByPath.get(key).entryPointKey);
  }
});

test("deleteFromMove can remove moves from the main line, even all of them", () => {
  const tree = buildTree();
  assert.equal(deleteFromMove(tree, tree.mainLine[9]), "8");
  assert.equal(tree.mainLine.length, 9);

  assert.equal(deleteFromMove(tree, tree.mainLine[0]), "start");
  assert.equal(tree.nodesByPath.size, 0);
  assert.equal(reparse(tree).mainLine.length, 0);
});
