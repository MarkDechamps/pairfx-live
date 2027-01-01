// app.js — teacher tab wiring. DOM rendering, cm-chessboard setup, and the
// actual Web Storage/BroadcastChannel calls live here; the logic being wired
// together (i18n lookup, library rules, move-tree/cursor, sync protocol) is
// all in the co-located pure modules with their own tests. This file has no
// logic of its own worth unit-testing — see CLAUDE.md.

import { Chess } from "./vendor/chess-js/chess.js";
import { Chessboard, INPUT_EVENT_TYPE, COLOR } from "./vendor/cm-chessboard/src/Chessboard.js";
import {
  RightClickAnnotator,
  ARROW_TYPE,
  MARKER_TYPE,
} from "./vendor/cm-chessboard/src/extensions/right-click-annotator/RightClickAnnotator.js";
import { Markers } from "./vendor/cm-chessboard/src/extensions/markers/Markers.js";

import * as I18n from "./i18n.js";
import * as Lib from "./pgnLibrary.js";
import * as MoveTree from "./moveTree.js";
import * as Sync from "./syncProtocol.js";
import * as Engine from "./engineAnalysis.js";
import * as BoardAnnotations from "./boardAnnotations.js";
import * as View from "./projectorView.js";
import { getAllLibraryEntries, putLibraryEntry, deleteLibraryEntry } from "./idbLibraryStore.js";

const ASSETS_URL = "vendor/cm-chessboard/assets/";
const LANG_STORAGE_KEY = "chess-classroom:lang";
const LAST_ENTRY_STORAGE_KEY = "chess-classroom:lastEntryId";
// "Lock PGN" is a teacher-only input preference (it never reaches the
// projector — see CLAUDE.md), so it's a plain localStorage key read/written
// directly here, the same way LANG_STORAGE_KEY/LAST_ENTRY_STORAGE_KEY are —
// not routed through syncProtocol.js's overlay-prefs machinery, which exists
// specifically to broadcast a *projector-facing* preference (ticket 0003).
const LOCK_PGN_STORAGE_KEY = "chess-classroom:lockPgn";
const ENGINE_WORKER_URL = "vendor/stockfish/stockfish-18-lite-single.js";
const ENGINE_STARTUP_TIMEOUT_MS = 15000;
// Teacher-only preference (Lines/Depth/Hash/arrows), kept like LOCK_PGN above.
const ENGINE_SETTINGS_STORAGE_KEY = "chess-classroom:engineSettings";
// One type object per engine line rank. Distinct from RightClickAnnotator's
// ARROW_TYPE so the teacher's own annotations (which ARE synced) and the
// engine's suggestions (which must never be) can be told apart by reference.
const ENGINE_ARROW_TYPES = [1, 2, 3, 4, 5].map((rank) => ({ class: `arrow-engine-${rank}` }));
const LAST_MOVE_MARKER_TYPE = { class: "marker-last-move", slice: "markerSquare" };

// cm-chessboard's RightClickAnnotator draws with its own ARROW_TYPE/
// MARKER_TYPE class-name objects; the sync protocol only ever carries plain
// "success"/"info"/"danger"/"warning" strings (matching moveTree.js's %cal
// color mapping), so these two small codecs translate between the two at
// the DOM boundary (boardAnnotations.js).
// Must be the *exact same* objects RightClickAnnotator draws with, not
// merely identically-shaped look-alikes - cm-chessboard's Arrows/Markers
// extensions identify a type by object reference (Arrow.matches()/
// Marker.matches() use `!==`), not by the class string inside it. This used
// to be two separate literal objects with the same .class strings; the
// moment an annotation survived one render() cycle (Keep checked for at
// least one move), applyAnnotationsToBoard re-added it typed with these
// local objects instead of RightClickAnnotator's own ARROW_TYPE/MARKER_TYPE
// - from then on RightClickAnnotator.removeOwnArrows()/removeOwnMarkers()
// (used by both the clear-annotations button and "clear on move") could
// never match it again by reference, so it got stuck on the board
// permanently. Aliasing to the real objects instead of re-declaring them
// keeps every annotation removable through any of the clear paths.
const ARROW_TYPE_BY_COLOR = ARROW_TYPE;
const MARKER_TYPE_BY_COLOR = MARKER_TYPE;

function serializeBoardAnnotations(board) {
  // getAnnotations() returns every arrow and marker on the board, including the
  // teacher-only engine arrows and the last-move highlight - neither is a
  // drawn annotation, so neither may reach state.annotations.
  return BoardAnnotations.annotationsFromBoard(board.getAnnotations(), ENGINE_ARROW_TYPES, [LAST_MOVE_MARKER_TYPE]);
}

function applyAnnotationsToBoard(board, annotations) {
  board.setAnnotations(BoardAnnotations.annotationsForBoard(annotations, ARROW_TYPE_BY_COLOR, MARKER_TYPE_BY_COLOR));
}

// ---- state -----------------------------------------------------------

const state = {
  t: (key) => key,
  entries: [],
  currentEntryId: null,
  // The currently-open entry's raw text, reparsed into one-game-per-index
  // (MoveTree.parseGames), and which of those is loaded on the board —
  // box 2 (the persistent "games in this file" list) renders from this;
  // see CLAUDE.md's judgment call superseding ticket 0006's "one game per
  // library entry" — an entry now stores the whole uploaded file.
  currentEntryGames: [],
  // Each of those games' position in the file, unreadable games included.
  currentEntrySlots: [],
  currentGameIndex: 0,
  gameTree: null,
  cursor: null,
  syncOn: true,
  lockPgn: true,
  engineOn: false,
  engineSettings: loadEngineSettings(),
  engineSnapshot: null,
  engineFailed: false,
  orientation: "white",
  keepAnnotations: false,
  overlays: Sync.defaultOverlayPrefs(),
  annotations: { arrows: [], markers: [] },
};

const teacherSync = Sync.createTeacherSync({
  channel: new BroadcastChannel(Sync.CHANNEL_NAME),
  storage: window.localStorage,
});

// ---- DOM refs ----------------------------------------------------------

const el = {
  librarySelect: document.getElementById("librarySelect"),
  uploadBtn: document.getElementById("uploadBtn"),
  uploadInput: document.getElementById("uploadInput"),
  renameBtn: document.getElementById("renameBtn"),
  deleteBtn: document.getElementById("deleteBtn"),
  langSelect: document.getElementById("langSelect"),
  openProjectorBtn: document.getElementById("openProjectorBtn"),
  syncToggle: document.getElementById("syncToggle"),
  syncState: document.getElementById("syncState"),
  currentMove: document.getElementById("currentMove"),
  gameTitle: document.getElementById("gameTitle"),
  notesBody: document.getElementById("notesBody"),
  previewCaption: document.getElementById("previewCaption"),
  varTree: document.getElementById("varTree"),
  deleteMoveBtn: document.getElementById("deleteMoveBtn"),
  diagramCard: document.getElementById("diagramCard"),
  diagramList: document.getElementById("diagramList"),
  freeHint: document.getElementById("freeHint"),
  navFirst: document.getElementById("navFirst"),
  navPrev: document.getElementById("navPrev"),
  navNext: document.getElementById("navNext"),
  navLast: document.getElementById("navLast"),
  lockPgnCheckbox: document.getElementById("lockPgnCheckbox"),
  lockPgnToggle: document.getElementById("lockPgnToggle"),
  engineCheckbox: document.getElementById("engineCheckbox"),
  engineCard: document.getElementById("engineCard"),
  engineStatus: document.getElementById("engineStatus"),
  engineLines: document.getElementById("engineLines"),
  engineSettingsBtn: document.getElementById("engineSettingsBtn"),
  engineSettingsDialog: document.getElementById("engineSettingsDialog"),
  engineMultiPv: document.getElementById("engineMultiPv"),
  engineMultiPvValue: document.getElementById("engineMultiPvValue"),
  engineDepth: document.getElementById("engineDepth"),
  engineDepthValue: document.getElementById("engineDepthValue"),
  engineHash: document.getElementById("engineHash"),
  engineArrows: document.getElementById("engineArrows"),
  engineProjectorArrows: document.getElementById("engineProjectorArrows"),
  engineSettingsReset: document.getElementById("engineSettingsReset"),
  boardPresets: document.getElementById("boardPresets"),
  lightSquaresColor: document.getElementById("lightSquaresColor"),
  projectorCoordinates: document.getElementById("projectorCoordinates"),
  alignButtons: document.querySelectorAll("#boardAlignGroup [data-align]"),
  sizeButtons: document.querySelectorAll("#boardSizeGroup [data-size]"),
  darkSquaresColor: document.getElementById("darkSquaresColor"),
  projectorBackgroundColor: document.getElementById("projectorBackgroundColor"),
  resetProjectorColors: document.getElementById("resetProjectorColors"),
  miniBoard: document.getElementById("miniBoard"),
  flipBoardBtn: document.getElementById("flipBoardBtn"),
  clearAnnotationsBtn: document.getElementById("clearAnnotationsBtn"),
  keepAnnotationsCheckbox: document.getElementById("keepAnnotationsCheckbox"),
  overlayMoveNumber: document.getElementById("overlayMoveNumber"),
  overlayGameTitle: document.getElementById("overlayGameTitle"),
  overlayArrows: document.getElementById("overlayArrows"),
  overlayLastMove: document.getElementById("overlayLastMove"),
  gameListCard: document.getElementById("gameListCard"),
  gameList: document.getElementById("gameList"),
};

// ---- i18n ----------------------------------------------------------------

let dictionaries = {};

async function loadDictionaries() {
  const entries = await Promise.all(
    I18n.SUPPORTED_LANGUAGES.map((lang) => fetch(`locales/${lang}.json`).then((r) => r.json()))
  );
  I18n.SUPPORTED_LANGUAGES.forEach((lang, i) => (dictionaries[lang] = entries[i]));
}

function applyTranslations() {
  document.documentElement.lang = currentLang;
  document.querySelectorAll("[data-i18n]").forEach((elm) => {
    elm.textContent = state.t(elm.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((elm) => {
    elm.title = state.t(elm.dataset.i18nTitle);
  });
  el.notesBody.dataset.emptyLabel = state.t("noNote");
  renderDiagramList();
  render();
  renderEngine();
  renderEngineSettingsForm();
  renderProjectorColorsForm();
  renderProjectorLookForm();
}

let currentLang = I18n.DEFAULT_LANGUAGE;

function setLanguage(lang) {
  currentLang = lang;
  state.t = I18n.createTranslator(dictionaries, lang);
  window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  el.langSelect.value = lang;
  applyTranslations();
}

// ---- board setup -----------------------------------------------------

const teacherBoard = new Chessboard(document.getElementById("board"), {
  position: Sync.START_FEN,
  assetsUrl: ASSETS_URL,
  extensions: [{ class: RightClickAnnotator }],
});

const miniBoard = new Chessboard(document.getElementById("miniBoard"), {
  position: Sync.START_FEN,
  assetsUrl: ASSETS_URL,
  style: { showCoordinates: false },
  extensions: [{ class: Markers }],
});

function paintLastMove(board, lastMove) {
  board.removeMarkers(LAST_MOVE_MARKER_TYPE);
  if (lastMove) {
    board.addMarker(LAST_MOVE_MARKER_TYPE, lastMove.from);
    board.addMarker(LAST_MOVE_MARKER_TYPE, lastMove.to);
  }
}

// setOrientation always enqueues a turn-board animation, even to the color
// it's already at - skip the call when nothing's actually changing (e.g. on
// every ordinary move, which re-renders both boards) so only a real flip
// animates.
function applyOrientation(board, orientation) {
  const color = orientation === "black" ? COLOR.black : COLOR.white;
  if (board.getOrientation() !== color) {
    board.setOrientation(color);
  }
}

// ---- library ------------------------------------------------------------

function refreshLibrarySelect() {
  el.librarySelect.innerHTML = "";
  state.entries.forEach((entry) => {
    const option = document.createElement("option");
    option.value = entry.id;
    option.textContent = entry.name;
    if (entry.id === state.currentEntryId) option.selected = true;
    el.librarySelect.appendChild(option);
  });
  const hasEntries = state.entries.length > 0;
  el.renameBtn.disabled = !hasEntries;
  el.deleteBtn.disabled = !hasEntries;
}

async function loadLibrary() {
  state.entries = await getAllLibraryEntries();
  refreshLibrarySelect();
  const lastId = window.localStorage.getItem(LAST_ENTRY_STORAGE_KEY);
  const toLoad = Lib.pickEntryToLoad(state.entries, lastId);
  if (toLoad) loadEntry(toLoad.id);
}

// Re-derives box 2's per-game label list for the currently-open entry, and
// picks out the one for the game actually on the board right now — used
// both to render box 2 itself and to caption the board (so the two always
// agree on what a given game is called).
function currentGameLabel(entry) {
  if (!entry) return "";
  const choices = Lib.gameListChoices(state.currentEntryGames, entry.name);
  return (choices[state.currentGameIndex] || {}).label || entry.name;
}

// Loads a library entry onto the board — and, when it's a multi-game file,
// a specific game within it (`gameIndex`; defaults to the entry's own
// remembered `selectedGameIndex`). Reparses `entry.pgnText` on every call
// rather than trusting a cache, since it's the one source of truth for both
// "which games exist" (box 2) and "what's on the board" (this function), and
// it may have just changed underneath us (a move persisted while Lock PGN
// was off — see persistGrownTree).
function loadEntry(id, gameIndex) {
  const entry = Lib.findEntry(state.entries, id);
  if (!entry) return;
  state.currentEntryId = id;
  window.localStorage.setItem(LAST_ENTRY_STORAGE_KEY, id);

  const { games, slots } = MoveTree.parseGames(window.PgnParser.parse, entry.pgnText);
  state.currentEntryGames = games;
  state.currentEntrySlots = slots;
  const selection = Lib.resolveGameSelection(state.entries, entry, games, gameIndex);
  const index = selection.index;
  state.currentGameIndex = index;
  if (selection.changed) {
    // Remember which game within this entry was last opened, the same way
    // LAST_ENTRY_STORAGE_KEY remembers which entry — so re-selecting this
    // entry later (including after a reload) resumes on the same game.
    state.entries = selection.entries;
    putLibraryEntry(selection.entry);
  }

  state.gameTree = MoveTree.buildGameTree(Chess, games[index]);
  state.cursor = MoveTree.createCursor(state.gameTree);
  state.annotations = { arrows: [], markers: [] };
  state.orientation = "white"; // fresh per game/puzzle - flip as needed, doesn't carry over
  el.gameTitle.textContent = currentGameLabel(selection.entry);
  refreshLibrarySelect();
  renderGameList();
  renderVariations();
  render();
}

// Switches which game (within the same, already-open library entry) is on
// the board — box 2's click handler.
function selectGame(index) {
  if (index === state.currentGameIndex) return;
  loadEntry(state.currentEntryId, index);
}

async function addGameToLibrary(pgnText, games, fallbackName) {
  if (Lib.isLibraryFull(state.entries)) {
    alert(state.t("libraryFullWarning"));
    return;
  }
  const entry = Lib.createEntry({
    parsedGames: games,
    pgnText,
    fallbackName,
    now: Date.now(),
    random: Math.random,
  });
  state.entries = Lib.addEntry(state.entries, entry);
  await putLibraryEntry(entry);
  refreshLibrarySelect();
  loadEntry(entry.id);
}

async function handleUpload(file) {
  const text = await file.text();
  // parseGames parses each game in the file independently, so one malformed
  // game (e.g. a genuinely unbalanced parenthesis in a hand-authored or
  // OCR'd PGN) can't sink every other game in the same file — it's reported
  // via `failures` instead, not thrown.
  const { games, failures } = MoveTree.parseGames(window.PgnParser.parse, text);
  if (games.length === 0) {
    alert(state.t("invalidPgn"));
    return;
  }
  if (failures.length > 0) {
    alert(state.t("someGamesFailed", { count: failures.length, total: games.length + failures.length }));
  }
  // The whole uploaded file becomes the library entry — including every
  // game in it, not just one picked at upload time (see CLAUDE.md's
  // judgment call superseding ticket 0006). Box 2 (renderGameList) is what
  // now lets the teacher browse/switch between them, persistently, instead
  // of a one-time picker modal.
  await addGameToLibrary(text, games, file.name);
}

// Renders box 2 — the persistent, scrollable list of every game in the
// currently-open library entry. Hidden entirely for a single-game entry
// (see CLAUDE.md: a one-item, nothing-else-to-pick list would just be noise
// for what's the common case).
function renderGameList() {
  const entry = Lib.findEntry(state.entries, state.currentEntryId);
  el.gameList.innerHTML = "";
  if (!entry || !Lib.showGameList(state.currentEntryGames)) {
    el.gameListCard.hidden = true;
    return;
  }
  el.gameListCard.hidden = false;
  const choices = Lib.gameListChoices(state.currentEntryGames, entry.name);
  choices.forEach((choice) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "game-list-entry";
    if (choice.index === state.currentGameIndex) btn.classList.add("active");
    btn.textContent = choice.label;
    btn.addEventListener("click", () => selectGame(choice.index));
    li.appendChild(btn);
    el.gameList.appendChild(li);
  });
}

// ---- rendering ------------------------------------------------------

function currentDisplay() {
  return MoveTree.displayFor(state.gameTree, state.cursor, Sync.START_FEN);
}

function render() {
  const { node, fen, lastMove, moveLabel } = currentDisplay();
  applyOrientation(teacherBoard, state.orientation);
  teacherBoard.setPosition(fen, true);
  paintLastMove(teacherBoard, lastMove);
  // No badge at all at the start position - "startpositie" as a label was
  // reported as confusing/unnecessary; the empty board already says that.
  el.currentMove.hidden = !moveLabel;
  el.currentMove.textContent = moveLabel || "";
  el.notesBody.textContent = MoveTree.formatCommentForDisplay(
    node ? node.commentAfter : state.gameTree && state.gameTree.gameComment
  );

  applyAnnotationsToBoard(teacherBoard, state.annotations);

  highlightActiveVariationEntry(node ? node.pathKey : "start");

  el.freeHint.hidden = state.syncOn;
  renderNavButtons();

  renderPreview(fen, lastMove);
  publishIfSynced(fen, lastMove, moveLabel);
  analyzeIfEngineOn(fen);
}

function renderNavButtons() {
  const { canGoBack, canGoForward } = state.cursor
    ? MoveTree.navState(state.gameTree, state.cursor)
    : { canGoBack: false, canGoForward: false };
  el.navFirst.disabled = el.navPrev.disabled = !canGoBack;
  el.navNext.disabled = el.navLast.disabled = !canGoForward;
  el.deleteMoveBtn.disabled = !canGoBack; // no current move at the start position
}

function renderPreview(fen, lastMove) {
  applyOrientation(miniBoard, state.orientation);
  miniBoard.setPosition(fen, true);
  // The preview mirrors the projector, so it honors the lastMove overlay too.
  paintLastMove(miniBoard, state.overlays.lastMove ? lastMove : null);
  el.previewCaption.textContent = state.syncOn ? state.t("previewCaptionOn") : state.t("previewCaptionOff");
}

function publishIfSynced(fen, lastMove, moveLabel) {
  if (!state.syncOn) return;
  const pointer = Sync.teacherPointer({
    display: { fen, moveLabel, lastMove },
    orientation: state.orientation,
    // Same "White vs Black - Event" text already shown next to the move
    // badge - read straight off that element rather than re-deriving it,
    // so there's exactly one source of truth for the label.
    gameTitle: el.gameTitle.textContent,
    overlays: state.overlays,
    annotations: state.annotations,
    engineArrows: projectorEngineArrows(),
  });
  teacherSync.publishPosition(pointer);
}

// ---- variations panel -------------------------------------------------

function renderDiagramList() {
  el.diagramList.innerHTML = "";
  const diagrams = state.gameTree ? MoveTree.findDiagrams(state.gameTree) : [];
  el.diagramCard.hidden = diagrams.length === 0;
  diagrams.forEach(({ pathKey, node, caption }) => {
    const btn = document.createElement("button");
    btn.className = "btn diagram-btn";
    btn.dataset.pathKey = pathKey;
    const position = node
      ? state.t("positionAfter", { move: MoveTree.formatMoveLabel(node) })
      : state.t("startPosition");
    btn.textContent = caption ? `${caption} · ${position}` : position;
    btn.addEventListener("click", () => jumpTo(pathKey));
    el.diagramList.appendChild(btn);
  });
}

function renderVariations() {
  renderDiagramList();
  el.varTree.innerHTML = "";
  pendingFolds = [];
  if (!state.gameTree) return;
  el.varTree.appendChild(renderLine(state.gameTree.mainLine, 0));
  autoExpandShortFolds();
}

// Renders one line (mainline or a variation's own sequence) into a DOM node.
// depth 0 is the mainline; depth 1 a sideline off it (its own indented block);
// deeper sidelines flow inline, in parentheses, instead of each taking a line.
function renderLine(lineNodes, depth) {
  const container = document.createElement(depth === 0 ? "div" : "span");
  if (depth === 1) container.className = "var-sideline";
  if (depth > 1) container.className = "var-inline";
  if (depth > 1) container.appendChild(document.createTextNode("("));
  fillLine(container, lineNodes, depth, false);
  if (depth > 1) container.appendChild(document.createTextNode(")"));
  return container;
}

// "Show more" folds registered while rendering, so renderVariations can open
// the ones that turn out to fit on a single row (see autoExpandShortFolds).
let pendingFolds = [];

// Appends a line's moves (and its "show more" fold) to `parent`. Expanding a
// fold fills a fragment in place of the button, so the rest of the line
// continues inside the same block/parentheses instead of opening new ones.
// `forceExpand` skips folding (used for that tail).
function fillLine(parent, lineNodes, depth, forceExpand) {
  const { shown, folded } = MoveTree.visibleMoves(lineNodes, depth > 0, forceExpand);
  // previousNode is the move before in this same rendered line, unless a
  // sideline sits between them or this is the first move or a "show more"
  // resume point - then black's move still needs its "N..." ellipsis (see
  // formatSequentialMoveLabel and visibleMoves).
  shown.forEach(({ node, previousNode }) => {
    parent.appendChild(renderMoveEntry(node, previousNode));
    node.variations.forEach((variation) => {
      parent.appendChild(renderLine(variation, depth + 1));
    });
  });
  if (folded) {
    const expandBtn = document.createElement("button");
    expandBtn.className = "var-expand";
    expandBtn.textContent = state.t("showMore");
    // Opens the fold; the returned function puts it back.
    const expand = () => {
      const tail = document.createDocumentFragment();
      fillLine(tail, folded, depth, true);
      const tailNodes = [...tail.childNodes];
      expandBtn.replaceWith(tail);
      return () => {
        tailNodes[0].before(expandBtn);
        tailNodes.forEach((n) => n.remove());
      };
    };
    expandBtn.addEventListener("click", expand);
    pendingFolds.push({ button: expandBtn, expand });
    parent.appendChild(expandBtn);
  }
}

// A fold only earns its "Show more" if opening it would wrap the sideline onto
// a second row. Opens every fold, keeps it open when the whole sideline still
// sits on one row, and puts it back otherwise. Needs real layout, so it runs
// after the tree is in the document (and not at all while the panel is closed).
function autoExpandShortFolds() {
  while (pendingFolds.length > 0) {
    const { button, expand } = pendingFolds.shift();
    if (!button.isConnected || button.offsetParent === null) continue;
    const block = button.closest(".var-sideline");
    const undo = expand();
    if (block && !onOneRow(block)) undo();
  }
}

function onOneRow(block) {
  const rows = new Set([...block.querySelectorAll(".var-line")].map((move) => move.offsetTop));
  return rows.size <= 1;
}

function renderMoveEntry(node, previousNode) {
  const btn = document.createElement("button");
  btn.className = "var-line";
  btn.dataset.pathKey = node.pathKey;
  const num = document.createElement("span");
  num.className = "num";
  num.textContent = MoveTree.formatSequentialMoveLabel(node, previousNode).split(node.san)[0];
  btn.appendChild(num);
  btn.appendChild(document.createTextNode(node.san + MoveTree.formatNags(node)));
  btn.title = MoveTree.formatCommentForDisplay(node.commentAfter);
  btn.addEventListener("click", () => jumpTo(node.pathKey));
  return btn;
}

function highlightActiveVariationEntry(pathKey) {
  el.varTree.querySelectorAll(".var-line.active").forEach((n) => n.classList.remove("active"));
  const active = el.varTree.querySelector(`.var-line[data-path-key="${CSS.escape(pathKey)}"]`);
  if (active) active.classList.add("active");
}

function jumpTo(pathKey) {
  state.cursor.jumpToPathKey(pathKey);
  handlePositionChanged();
}

function handlePositionChanged() {
  if (!state.keepAnnotations) {
    state.annotations = { arrows: [], markers: [] };
  }
  render();
}

// ---- board move input (ticket 0005: "clicking the board itself") -------

teacherBoard.enableMoveInput((event) => {
  if (event.type === INPUT_EVENT_TYPE.moveInputStarted) {
    return true;
  }
  if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
    return tryPlayBoardMove(event.squareFrom, event.squareTo);
  }
  return true;
});

// Briefly highlights the Lock PGN toggle (a move was blocked by it).
let lockNudgeTimer = null;
function nudgeLockToggle() {
  clearTimeout(lockNudgeTimer);
  el.lockPgnToggle.classList.remove("nudge");
  void el.lockPgnToggle.offsetWidth; // restart the animation if it was already running
  el.lockPgnToggle.classList.add("nudge");
  lockNudgeTimer = setTimeout(() => el.lockPgnToggle.classList.remove("nudge"), 1500);
}

function tryPlayBoardMove(from, to) {
  if (!state.gameTree) return false;
  const currentNode = state.cursor.getCurrentNode();
  const decision = MoveTree.decideBoardMove(Chess, state.gameTree, currentNode, state.lockPgn, from, to);
  // Always false: render() drives the board position via setPosition, so a
  // rejected move snaps back and an accepted one is shown by the jump below.
  if (decision.action === "reject" && decision.reason === "locked") {
    nudgeLockToggle();
  } else if (decision.action === "jump") {
    jumpTo(decision.pathKey);
  } else if (decision.action === "add") {
    // Lock PGN is off: the move is added to the tree as a real node (new
    // sideline, or extending a line that ended here) — see moveTree.js:
    // addMove and CLAUDE.md's judgment call on this.
    const newNode = MoveTree.addMove(state.gameTree, currentNode, decision.moveResult);
    renderVariations(); // the tree just grew — redraw so the new node is visible/clickable
    jumpTo(newNode.pathKey);
    persistGrownTree();
  }
  return false;
}

// Removes the current move and everything after it from the PGN. Like adding a
// move, this changes the PGN, so Lock PGN blocks it.
function deleteCurrentMove() {
  const node = state.cursor && state.cursor.getCurrentNode();
  if (!node) return;
  if (state.lockPgn) {
    nudgeLockToggle();
    return;
  }
  if (!confirm(state.t("deleteMoveConfirm", { move: MoveTree.formatMoveLabel(node) }))) return;
  const backTo = MoveTree.deleteFromMove(state.gameTree, node);
  renderVariations();
  jumpTo(backTo);
  persistGrownTree();
}

el.deleteMoveBtn.addEventListener("click", deleteCurrentMove);

// Persists a tree changed by addMove/deleteFromMove back to the library entry (IndexedDB), so
// a move played while Lock PGN was off survives navigating away or reloading
// — see CLAUDE.md's judgment call on this. Since an entry now stores a whole
// (possibly multi-game) file rather than one game (also CLAUDE.md, this
// feature's own change), the grown game must be written back into its own
// slot within that file's text via replaceGameInPgnText — not used to
// replace the entry's pgnText outright, which would silently drop every
// other game sharing this entry. Mirrors the immutable entries-array update
// the rename flow already does.
function persistGrownTree() {
  const entry = Lib.findEntry(state.entries, state.currentEntryId);
  if (!entry) return;
  const slot = state.currentEntrySlots[state.currentGameIndex];
  const updated = MoveTree.entryWithGrownGame(entry, state.currentGameIndex, state.gameTree, slot);
  state.entries = state.entries.map((e) => (e.id === updated.id ? updated : e));
  putLibraryEntry(updated);
}

// ---- annotations --------------------------------------------------------

function republishAnnotations() {
  const { fen, lastMove, moveLabel } = currentDisplay();
  publishIfSynced(fen, lastMove, moveLabel);
}

teacherBoard.context.addEventListener("mouseup", () => {
  // Runs after RightClickAnnotator's own mouseup handler (registered first,
  // when the extension was added), so getAnnotations() already reflects the
  // just-finished drag/click.
  state.annotations = serializeBoardAnnotations(teacherBoard);
  republishAnnotations();
});

el.flipBoardBtn.addEventListener("click", () => {
  state.orientation = state.orientation === "white" ? "black" : "white";
  render(); // applies the new orientation to both local boards and republishes
});

el.clearAnnotationsBtn.addEventListener("click", () => {
  state.annotations = { arrows: [], markers: [] };
  applyAnnotationsToBoard(teacherBoard, state.annotations);
  republishAnnotations();
});

el.keepAnnotationsCheckbox.addEventListener("change", (e) => {
  state.keepAnnotations = e.target.checked;
});

// ---- Lock PGN -------------------------------------------------------

el.lockPgnCheckbox.addEventListener("change", (e) => {
  state.lockPgn = e.target.checked;
  window.localStorage.setItem(LOCK_PGN_STORAGE_KEY, Lib.serializeLockPgn(state.lockPgn));
});

// ---- engine (teacher-only analysis) -----------------------------------
//
// Deliberately nowhere near publishIfSynced: the evaluation and lines are for
// the teacher's eyes only, so they're never put in the sync pointer and the
// projector (and its preview) never sees them.

let engineWorker = null;
let engineSession = null;

// The Worker (and its ~7MB wasm) is only created the first time the teacher
// turns the engine on, then kept for the rest of the page's life — turning it
// off just stops the search, so turning it back on doesn't reload the wasm.
function ensureEngine() {
  if (engineSession) return;
  engineWorker = new Worker(ENGINE_WORKER_URL);
  engineSession = Engine.createEngineSession({
    ...state.engineSettings,
    send: (command) => engineWorker.postMessage(command),
    onUpdate: (snapshot) => {
      state.engineSnapshot = snapshot;
      renderEngine();
    },
  });
  let heardFromEngine = false;
  engineWorker.addEventListener("message", (e) => {
    heardFromEngine = true;
    engineSession.handleLine(String(e.data));
  });
  // Say "unavailable" instead of "loading engine…" forever when the engine
  // can't start: a missing worker script fires "error", but a wasm that
  // fails to fetch is only logged inside the worker — hence the timeout too.
  const markFailed = () => {
    state.engineFailed = true;
    renderEngine();
  };
  engineWorker.addEventListener("error", markFailed);
  setTimeout(() => {
    if (!heardFromEngine) markFailed();
  }, ENGINE_STARTUP_TIMEOUT_MS);
}

function analyzeIfEngineOn(fen) {
  if (state.engineOn) engineSession.analyze(fen);
}

function setEngine(on) {
  state.engineOn = on;
  el.engineCard.hidden = !on;
  if (on) {
    ensureEngine();
    state.engineSnapshot = null;
    renderEngine();
    analyzeIfEngineOn(currentDisplay().fen);
  } else if (engineSession) {
    engineSession.stop();
    state.engineSnapshot = null;
    renderEngine(); // clears the arrows
  }
}

function loadEngineSettings() {
  try {
    return Engine.parseStoredEngineSettings(window.localStorage.getItem(ENGINE_SETTINGS_STORAGE_KEY));
  } catch {
    return Engine.parseStoredEngineSettings(null);
  }
}

// Teacher-board arrows for each analysis line's first move. They live next
// to (not in) state.annotations, so they are never synced or persisted.
function paintEngineArrows() {
  ENGINE_ARROW_TYPES.forEach((type) => teacherBoard.removeArrows(type));
  const snapshot = state.engineSnapshot;
  if (!state.engineOn || state.engineFailed || !state.engineSettings.arrows || !snapshot) return;
  if (snapshot.fen !== currentDisplay().fen) return;
  Engine.lineArrows(snapshot.lines).forEach(({ rank, from, to }) => {
    teacherBoard.addArrow(ENGINE_ARROW_TYPES[rank - 1], from, to);
  });
}

// Engine arrows as sync-pointer arrows ("engine1".."engine5" colors), only
// when the teacher opted in. Empty while the snapshot is for another position.
function projectorEngineArrows() {
  return Engine.projectorArrows({
    engineOn: state.engineOn,
    engineFailed: state.engineFailed,
    settings: state.engineSettings,
    snapshot: state.engineSnapshot,
    currentFen: currentDisplay().fen,
  });
}

// Engine output arrives asynchronously, so the projector is re-sent whenever
// its engine arrows actually change (not on every info line).
let lastProjectorEngineKey = "[]"; // JSON of "no engine arrows"
function syncProjectorEngineArrows() {
  const key = JSON.stringify(projectorEngineArrows());
  if (key === lastProjectorEngineKey) return;
  lastProjectorEngineKey = key;
  republishAnnotations();
}

function renderEngineSettingsForm() {
  const { multiPv, depth, hash, arrows } = state.engineSettings;
  el.engineMultiPv.value = multiPv;
  el.engineMultiPvValue.textContent = multiPv;
  el.engineDepth.value = depth;
  el.engineDepthValue.textContent = depth;
  el.engineHash.innerHTML = "";
  Engine.HASH_CHOICES_MB.forEach((mb) => {
    const option = document.createElement("option");
    option.value = mb;
    option.textContent = state.t("engineHashMb", { mb });
    el.engineHash.appendChild(option);
  });
  el.engineHash.value = hash;
  el.engineArrows.checked = arrows;
  el.engineProjectorArrows.checked = state.engineSettings.projectorArrows;
}

function updateEngineSettings(patch) {
  state.engineSettings = Engine.normalizeEngineSettings({ ...state.engineSettings, ...patch });
  try {
    window.localStorage.setItem(ENGINE_SETTINGS_STORAGE_KEY, JSON.stringify(state.engineSettings));
  } catch {
    // storage blocked: the settings still apply for this session
  }
  renderEngineSettingsForm();
  if (engineSession) engineSession.configure(state.engineSettings);
  renderEngine();
}

el.engineSettingsBtn.addEventListener("click", () => {
  renderEngineSettingsForm();
  renderProjectorColorsForm();
  renderProjectorLookForm();
  el.engineSettingsDialog.showModal();
});
// A click on the backdrop targets the <dialog> itself.
el.engineSettingsDialog.addEventListener("click", (e) => {
  if (e.target === el.engineSettingsDialog) el.engineSettingsDialog.close();
});
// "input" only previews the number; "change" (on release) applies it, since
// every applied change restarts the search.
el.engineMultiPv.addEventListener("input", () => (el.engineMultiPvValue.textContent = el.engineMultiPv.value));
el.engineDepth.addEventListener("input", () => (el.engineDepthValue.textContent = el.engineDepth.value));
el.engineMultiPv.addEventListener("change", () => updateEngineSettings({ multiPv: el.engineMultiPv.value }));
el.engineDepth.addEventListener("change", () => updateEngineSettings({ depth: el.engineDepth.value }));
el.engineHash.addEventListener("change", () => updateEngineSettings({ hash: el.engineHash.value }));
el.engineArrows.addEventListener("change", () => updateEngineSettings({ arrows: el.engineArrows.checked }));
el.engineProjectorArrows.addEventListener("change", () =>
  updateEngineSettings({ projectorArrows: el.engineProjectorArrows.checked })
);
el.engineSettingsReset.addEventListener("click", () => updateEngineSettings(Engine.DEFAULT_ENGINE_SETTINGS));

function renderEngine() {
  paintEngineArrows();
  syncProjectorEngineArrows();
  el.engineLines.innerHTML = "";
  if (!state.engineOn) return;
  if (state.engineFailed) {
    el.engineStatus.textContent = state.t("engineUnavailable");
    return;
  }
  const snapshot = state.engineSnapshot;
  if (!snapshot || snapshot.lines.length === 0) {
    el.engineStatus.textContent = state.t("engineLoading");
    return;
  }
  el.engineStatus.textContent = state.t("engineDepth", { depth: snapshot.depth });
  snapshot.lines.forEach((line) => {
    const li = document.createElement("li");
    const score = document.createElement("span");
    score.className = "engine-score mono";
    score.textContent = Engine.formatScore(Engine.scoreForWhite(line.score, snapshot.fen));
    const pv = document.createElement("span");
    pv.className = "engine-pv";
    pv.textContent = Engine.pvToSan(Chess, snapshot.fen, line.pv);
    li.append(score, pv);
    el.engineLines.appendChild(li);
  });
}

el.engineCheckbox.addEventListener("change", (e) => setEngine(e.target.checked));

// ---- overlays -------------------------------------------------------

function publishOverlays() {
  teacherSync.publishOverlays(state.overlays);
}

[
  [el.overlayMoveNumber, "moveNumber"],
  [el.overlayGameTitle, "gameTitle"],
  [el.overlayArrows, "arrows"],
  [el.overlayLastMove, "lastMove"],
].forEach(([input, key]) => {
  input.addEventListener("change", () => {
    state.overlays[key] = input.checked;
    publishOverlays();
    render(); // "arrows" overlay gates whether annotations are even sent
  });
});

// ---- projector colors ------------------------------------------------
// A projector display preference like the overlays above, so it rides in
// the same synced record. The teacher board keeps its own colors; only the
// preview (which mirrors the projector) follows: its squares, plus a frame
// in the projector's background color.

function applyPreviewColors() {
  const colors = View.projectorColors(state.overlays);
  el.miniBoard.style.setProperty("--board-light-sq", colors.lightSquares);
  el.miniBoard.style.setProperty("--board-dark-sq", colors.darkSquares);
  el.miniBoard.style.setProperty("--projector-bg", colors.background);
}

function renderProjectorColorsForm() {
  const colors = View.projectorColors(state.overlays);
  el.lightSquaresColor.value = colors.lightSquares;
  el.darkSquaresColor.value = colors.darkSquares;
  el.projectorBackgroundColor.value = colors.background;
  el.resetProjectorColors.disabled = View.isDefaultProjectorColors(colors);
  const active = View.matchingPreset(colors);
  el.boardPresets.innerHTML = "";
  View.BOARD_COLOR_PRESETS.forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "board-preset" + (preset.id === active ? " active" : "");
    btn.title = state.t(preset.labelKey);
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", String(preset.id === active));
    btn.style.setProperty("--preset-light", preset.lightSquares);
    btn.style.setProperty("--preset-dark", preset.darkSquares);
    btn.addEventListener("click", () =>
      setProjectorColors({ lightSquares: preset.lightSquares, darkSquares: preset.darkSquares })
    );
    el.boardPresets.appendChild(btn);
  });
}

function setProjectorColors(patch) {
  state.overlays.projectorColors = { ...View.projectorColors(state.overlays), ...patch };
  publishOverlays();
  applyPreviewColors();
  renderProjectorColorsForm();
}

// Board size (Default/XL/XXL) and coordinates: more projector display prefs
// riding in the same synced record. Missing values (older saved prefs) mean
// "normal" / "off".
function renderProjectorLookForm() {
  const size = state.overlays.boardSize || "normal";
  el.sizeButtons.forEach((b) => b.classList.toggle("active", b.dataset.size === size));
  const align = state.overlays.boardAlign || "center";
  el.alignButtons.forEach((b) => b.classList.toggle("active", b.dataset.align === align));
  el.projectorCoordinates.checked = !!state.overlays.coordinates;
}

el.sizeButtons.forEach((b) =>
  b.addEventListener("click", () => {
    state.overlays.boardSize = b.dataset.size;
    publishOverlays();
    renderProjectorLookForm();
  })
);

el.alignButtons.forEach((b) =>
  b.addEventListener("click", () => {
    state.overlays.boardAlign = b.dataset.align;
    publishOverlays();
    renderProjectorLookForm();
  })
);

el.projectorCoordinates.addEventListener("change", () => {
  state.overlays.coordinates = el.projectorCoordinates.checked;
  publishOverlays();
});

// Squares and background back to the wood defaults.
el.resetProjectorColors.addEventListener("click", () => setProjectorColors(Sync.DEFAULT_PROJECTOR_COLORS));

// "input" fires continuously while dragging in the picker, so the projector
// recolors live — cheap, it's only a few CSS values on the other side.
[
  [el.lightSquaresColor, "lightSquares"],
  [el.darkSquaresColor, "darkSquares"],
  [el.projectorBackgroundColor, "background"],
].forEach(([input, key]) => {
  input.addEventListener("input", () => setProjectorColors({ [key]: input.value }));
});

// ---- Sync toggle --------------------------------------------------------

function setSync(on) {
  state.syncOn = on;
  el.syncToggle.classList.toggle("on", on);
  el.syncState.textContent = state.t(on ? "syncOn" : "syncOff");
  // No separate "push" action: render() always publishes when syncOn is
  // true, so flipping Sync back on and re-rendering immediately snaps the
  // projector to wherever the teacher currently is (tickets 0002/0004).
  render();
}

el.syncToggle.addEventListener("click", () => setSync(!state.syncOn));

// ---- library UI wiring ------------------------------------------------

el.librarySelect.addEventListener("change", (e) => loadEntry(e.target.value));

el.uploadBtn.addEventListener("click", () => el.uploadInput.click());
el.uploadInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) await handleUpload(file);
});

el.renameBtn.addEventListener("click", () => {
  const entry = Lib.findEntry(state.entries, state.currentEntryId);
  if (!entry) return;
  const newName = prompt(state.t("renamePrompt"), entry.name);
  if (newName === null) return;
  state.entries = Lib.renameEntry(state.entries, entry.id, newName);
  const renamed = Lib.findEntry(state.entries, entry.id);
  putLibraryEntry(renamed);
  refreshLibrarySelect();
  // The badge shows the current *game's* label, not the entry's name
  // directly (they only coincide for single-game entries) — but a rename
  // can still change it, since gameListChoices falls back to the entry name
  // for a game with no meaningful tags of its own. Box 2's labels can shift
  // the same way, so refresh it too.
  el.gameTitle.textContent = currentGameLabel(renamed);
  renderGameList();
  render(); // republishes the pointer so the projector's title overlay updates too
});

el.deleteBtn.addEventListener("click", async () => {
  const entry = Lib.findEntry(state.entries, state.currentEntryId);
  if (!entry) return;
  if (!confirm(state.t("deleteConfirm").replace("{name}", entry.name))) return;
  await deleteLibraryEntry(entry.id);
  state.entries = Lib.removeEntry(state.entries, entry.id);
  state.currentEntryId = null;
  refreshLibrarySelect();
  if (state.entries.length > 0) {
    loadEntry(state.entries[0].id);
  } else {
    state.gameTree = null;
    state.cursor = null;
    state.currentEntryGames = [];
    state.currentEntrySlots = [];
    state.currentGameIndex = 0;
    el.gameTitle.textContent = "";
    el.varTree.innerHTML = "";
    renderDiagramList();
    renderGameList();
    render();
  }
});

el.langSelect.addEventListener("change", (e) => setLanguage(e.target.value));

el.openProjectorBtn.addEventListener("click", () => {
  window.open("projector.html", "chess-classroom-projector");
});

[
  [el.navFirst, "first"],
  [el.navPrev, "prev"],
  [el.navNext, "next"],
  [el.navLast, "last"],
].forEach(([button, action]) => {
  button.addEventListener("click", () => {
    if (state.cursor && MoveTree.navigate(state.cursor, action)) handlePositionChanged();
  });
});

document.addEventListener("keydown", (e) => {
  if (!state.cursor) return;
  if (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.key === "Delete" && !el.engineSettingsDialog.open) deleteCurrentMove();
  if (MoveTree.stepForKey(state.cursor, e.key)) handlePositionChanged();
  // Home/End step the line; don't also scroll the page to the top/bottom.
  if (e.key === "Home" || e.key === "End") e.preventDefault();
});

// ---- boot -----------------------------------------------------------

async function boot() {
  await loadDictionaries();
  const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  const lang = I18n.detectInitialLanguage(navigator.languages || [navigator.language], stored);
  setLanguage(lang);
  state.overlays = teacherSync.readOverlays();
  el.overlayMoveNumber.checked = state.overlays.moveNumber;
  el.overlayGameTitle.checked = state.overlays.gameTitle;
  el.overlayArrows.checked = state.overlays.arrows;
  el.overlayLastMove.checked = state.overlays.lastMove;
  applyPreviewColors();
  renderProjectorColorsForm();
  // Default ON (preserves the pre-existing "board must match the loaded
  // PGN" behavior for anyone who never touches the checkbox) — but a
  // teacher's explicit choice is remembered across reloads, same as the
  // language and last-opened-library-entry preferences above.
  state.lockPgn = Lib.parseLockPgn(window.localStorage.getItem(LOCK_PGN_STORAGE_KEY));
  el.lockPgnCheckbox.checked = state.lockPgn;
  await loadLibrary();
  render();
}

boot();
