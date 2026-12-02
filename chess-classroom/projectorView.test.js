import test from "node:test";
import assert from "node:assert/strict";
import {
  overlayView,
  annotationsToDraw,
  lastMoveToDraw,
  isBlack,
  projectorColors,
  matchingPreset,
  isDefaultProjectorColors,
  BOARD_COLOR_PRESETS,
} from "./projectorView.js";
import { DEFAULT_PROJECTOR_COLORS } from "./syncProtocol.js";

const ALL_ON = { moveNumber: true, gameTitle: true, arrows: true, lastMove: true };

test("overlayView shows a label only when its overlay is on and there is text", () => {
  const pointer = { moveLabel: "5.Nf3", gameTitle: "A vs B" };
  assert.deepEqual(overlayView(pointer, ALL_ON), {
    moveNumber: { hidden: false, text: "5.Nf3" },
    gameTitle: { hidden: false, text: "A vs B" },
  });
  const off = overlayView(pointer, { ...ALL_ON, moveNumber: false, gameTitle: false });
  assert.equal(off.moveNumber.hidden, true);
  assert.equal(off.gameTitle.hidden, true);
});

test("overlayView hides empty labels even when the overlay is on", () => {
  const view = overlayView({ moveLabel: null, gameTitle: null }, ALL_ON);
  assert.deepEqual(view, {
    moveNumber: { hidden: true, text: "" },
    gameTitle: { hidden: true, text: "" },
  });
});

test("annotationsToDraw draws nothing when the arrows overlay is off", () => {
  const pointer = { arrows: [{ color: "danger", from: "a1", to: "a2" }], markers: [{ color: "info", square: "c3" }] };
  assert.deepEqual(annotationsToDraw(pointer, { ...ALL_ON, arrows: false }, ["danger"], ["info"]), {
    arrows: [],
    markers: [],
  });
});

test("annotationsToDraw falls back to success for an unknown color", () => {
  const pointer = {
    arrows: [{ color: "engine1", from: "e2", to: "e4" }, { color: "mauve", from: "a1", to: "a2" }],
    markers: [{ color: "engine1", square: "c3" }],
  };
  const result = annotationsToDraw(pointer, ALL_ON, ["success", "engine1"], ["success", "info"]);
  assert.deepEqual(result.arrows.map((a) => a.color), ["engine1", "success"]);
  assert.equal(result.markers[0].color, "success"); // engine1 isn't a marker color
});

test("annotationsToDraw tolerates a pointer without arrays", () => {
  assert.deepEqual(annotationsToDraw({}, ALL_ON, [], []), { arrows: [], markers: [] });
});

test("isBlack", () => {
  assert.equal(isBlack("black"), true);
  assert.equal(isBlack("white"), false);
  assert.equal(isBlack(undefined), false);
});

test("lastMoveToDraw returns the last move only while the lastMove overlay is on", () => {
  const lastMove = { from: "e2", to: "e4" };
  assert.deepEqual(lastMoveToDraw({ lastMove }, ALL_ON), lastMove);
  assert.equal(lastMoveToDraw({ lastMove }, { ...ALL_ON, lastMove: false }), null);
  assert.equal(lastMoveToDraw({ lastMove: null }, ALL_ON), null);
});

test("projectorColors returns the stored colors, lowercased", () => {
  const overlays = { projectorColors: { lightSquares: "#EEEED2", darkSquares: "#769656", background: "#000000" } };
  assert.deepEqual(projectorColors(overlays), {
    lightSquares: "#eeeed2",
    darkSquares: "#769656",
    background: "#000000",
  });
});

test("projectorColors falls back per color to the default for a missing or non-#rrggbb color", () => {
  assert.deepEqual(projectorColors({}), DEFAULT_PROJECTOR_COLORS);
  const bad = { projectorColors: { lightSquares: "red; background: url(x)", darkSquares: "#123", background: "#ABCDEF" } };
  assert.deepEqual(projectorColors(bad), { ...DEFAULT_PROJECTOR_COLORS, background: "#abcdef" });
});

test("matchingPreset names the preset whose square colors match, or null for custom colors", () => {
  assert.equal(matchingPreset(DEFAULT_PROJECTOR_COLORS), "Wood");
  const green = BOARD_COLOR_PRESETS.find((p) => p.id === "Green");
  assert.equal(matchingPreset({ ...DEFAULT_PROJECTOR_COLORS, lightSquares: green.lightSquares, darkSquares: green.darkSquares }), "Green");
  assert.equal(matchingPreset({ lightSquares: "#ffffff", darkSquares: "#000000" }), null);
});

test("isDefaultProjectorColors is true only when squares and background are all the defaults", () => {
  assert.equal(isDefaultProjectorColors(DEFAULT_PROJECTOR_COLORS), true);
  assert.equal(isDefaultProjectorColors({ ...DEFAULT_PROJECTOR_COLORS, background: "#000000" }), false);
  assert.equal(isDefaultProjectorColors({ ...DEFAULT_PROJECTOR_COLORS, lightSquares: "#ffffff" }), false);
});
