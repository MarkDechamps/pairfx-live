// projector.js — the projector tab. A pure renderer: it holds no state of
// its own beyond "whatever the teacher tab last told it" (ticket 0003). No
// PGN parsing, no move tree, no library, no drawing input — just paints a
// FEN plus display text/annotations it receives via syncProtocol.js.

import { Chessboard, COLOR } from "./vendor/cm-chessboard/src/Chessboard.js";
import { Markers } from "./vendor/cm-chessboard/src/extensions/markers/Markers.js";
import { Arrows } from "./vendor/cm-chessboard/src/extensions/arrows/Arrows.js";

import * as I18n from "./i18n.js";
import * as Sync from "./syncProtocol.js";
import * as View from "./projectorView.js";

const ASSETS_URL = "vendor/cm-chessboard/assets/";
const LANG_STORAGE_KEY = "chess-classroom:lang"; // same key as app.js — one shared language preference

const LAST_MOVE_MARKER_TYPE = { class: "marker-last-move", slice: "markerSquare" };
const ARROW_TYPE_BY_COLOR = {
  success: { class: "arrow-success" },
  info: { class: "arrow-info" },
  danger: { class: "arrow-danger" },
  warning: { class: "arrow-warning" },
  // Engine suggestions the teacher chose to show the students (best = engine1).
  ...Object.fromEntries([1, 2, 3, 4, 5].map((rank) => [`engine${rank}`, { class: `arrow-engine-${rank}` }])),
};
const MARKER_TYPE_BY_COLOR = {
  success: { class: "marker-circle-success", slice: "markerCircle" },
  info: { class: "marker-circle-info", slice: "markerCircle" },
  danger: { class: "marker-circle-danger", slice: "markerCircle" },
  warning: { class: "marker-circle-warning", slice: "markerCircle" },
};

const el = {
  board: document.getElementById("board"),
  ovMoveNumber: document.getElementById("ovMoveNumber"),
  ovGameTitle: document.getElementById("ovGameTitle"),
};

const board = new Chessboard(el.board, {
  position: Sync.START_FEN,
  assetsUrl: ASSETS_URL,
  style: { showCoordinates: false }, // coordinates are drawn outside the board by paintCoordinates()
  extensions: [{ class: Markers }, { class: Arrows }],
});

let t = (key) => key;
let overlays = Sync.defaultOverlayPrefs();

function paintLastMove(lastMove) {
  board.removeMarkers(LAST_MOVE_MARKER_TYPE);
  if (lastMove) {
    board.addMarker(LAST_MOVE_MARKER_TYPE, lastMove.from);
    board.addMarker(LAST_MOVE_MARKER_TYPE, lastMove.to);
  }
}

function paintAnnotations(pointer) {
  // Only clear the annotation-colored marker types here, not every marker on
  // the board — the last-move highlight is also a marker (a different type)
  // and must survive this call regardless of call order.
  board.removeArrows();
  Object.values(MARKER_TYPE_BY_COLOR).forEach((type) => board.removeMarkers(type));
  const { arrows, markers } = View.annotationsToDraw(
    pointer,
    overlays,
    Object.keys(ARROW_TYPE_BY_COLOR),
    Object.keys(MARKER_TYPE_BY_COLOR)
  );
  arrows.forEach((a) => board.addArrow(ARROW_TYPE_BY_COLOR[a.color], a.from, a.to));
  markers.forEach((m) => board.addMarker(MARKER_TYPE_BY_COLOR[m.color], m.square));
}

let lastPointer = Sync.defaultPointer();

// Rank/file labels outside the board, in the orientation the board shows.
function paintCoordinates(color) {
  const files = color === COLOR.black ? "hgfedcba" : "abcdefgh";
  const ranks = color === COLOR.black ? "12345678" : "87654321";
  const fill = (node, chars) => {
    node.replaceChildren(...[...chars].map((c) => Object.assign(document.createElement("span"), { textContent: c })));
  };
  fill(document.getElementById("coordFiles"), files);
  fill(document.getElementById("coordRanks"), ranks);
}

function applyOrientation(orientation) {
  const color = View.isBlack(orientation) ? COLOR.black : COLOR.white;
  // setOrientation always enqueues a turn-board animation, even to the
  // color it's already at - skip the call entirely on every ordinary move
  // (which re-renders the whole pointer) so only an actual flip animates.
  if (board.getOrientation() !== color) {
    board.setOrientation(color);
  }
  paintCoordinates(color);
}

function renderPointer(pointer) {
  lastPointer = pointer;
  applyOrientation(pointer.orientation);
  board.setPosition(pointer.fen, true);
  // Gated by the "Toon laatst gespeelde zet" overlay (default on).
  paintLastMove(View.lastMoveToDraw(pointer, overlays));
  paintAnnotations(pointer);

  const view = View.overlayView(pointer, overlays);
  el.ovMoveNumber.hidden = view.moveNumber.hidden;
  el.ovMoveNumber.textContent = view.moveNumber.text;
  el.ovGameTitle.hidden = view.gameTitle.hidden;
  el.ovGameTitle.textContent = view.gameTitle.text;
}

// Square colors are CSS variables on the board container (styles.css feeds
// them into cm-chessboard's square fills); the background is the stage's.
function applyProjectorColors() {
  const colors = View.projectorColors(overlays);
  el.board.style.setProperty("--board-light-sq", colors.lightSquares);
  el.board.style.setProperty("--board-dark-sq", colors.darkSquares);
  document.body.style.setProperty("--projector-bg", colors.background);
  // Coordinates sit on the stage background, so pick black/white text for contrast.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colors.background.slice(i, i + 2), 16));
  document.body.style.setProperty("--coord-color", 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#000" : "#fff");
}

function applyBoardLook() {
  document.body.classList.toggle("board-xl", overlays.boardSize === "xl");
  document.body.classList.toggle("board-xxl", overlays.boardSize === "xxl");
  document.body.classList.toggle("align-left", overlays.boardAlign === "left");
  document.body.classList.toggle("align-right", overlays.boardAlign === "right");
  document.body.classList.toggle("show-coords", !!overlays.coordinates);
}

function renderOverlays(prefs) {
  overlays = prefs;
  applyProjectorColors();
  applyBoardLook();
  renderPointer(lastPointer); // re-apply visibility/gating with the new prefs
}

async function loadLanguage() {
  const dictionaries = {};
  await Promise.all(
    I18n.SUPPORTED_LANGUAGES.map((lang) =>
      fetch(`locales/${lang}.json`)
        .then((r) => r.json())
        .then((dict) => (dictionaries[lang] = dict))
    )
  );
  const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  const lang = I18n.detectInitialLanguage(navigator.languages || [navigator.language], stored);
  t = I18n.createTranslator(dictionaries, lang);
  document.documentElement.lang = lang;
}

async function boot() {
  await loadLanguage();
  const initial = Sync.createProjectorSync({
    channel: new BroadcastChannel(Sync.CHANNEL_NAME),
    storage: window.localStorage,
    onPosition: renderPointer,
    onOverlays: renderOverlays,
  });
  overlays = initial.overlays;
  applyProjectorColors();
  applyBoardLook();
  renderPointer(initial.pointer);
}

boot();
