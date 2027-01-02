// DOM wiring only — no logic lives here beyond gluing user input to engine.js/db.js and
// painting the result. Deliberately not unit tested, same convention as opening-tree/app.js.

import { Chess } from "./vendor/chess-js/chess.js";
import {
  openIndexedDbStore,
  listRepertoires,
  createRepertoire,
  renameRepertoire,
  deleteRepertoire,
  saveRepertoireTree,
} from "./db.js";
import {
  mergeGamesIntoTree,
  childrenOf,
  nodeAtPath,
  resolveSquareClick,
  nodesInScope,
  trainableNodesInScope,
  isTraineeMove,
  isDue,
  initCard,
  gradeCard,
  pickNextDue,
  leastRecentFirst,
  isWellKnown,
  summarizeMastery,
  isVariationSwitch,
} from "./engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const PIECE_SPRITE_URL = "./vendor/chess-pieces/standard.svg";

const state = {
  store: null,
  repertoires: [],
  colorTab: "white",
  view: "list", // "list" | "browse" | "settings" | "train" | "summary"
  activeRepertoireId: null,
  path: [], // browse: SAN moves from the root to the currently viewed node
  selectedSquare: null, // browse board's click-to-move source square
  boardFlipped: false,
  showComments: false, // browse: whether the currently-viewed Node's comment (if any) is shown
  newRepertoireName: "",
  uploadTargetId: "", // "" | a repertoire id | "__new__"
  uploadNewName: "",
  settingsContext: null, // {kind: "repertoire", repertoireId} | {kind: "all", color}
  settingsForm: { method: "spaced-repetition", boardOrientation: "auto", wrongMoveHandling: "strict" },
  session: null,
  error: null,
  notice: null, // benign, dismissible FYI — e.g. "N chapters were skipped" — not an error banner
};

const app = document.getElementById("app");

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2), value);
    } else if (key === "checked" || key === "disabled" || key === "selected") {
      node[key] = value;
    } else {
      node.setAttribute(key, value);
    }
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

// Same Cburnett sprite as opening-tree, drawn the same way — see that app's CLAUDE.md.
function pieceIcon(piece) {
  const svg = svgEl("svg", { viewBox: "0 0 40 40", class: "piece" });
  svg.appendChild(svgEl("use", { href: `#${piece.color}${piece.type}` }));
  return svg;
}

async function loadPieceSprite() {
  const response = await fetch(PIECE_SPRITE_URL);
  const host = document.createElement("div");
  host.hidden = true;
  host.innerHTML = await response.text();
  document.body.appendChild(host);
}

function getRepertoireById(id) {
  return state.repertoires.find((r) => r.id === id) ?? null;
}

function repertoiresForColor(color) {
  return state.repertoires.filter((r) => r.color === color);
}

async function refreshRepertoires() {
  state.repertoires = await listRepertoires(state.store);
}

function runAction(promise) {
  promise
    .catch((err) => {
      state.error = err instanceof Error ? err : new Error(String(err));
    })
    .finally(render);
}

// ---------------------------------------------------------------------------
// Board: FEN replay + piece placement, shared by the browsing board and the training board.
// ---------------------------------------------------------------------------

function computeFen(path) {
  const chess = new Chess();
  for (const san of path) {
    try {
      chess.move(san); // chess.js throws (rather than returning falsy) on a bad SAN — see opening-tree/app.js
    } catch {
      break;
    }
  }
  return chess.fen();
}

function boardCells(fen, orientation) {
  const chess = new Chess(fen);
  const rows = chess.board();
  const cells = [];
  for (let rowIndex = 0; rowIndex < 8; rowIndex += 1) {
    for (let colIndex = 0; colIndex < 8; colIndex += 1) {
      const rankNumber = 8 - rowIndex;
      const isLight = (colIndex + rankNumber) % 2 === 0;
      const square = `${"abcdefgh"[colIndex]}${rankNumber}`;
      cells.push({ piece: rows[rowIndex][colIndex], isLight, square });
    }
  }
  return orientation === "black" ? [...cells].reverse() : cells;
}

// Dragging uses pointer events, so mouse and touch behave the same. The handlers of the board
// that is on screen live here rather than on its squares: a re-render in the middle of a drag
// (the opponent's move arriving during a premove) then doesn't break the gesture.
let activeBoard = null;
let suppressClick = false;
const DRAG_THRESHOLD = 4;

function squareAt(x, y) {
  return document.elementFromPoint(x, y)?.closest(".board .square")?.dataset.square ?? null;
}

function startDrag(event, from, pieceEl) {
  if (event.button !== 0) return;
  event.preventDefault();
  const size = event.currentTarget.getBoundingClientRect().width;
  const start = { x: event.clientX, y: event.clientY };
  let ghost = null;

  const move = (e) => {
    if (!ghost) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD) return;
      ghost = pieceEl.cloneNode(true);
      ghost.classList.add("drag-ghost");
      ghost.style.width = ghost.style.height = `${size}px`;
      document.body.appendChild(ghost);
      pieceEl.classList.add("dragging");
    }
    ghost.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size / 2}px)`;
  };

  const finish = (e) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    if (!ghost) return; // a plain click: the square's click handler takes it
    ghost.remove();
    pieceEl.classList.remove("dragging");
    // Releasing on the source square also fires a click, which must not act a second time.
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    const to = e.type === "pointerup" ? squareAt(e.clientX, e.clientY) : null;
    if (to && to !== from) activeBoard?.onDrop(from, to);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}

// ---------------------------------------------------------------------------
// Repertoire list
// ---------------------------------------------------------------------------

function setColorTab(color) {
  state.colorTab = color;
  state.uploadTargetId = "";
  render();
}

async function handleCreateRepertoire(event) {
  event.preventDefault();
  const name = state.newRepertoireName.trim();
  if (!name) return;
  await createRepertoire(state.store, { name, color: state.colorTab });
  state.newRepertoireName = "";
  await refreshRepertoires();
}

async function handleRename(repertoire) {
  const name = window.prompt("Rename repertoire", repertoire.name);
  if (!name || !name.trim() || name.trim() === repertoire.name) return;
  await renameRepertoire(state.store, repertoire.id, name.trim());
  await refreshRepertoires();
}

async function handleDelete(repertoire) {
  if (!window.confirm(`Delete "${repertoire.name}"? This can't be undone.`)) return;
  await deleteRepertoire(state.store, repertoire.id);
  if (state.activeRepertoireId === repertoire.id) openList();
  await refreshRepertoires();
}

async function handleUpload(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const files = Array.from(form.elements.pgnFiles.files ?? []);
  if (!files.length) throw new Error("Choose at least one PGN file to upload.");

  let repertoire;
  if (state.uploadTargetId === "__new__") {
    const name = state.uploadNewName.trim();
    if (!name) throw new Error("Name the new repertoire before uploading into it.");
    repertoire = await createRepertoire(state.store, { name, color: state.colorTab });
  } else {
    repertoire = getRepertoireById(state.uploadTargetId);
    if (!repertoire) throw new Error("Choose a repertoire to upload into first.");
  }

  const texts = await Promise.all(files.map((file) => file.text()));
  const skippedGames = texts.flatMap((text) => mergeGamesIntoTree(repertoire.tree, text));
  await saveRepertoireTree(state.store, repertoire.id, repertoire.tree);

  state.uploadTargetId = "";
  state.uploadNewName = "";
  state.notice = skippedGames.length ? skippedGamesNotice(skippedGames) : null;
  await refreshRepertoires();
}

// A game documenting a transposition via [SetUp "1"]/[FEN "..."] has no leadup moves for this
// app's SAN-path tree to place it by (see engine.js's mergeGamesIntoTree) — skipped rather than
// corrupting the tree, but the upload should say so rather than silently dropping content.
function skippedGamesNotice(skippedGames) {
  const names = skippedGames.map((headers) => headers.White || headers.Event || "an unnamed chapter");
  const plural = skippedGames.length !== 1;
  return `Uploaded, but skipped ${skippedGames.length} chapter${plural ? "s" : ""} that start${plural ? "" : "s"} from a custom position via a FEN, rather than replaying moves from the start — this app can't place ${plural ? "those" : "it"} in the tree without knowing the moves that lead there: ${names.join(", ")}.`;
}

function renderCreateForm() {
  const form = el("form", { class: "create-form", onsubmit: (e) => runAction(handleCreateRepertoire(e)) });
  form.appendChild(
    el("input", {
      type: "text",
      placeholder: "New repertoire name",
      value: state.newRepertoireName,
      oninput: (e) => {
        state.newRepertoireName = e.target.value;
      },
    }),
  );
  form.appendChild(el("button", { type: "submit", text: "+ Create" }));
  return form;
}

function renderUploadForm(repertoires) {
  const form = el("form", { class: "upload-form", onsubmit: (e) => runAction(handleUpload(e)) });

  const options = [el("option", { value: "", selected: state.uploadTargetId === "", text: "Choose a repertoire…" })];
  for (const repertoire of repertoires) {
    options.push(el("option", { value: repertoire.id, selected: state.uploadTargetId === repertoire.id, text: repertoire.name }));
  }
  options.push(el("option", { value: "__new__", selected: state.uploadTargetId === "__new__", text: "+ New repertoire…" }));

  form.appendChild(
    el("label", {}, [
      "Upload into",
      el("select", { name: "target", onchange: (e) => { state.uploadTargetId = e.target.value; render(); } }, options),
    ]),
  );

  if (state.uploadTargetId === "__new__") {
    form.appendChild(
      el("input", {
        type: "text",
        placeholder: "New repertoire name",
        value: state.uploadNewName,
        oninput: (e) => {
          state.uploadNewName = e.target.value;
        },
      }),
    );
  }

  form.appendChild(el("input", { type: "file", name: "pgnFiles", accept: ".pgn,.txt", multiple: "multiple" }));
  form.appendChild(el("button", { type: "submit", text: "Upload PGN(s)" }));
  return form;
}

function renderRepertoireList() {
  const section = el("section", { class: "repertoire-list" });

  section.appendChild(
    el(
      "div",
      { class: "color-tabs" },
      ["white", "black"].map((color) =>
        el("button", {
          type: "button",
          class: color === state.colorTab ? "active" : "",
          text: color === "white" ? "White repertoires" : "Black repertoires",
          onclick: () => setColorTab(color),
        }),
      ),
    ),
  );

  const repertoires = repertoiresForColor(state.colorTab);

  if (repertoires.length) {
    section.appendChild(
      el("button", {
        type: "button",
        class: "train-all",
        text: `⚙ Train all ${state.colorTab} repertoires`,
        onclick: () => openSettings({ kind: "all", color: state.colorTab }),
      }),
    );
  }

  if (repertoires.length) {
    const list = el("ul", { class: "repertoires" });
    for (const repertoire of repertoires) {
      const positionCount = nodesInScope(repertoire.tree).length;
      const mastery = summarizeMastery(repertoire.tree, repertoire.color);
      list.appendChild(
        el("li", { class: "repertoire-row" }, [
          el("span", { class: "repertoire-name", text: repertoire.name, onclick: () => openBrowse(repertoire.id) }),
          el("span", { class: "repertoire-count", text: `${positionCount} position${positionCount === 1 ? "" : "s"}` }),
          el("span", {
            class: "repertoire-mastery",
            text: `${mastery.known} known · ${mastery.learning} learning · ${mastery.new} new`,
          }),
          el("button", { type: "button", text: "Browse", onclick: () => openBrowse(repertoire.id) }),
          el("button", { type: "button", text: "Train", onclick: () => openSettings({ kind: "repertoire", repertoireId: repertoire.id }) }),
          el("button", { type: "button", text: "Rename", onclick: () => runAction(handleRename(repertoire)) }),
          el("button", { type: "button", class: "delete", text: "Delete", onclick: () => runAction(handleDelete(repertoire)) }),
        ]),
      );
    }
    section.appendChild(list);
  } else {
    section.appendChild(
      el("p", { class: "empty-list", text: `No ${state.colorTab} repertoires yet — create one below, or upload a PGN straight into a new one.` }),
    );
  }

  section.appendChild(renderCreateForm());
  section.appendChild(renderUploadForm(repertoires));

  return section;
}

// ---------------------------------------------------------------------------
// Browsing
// ---------------------------------------------------------------------------

function openList() {
  clearTimeout(state.session?.timer);
  state.view = "list";
  state.activeRepertoireId = null;
  render();
}

function openBrowse(id) {
  state.activeRepertoireId = id;
  state.path = [];
  state.selectedSquare = null;
  state.boardFlipped = false;
  state.view = "browse";
  render();
}

function descend(san) {
  state.path = [...state.path, san];
  state.selectedSquare = null;
  render();
}

function jumpTo(plyCount) {
  state.path = state.path.slice(0, plyCount);
  state.selectedSquare = null;
  render();
}

function toggleBoardFlip() {
  state.boardFlipped = !state.boardFlipped;
  render();
}

function oppositeColor(color) {
  return color === "white" ? "black" : "white";
}

// The board's default orientation is the repertoire's own color — "what you play as" reads
// naturally with that color's pieces at the bottom, same rule as opening-tree — unless flipped.
function boardOrientationForBrowse(repertoire) {
  if (!state.boardFlipped) return repertoire.color;
  return oppositeColor(repertoire.color);
}

function trackedMovesFromFen(fen, node) {
  const chess = new Chess(fen);
  const moves = [];
  for (const child of childrenOf(node)) {
    try {
      const move = chess.move(child.san);
      moves.push({ san: child.san, from: move.from, to: move.to });
      chess.undo();
    } catch {
      continue;
    }
  }
  return moves;
}

function handleBrowseSquareClick(square, moves) {
  const { selection, san } = resolveSquareClick(state.selectedSquare, square, moves);
  if (san) {
    descend(san);
    return;
  }
  state.selectedSquare = selection;
  render();
}

// Shared by renderStaticBoard (browse) and renderTrainingBoard (training) — both draw the same
// grid of squares/pieces/drag-handlers and differ only in which classes a square gets, what a
// click/drop on it does, and which squares are draggable.
function renderBoardSquares(cells, { squareClasses, onSquareClick, canDragFrom, onDrop }) {
  activeBoard = { onDrop };
  const boardEl = el("div", { class: "board" });
  cells.forEach((cell, index) => {
    const movable = Boolean(cell.piece) && canDragFrom(cell.square);
    const classes = ["square", cell.isLight ? "light" : "dark", ...squareClasses(cell.square), ...(movable ? ["movable"] : [])];

    const squareEl = el("div", {
      class: classes.join(" "),
      "data-square": cell.square,
      "data-rank": index % 8 === 0 ? cell.square[1] : null,
      onclick: () => { if (!suppressClick) onSquareClick(cell.square); },
    });
    const pieceEl = cell.piece ? pieceIcon(cell.piece) : null;
    if (pieceEl) squareEl.appendChild(pieceEl);
    if (index >= 56) squareEl.appendChild(el("span", { class: "file-label", text: cell.square[0] }));
    if (movable) squareEl.addEventListener("pointerdown", (event) => startDrag(event, cell.square, pieceEl));

    boardEl.appendChild(squareEl);
  });
  return boardEl;
}

function renderStaticBoard(fen, orientation, trackedMoves, onSquareClick) {
  const cells = boardCells(fen, orientation);
  const targets = state.selectedSquare
    ? new Set(trackedMoves.filter((m) => m.from === state.selectedSquare).map((m) => m.to))
    : null;

  return renderBoardSquares(cells, {
    squareClasses: (square) => [
      ...(square === state.selectedSquare ? ["selected"] : []),
      ...(targets?.has(square) ? ["move-target"] : []),
    ],
    onSquareClick: (square) => onSquareClick(square, trackedMoves),
    canDragFrom: (square) => trackedMoves.some((m) => m.from === square),
    onDrop: (from, to) => {
      state.selectedSquare = from;
      onSquareClick(to, trackedMoves);
    },
  });
}

function renderBreadcrumb() {
  const crumb = el("div", { class: "breadcrumb" });
  crumb.appendChild(el("button", { type: "button", text: "Start", onclick: () => jumpTo(0) }));
  state.path.forEach((san, index) => {
    crumb.appendChild(el("span", { class: "sep", text: " › " }));
    crumb.appendChild(el("button", { type: "button", text: san, onclick: () => jumpTo(index + 1) }));
  });
  return crumb;
}

function renderShowCommentsToggle() {
  const checkbox = el("input", {
    type: "checkbox",
    checked: state.showComments,
    onchange: (e) => {
      state.showComments = e.target.checked;
      render();
    },
  });
  return el("label", { class: "show-comments-toggle" }, [checkbox, " Show comments"]);
}

function moveBadge(repertoire, childPath, childNode) {
  if (!isTraineeMove(childPath, repertoire.color)) return "opponent";
  const card = childNode.card;
  if (!card) return "new";
  if (isDue(card)) return "due";
  return isWellKnown(card) ? "known" : "learning";
}

const BADGE_LABEL = {
  opponent: "opponent's reply",
  new: "not trained yet",
  due: "due for review",
  learning: "learning",
  known: "well known",
};

function formatMasterySummary(mastery) {
  const total = mastery.new + mastery.learning + mastery.known;
  if (!total) return null;
  const duePart = mastery.dueCount ? ` (${mastery.dueCount} due now)` : "";
  return `This line: ${mastery.known} well known · ${mastery.learning} learning · ${mastery.new} not yet trained${duePart}`;
}

function renderMoveList(repertoire, node) {
  const wrap = el("div", { class: "move-list" });
  const children = childrenOf(node);

  if (!children.length) {
    wrap.appendChild(el("p", { class: "empty-node", text: "Nothing tracked beyond this position yet." }));
    return wrap;
  }

  const tbody = el("tbody");
  for (const child of children) {
    const childPath = [...state.path, child.san];
    const badge = moveBadge(repertoire, childPath, child.node);
    tbody.appendChild(
      el("tr", { onclick: () => descend(child.san) }, [
        el("td", { class: "san", text: child.san }),
        el("td", { class: `badge badge-${badge}`, text: BADGE_LABEL[badge] }),
      ]),
    );
  }

  wrap.appendChild(
    el("table", {}, [el("thead", {}, [el("tr", {}, [el("th", { text: "Move" }), el("th", { text: "Status" })])]), tbody]),
  );
  return wrap;
}

function renderBrowseBoardPane(repertoire, node) {
  const wrap = el("div", { class: "board-wrap" });
  const fen = computeFen(state.path);
  const trackedMoves = trackedMovesFromFen(fen, node);

  wrap.appendChild(
    el("div", { class: "board-toolbar" }, [
      el("button", { type: "button", class: "drill-branch", text: "▶ Drill from here", onclick: () => startDrill(repertoire, state.path) }),
      el("button", { type: "button", class: "flip-board", text: "⇅ Flip board", onclick: toggleBoardFlip }),
    ]),
  );
  wrap.appendChild(renderStaticBoard(fen, boardOrientationForBrowse(repertoire), trackedMoves, handleBrowseSquareClick));

  const continuationCount = childrenOf(node).length;
  wrap.appendChild(
    el("p", {
      class: "node-summary",
      text: continuationCount
        ? `${continuationCount} tracked continuation${continuationCount === 1 ? "" : "s"} from here.`
        : "End of this line — nothing tracked beyond here.",
    }),
  );

  const masterySummary = formatMasterySummary(summarizeMastery(repertoire.tree, repertoire.color, state.path));
  if (masterySummary) wrap.appendChild(el("p", { class: "mastery-summary", text: masterySummary }));

  if (state.showComments && node.comment) {
    wrap.appendChild(el("p", { class: "position-comment", text: node.comment }));
  }

  return wrap;
}

function renderBrowse() {
  const repertoire = getRepertoireById(state.activeRepertoireId);
  if (!repertoire) {
    openList();
    return el("div");
  }
  const node = nodeAtPath(repertoire.tree, state.path) ?? repertoire.tree;

  const section = el("section", { class: "browse" });
  section.appendChild(
    el("div", { class: "browse-header" }, [
      el("button", { type: "button", class: "back-to-list", text: "← All repertoires", onclick: openList }),
      el("h2", { text: `${repertoire.name} · ${repertoire.color === "white" ? "White" : "Black"}` }),
      el("button", {
        type: "button",
        class: "train-repertoire",
        text: "⚙ Train this repertoire",
        onclick: () => openSettings({ kind: "repertoire", repertoireId: repertoire.id }),
      }),
    ]),
  );
  section.appendChild(renderBreadcrumb());
  section.appendChild(renderShowCommentsToggle());

  const explorer = el("div", { class: "explorer" });
  explorer.appendChild(renderBrowseBoardPane(repertoire, node));
  explorer.appendChild(renderMoveList(repertoire, node));
  section.appendChild(explorer);

  return section;
}

// ---------------------------------------------------------------------------
// Training settings screen
// ---------------------------------------------------------------------------

function openSettings(context) {
  state.settingsContext = context;
  state.view = "settings";
  render();
}

function settingsLabel(context) {
  if (context.kind === "repertoire") return getRepertoireById(context.repertoireId)?.name ?? "Repertoire";
  return `All ${context.color} repertoires`;
}

function renderSettings() {
  const context = state.settingsContext;
  const wrap = el("section", { class: "settings-screen" });
  wrap.appendChild(el("h2", { text: `Train: ${settingsLabel(context)}` }));

  wrap.appendChild(
    el("label", {}, [
      "Method",
      el(
        "select",
        { onchange: (e) => { state.settingsForm.method = e.target.value; } },
        [
          el("option", { value: "spaced-repetition", selected: state.settingsForm.method === "spaced-repetition", text: "Spaced repetition (recommended)" }),
          el("option", { value: "review-in-order", selected: state.settingsForm.method === "review-in-order", text: "Review in order" }),
          el("option", { value: "least-recent", selected: state.settingsForm.method === "least-recent", text: "Least recent / unseen first" }),
        ],
      ),
    ]),
  );

  wrap.appendChild(
    el("label", {}, [
      "Board orientation",
      el(
        "select",
        { onchange: (e) => { state.settingsForm.boardOrientation = e.target.value; } },
        [
          el("option", { value: "auto", selected: state.settingsForm.boardOrientation === "auto", text: "Auto (match repertoire color)" }),
          el("option", { value: "white", selected: state.settingsForm.boardOrientation === "white", text: "White at bottom" }),
          el("option", { value: "black", selected: state.settingsForm.boardOrientation === "black", text: "Black at bottom" }),
        ],
      ),
    ]),
  );

  wrap.appendChild(
    el("label", {}, [
      "Wrong-move handling",
      el(
        "select",
        { onchange: (e) => { state.settingsForm.wrongMoveHandling = e.target.value; } },
        [
          el("option", { value: "strict", selected: state.settingsForm.wrongMoveHandling === "strict", text: "Strict — must play the correct move" }),
          el("option", { value: "lenient", selected: state.settingsForm.wrongMoveHandling === "lenient", text: "Lenient — show it, then continue" }),
        ],
      ),
    ]),
  );

  wrap.appendChild(
    el("div", { class: "settings-actions" }, [
      el("button", { type: "button", class: "start-training", text: "Start training ▶", onclick: () => startSession(context, { ...state.settingsForm }) }),
      el("button", { type: "button", class: "cancel-settings", text: "Cancel", onclick: openList }),
    ]),
  );

  return wrap;
}

// ---------------------------------------------------------------------------
// Training session
// ---------------------------------------------------------------------------

function buildEntries(scope) {
  if (scope.kind === "branch" || scope.kind === "repertoire") {
    const repertoire = getRepertoireById(scope.repertoireId);
    const path = scope.kind === "branch" ? scope.path : [];
    return trainableNodesInScope(repertoire.tree, repertoire.color, path).map((entry) => ({ ...entry, repertoireId: repertoire.id }));
  }
  // "all"
  return repertoiresForColor(scope.color).flatMap((repertoire) =>
    trainableNodesInScope(repertoire.tree, repertoire.color, []).map((entry) => ({ ...entry, repertoireId: repertoire.id })),
  );
}

function sessionColorFor(scope) {
  if (scope.kind === "all") return scope.color;
  return getRepertoireById(scope.repertoireId).color;
}

function startDrill(repertoire, path) {
  startSession({ kind: "branch", repertoireId: repertoire.id, path }, { method: "review-in-order", boardOrientation: "auto", wrongMoveHandling: "strict" });
}

function startSession(scope, settings) {
  const entries = buildEntries(scope);
  if (!entries.length) {
    state.error = new Error("Nothing to train in that scope yet — browse to a position with tracked moves, or upload more PGNs.");
    render();
    return;
  }

  state.session = {
    scope,
    settings,
    color: sessionColorFor(scope),
    entries: settings.method === "least-recent" ? leastRecentFirst(entries) : entries,
    index: 0, // fixed-order methods only
    current: null,
    selectedSquare: null,
    boardFlipped: false, // manual override of settings.boardOrientation, like browse's flip button
    wrongThisTurn: false,
    gradedThisTurn: false,
    phase: "turn", // "waiting" while the opponent's move is pending — premoves are taken then
    shownPath: [],
    premove: null,
    playedOwnMove: false,
    timer: null,
    animate: null,
    results: { correct: 0, incorrect: 0 },
    autoPlayed: 0, // well-known moves skipped past rather than quizzed — see advanceSession
    newVariation: false, // this turn's node isn't a continuation of the last one — see advanceSession
  };
  state.view = "train";
  advanceSession();
}

// Spaced-repetition's whole point is testing at increasing intervals to verify retention, so a
// well-known-but-due Card there is still tested normally, on schedule — auto-play only applies
// to the two non-SRS-scheduled Methods (review-in-order — how a Drill walks a branch — and
// least-recent/unseen-first), matching ChessTempo's own "Don't show start moves threshold"
// scope (leadup moves during branch training, not spaced-repetition review itself).
function autoPlaysWellKnownMoves(session) {
  return session.settings.method !== "spaced-repetition";
}

function advanceSession() {
  const session = state.session;

  for (;;) {
    const next =
      session.settings.method === "spaced-repetition"
        ? pickNextDue(session.entries, { excludePath: session.current?.path })
        : session.entries[session.index++] ?? null;

    if (!next) {
      // Leave the last move on the board for a moment before the summary.
      const last = session.current;
      if (!last || !session.playedOwnMove) {
        endSession();
        return;
      }
      wait(session, last.path, endSession);
      return;
    }

    if (autoPlaysWellKnownMoves(session) && isWellKnown(next.node.card)) {
      session.autoPlayed += 1;
      continue; // already known cold — don't stop and ask, just move on to the next one
    }

    // Flag a genuine variation switch (a Scope broader than one branch moving on to an unrelated
    // line) so the training screen can surface it — but only once there's a previous turn to
    // have switched away from, and never for the well-known-move auto-play above, which always
    // steps deeper along the same line (isVariationSwitch returns false for that case).
    session.newVariation = Boolean(session.current) && isVariationSwitch(session.current.path, next.path);
    const previous = session.current;
    session.current = next;
    session.selectedSquare = null;
    session.wrongThisTurn = false;
    session.gradedThisTurn = false;
    playOpponentMove(previous);
    return;
  }
}

const OPPONENT_DELAY = 600;

// Shows `path` with premoves enabled, then calls `then`.
function wait(session, path, then) {
  clearTimeout(session.timer);
  session.phase = "waiting";
  session.shownPath = path;
  render();
  session.timer = setTimeout(() => {
    if (state.session === session && state.view === "train") then();
  }, OPPONENT_DELAY);
}

// Puts the opponent's move on the board and hands the turn to you, playing a queued premove.
function startTurn(session) {
  session.phase = "turn";
  session.selectedSquare = null;
  const premove = session.premove;
  session.premove = null;
  session.animate = lastMoveOf(session.current.path.slice(0, -1));

  const chess = new Chess(computeFen(session.current.path.slice(0, -1)));
  const move = premove && resolveLegalMove(chess.moves({ verbose: true }), premove.from, premove.to);
  render();
  if (move) handleAttempt(move.san); // graded like any other answer; an illegal premove is dropped
}

function playOpponentMove(previous) {
  const session = state.session;
  const { path } = session.current;
  const before = path.slice(0, -2);
  const ownMoveShown = previous && session.playedOwnMove;
  const continues = previous && path.length === previous.path.length + 2 && !isVariationSwitch(previous.path, path);
  session.playedOwnMove = false;
  session.animate = null;

  // Nothing to reply to: you move first from the starting position.
  const reply = () => (path.length < 2 ? startTurn(session) : wait(session, before, () => startTurn(session)));

  if (continues && ownMoveShown) {
    wait(session, previous.path, () => startTurn(session));
    return;
  }
  if (!ownMoveShown) {
    session.premove = null;
    reply();
    return;
  }
  // Another line comes next: show your move first. A premove made now was meant for the old line.
  wait(session, previous.path, () => {
    session.premove = null;
    reply();
  });
}

// Grades the card currently being tested — exactly once per turn (a repeated wrong attempt, or
// the eventual correct one after a strict retry, must never grade twice), which is why setting
// `gradedThisTurn` lives here rather than at each call site: callers only ever need to check it
// before calling, never remember to set it afterward.
function gradeCurrentCard(correct) {
  const session = state.session;
  const { node, repertoireId } = session.current;
  node.card = gradeCard(node.card ?? initCard(), correct);
  session.results[correct ? "correct" : "incorrect"] += 1;
  session.gradedThisTurn = true;

  const repertoire = getRepertoireById(repertoireId);
  runAction(saveRepertoireTree(state.store, repertoire.id, repertoire.tree).then(refreshRepertoires));
}

function handleAttempt(attemptedSan) {
  const session = state.session;
  const { path } = session.current;
  const expectedSan = path[path.length - 1];

  if (attemptedSan === expectedSan) {
    session.playedOwnMove = true;
    if (!session.gradedThisTurn) gradeCurrentCard(true);
    advanceSession();
    return;
  }

  session.wrongThisTurn = true;
  if (!session.gradedThisTurn) gradeCurrentCard(false);
  render();
}

function continueAfterLenientMiss() {
  advanceSession();
}

function endSession() {
  clearTimeout(state.session.timer);
  state.view = "summary";
  render();
}

function toggleSessionBoardFlip() {
  state.session.boardFlipped = !state.session.boardFlipped;
  render();
}

// The settings-screen orientation choice (auto/white/black) is the session's default; flipping
// during training is a purely visual override on top of it, same relationship browse's flip
// button has to the color-tab default — it never touches session.current or move input.
function sessionBoardOrientation(session) {
  const base = session.settings.boardOrientation === "auto" ? session.color : session.settings.boardOrientation;
  if (!session.boardFlipped) return base;
  return oppositeColor(base);
}

// A pawn reaching the last rank offers one legal move per promotion piece, all sharing the same
// from/to — default to queen, same simplification opening-tree's board input never had to make
// (its board is browse-only, never asked to produce a *new* move).
function resolveLegalMove(legalMoves, from, to) {
  const candidates = legalMoves.filter((m) => m.from === from && m.to === to);
  if (!candidates.length) return null;
  return candidates.find((m) => !m.promotion || m.promotion === "q") ?? candidates[0];
}

function attemptTrainingMove(square, legalMoves) {
  const session = state.session;

  if (session.selectedSquare) {
    const move = resolveLegalMove(legalMoves, session.selectedSquare, square);
    session.selectedSquare = null;
    if (!move) {
      render();
      return;
    }
    handleAttempt(move.san);
    return;
  }

  const hasMoveFromSquare = legalMoves.some((m) => m.from === square);
  session.selectedSquare = hasMoveFromSquare ? square : null;
  render();
}

function lastMoveOf(path) {
  const chess = new Chess();
  let last = null;
  for (const san of path) {
    try {
      last = chess.move(san);
    } catch {
      break;
    }
  }
  return last;
}

function queuePremove(from, to) {
  const session = state.session;
  session.premove = from === to ? null : { from, to };
  session.selectedSquare = null;
  render();
}

// The board while the opponent is "thinking": your pieces can be moved ahead of time, by click
// or drag. The move is only checked once the opponent's move is on the board.
function renderPremoveBoard(orientation) {
  const session = state.session;
  const cells = boardCells(computeFen(session.shownPath), orientation);
  const own = new Set(cells.filter((c) => c.piece?.color === session.color[0]).map((c) => c.square));
  const last = lastMoveOf(session.shownPath);

  return renderBoardSquares(cells, {
    squareClasses: (square) => [
      ...(square === last?.from || square === last?.to ? ["last-move"] : []),
      ...(square === session.selectedSquare ? ["selected"] : []),
      ...(square === session.premove?.from || square === session.premove?.to ? ["premove"] : []),
    ],
    onSquareClick: (square) => {
      if (session.selectedSquare && !own.has(square)) {
        queuePremove(session.selectedSquare, square);
        return;
      }
      session.premove = null;
      session.selectedSquare = own.has(square) && square !== session.selectedSquare ? square : null;
      render();
    },
    canDragFrom: (square) => own.has(square),
    onDrop: queuePremove,
  });
}

function renderTrainingBoard(fen, orientation, expectedSan) {
  const session = state.session;
  const last = lastMoveOf(session.current.path.slice(0, -1));
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  const cells = boardCells(fen, orientation);

  const targets = session.selectedSquare
    ? new Set(legalMoves.filter((m) => m.from === session.selectedSquare).map((m) => m.to))
    : null;

  let hintFrom = null;
  let hintTo = null;
  if (session.wrongThisTurn && session.settings.wrongMoveHandling === "strict") {
    const correctMove = legalMoves.find((m) => m.san === expectedSan);
    if (correctMove) {
      hintFrom = correctMove.from;
      hintTo = correctMove.to;
    }
  }

  return renderBoardSquares(cells, {
    squareClasses: (square) => [
      ...(square === last?.from || square === last?.to ? ["last-move"] : []),
      ...(square === session.selectedSquare ? ["selected"] : []),
      ...(targets?.has(square) ? ["move-target"] : []),
      ...(square === hintFrom || square === hintTo ? ["hint"] : []),
    ],
    onSquareClick: (square) => attemptTrainingMove(square, legalMoves),
    canDragFrom: (square) => legalMoves.some((m) => m.from === square),
    onDrop: (from, to) => {
      session.selectedSquare = from;
      attemptTrainingMove(to, legalMoves);
    },
  });
}

function renderTrainingSession() {
  const session = state.session;
  const { path } = session.current;
  const repertoire = getRepertoireById(session.current.repertoireId);
  const expectedSan = path[path.length - 1];
  const beforeFen = computeFen(path.slice(0, -1));
  const orientation = sessionBoardOrientation(session);
  const answered = session.results.correct + session.results.incorrect;

  const section = el("section", { class: "training" });
  section.appendChild(
    el("div", { class: "training-header" }, [
      el("span", { class: "training-repertoire", text: `${repertoire.name} · ${repertoire.color}` }),
      el("span", {
        class: "training-progress",
        text: `${answered} answered · ${session.results.correct} correct${session.autoPlayed ? ` · ${session.autoPlayed} auto-played (well known)` : ""}`,
      }),
      el("button", { type: "button", class: "end-session", text: "End session", onclick: endSession }),
    ]),
  );

  if (session.newVariation) {
    section.appendChild(
      el("p", { class: "training-new-variation", text: "New line — this is a different variation than the one you just finished." }),
    );
  }

  if (session.phase === "waiting") {
    const text = session.premove ? "Premove set — click elsewhere to cancel." : "Opponent to move — you can premove.";
    section.appendChild(el("p", { class: "training-feedback prompt", text }));
  } else if (session.wrongThisTurn) {
    const message =
      session.settings.wrongMoveHandling === "strict"
        ? `Not quite — the prepared move is ${expectedSan}. Play it (highlighted) to continue.`
        : `Not quite — the prepared move was ${expectedSan}.`;
    section.appendChild(el("p", { class: "training-feedback wrong", text: message }));
    if (session.settings.wrongMoveHandling === "lenient") {
      section.appendChild(el("button", { type: "button", class: "continue-training", text: "Continue ▶", onclick: continueAfterLenientMiss }));
    }
  } else {
    section.appendChild(el("p", { class: "training-feedback prompt", text: "Your move — what's the prepared response here?" }));
  }

  section.appendChild(
    el("div", { class: "board-wrap" }, [
      el("div", { class: "board-toolbar" }, [
        el("button", { type: "button", class: "flip-board", text: "⇅ Flip board", onclick: toggleSessionBoardFlip }),
      ]),
      session.phase === "waiting" ? renderPremoveBoard(orientation) : renderTrainingBoard(beforeFen, orientation, expectedSan),
    ]),
  );
  return section;
}

function renderSessionSummary() {
  const session = state.session;
  const total = session.results.correct + session.results.incorrect;

  const section = el("section", { class: "summary-screen" });
  section.appendChild(el("h2", { text: "Session complete" }));
  const autoPlayedNote = session.autoPlayed
    ? ` ${session.autoPlayed} already-well-known move${session.autoPlayed === 1 ? "" : "s"} played automatically.`
    : "";
  const nothingQuizzedText =
    session.autoPlayed && !total
      ? "Every move in scope is already well known — nothing needed quizzing!"
      : `Nothing was due — you're all caught up!${autoPlayedNote}`;
  section.appendChild(
    el("p", {
      text: total ? `${session.results.correct} / ${total} correct.${autoPlayedNote}` : nothingQuizzedText,
    }),
  );
  section.appendChild(
    el("button", {
      type: "button",
      text: "Back to repertoires",
      onclick: () => {
        state.session = null;
        openList();
      },
    }),
  );
  return section;
}

// ---------------------------------------------------------------------------
// Render dispatch + bootstrap
// ---------------------------------------------------------------------------

function render() {
  app.innerHTML = "";

  if (state.error) {
    app.appendChild(
      el("div", { class: "error-banner" }, [
        el("span", { text: state.error.message }),
        el("button", { type: "button", text: "✕", onclick: () => { state.error = null; render(); } }),
      ]),
    );
  }

  if (state.notice) {
    app.appendChild(
      el("div", { class: "notice-banner" }, [
        el("span", { text: state.notice }),
        el("button", { type: "button", text: "✕", onclick: () => { state.notice = null; render(); } }),
      ]),
    );
  }

  if (!state.store) {
    app.appendChild(el("p", { class: "loading-store", text: "Loading your repertoires…" }));
    return;
  }

  if (state.view === "browse") app.appendChild(renderBrowse());
  else if (state.view === "settings") app.appendChild(renderSettings());
  else if (state.view === "train") app.appendChild(renderTrainingSession());
  else if (state.view === "summary") app.appendChild(renderSessionSummary());
  else app.appendChild(renderRepertoireList());
  animateOpponentMove();
}

// Slides the piece that just moved from its old square. Runs after render, once laid out.
function animateOpponentMove() {
  const move = state.session?.animate;
  if (!move) return;
  state.session.animate = null;
  const from = app.querySelector(`.square[data-square="${move.from}"]`);
  const to = app.querySelector(`.square[data-square="${move.to}"]`);
  const piece = to?.querySelector(".piece");
  if (!from || !piece) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  piece.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }], { duration: 200, easing: "ease-out" });
}

async function init() {
  await loadPieceSprite();
  try {
    state.store = await openIndexedDbStore();
    state.repertoires = await listRepertoires(state.store);
  } catch (err) {
    state.error = err instanceof Error ? err : new Error("Couldn't open local storage.");
  }
  render();
}

await init();
