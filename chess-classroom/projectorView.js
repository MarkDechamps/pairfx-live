// projectorView.js — what the projector tab should show for a sync pointer
// and the overlay prefs, as plain data. projector.js only paints this.

import { DEFAULT_PROJECTOR_COLORS } from "./syncProtocol.js";

// Ready-made square color pairs offered in the settings dialog; `labelKey`
// is the i18n key of the preset's name. They only set the squares — the
// projector background has its own picker.
export const BOARD_COLOR_PRESETS = [
  {
    id: "Wood",
    labelKey: "boardThemeWood",
    lightSquares: DEFAULT_PROJECTOR_COLORS.lightSquares,
    darkSquares: DEFAULT_PROJECTOR_COLORS.darkSquares,
  },
  { id: "Green", labelKey: "boardThemeGreen", lightSquares: "#eeeed2", darkSquares: "#769656" },
  { id: "Blue", labelKey: "boardThemeBlue", lightSquares: "#dee3e6", darkSquares: "#8ca2ad" },
  { id: "Grey", labelKey: "boardThemeGrey", lightSquares: "#e6e6e6", darkSquares: "#8f8f8f" },
];

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// The projector's colors (board squares + screen background) from the
// overlay prefs. Anything that isn't a #rrggbb color (hand-edited storage, an
// older teacher tab) falls back to its default, so it can never end up as an
// arbitrary CSS value.
export function projectorColors(overlays) {
  const stored = overlays.projectorColors || {};
  const pick = (key) =>
    HEX_COLOR.test(stored[key]) ? stored[key].toLowerCase() : DEFAULT_PROJECTOR_COLORS[key];
  return { lightSquares: pick("lightSquares"), darkSquares: pick("darkSquares"), background: pick("background") };
}

// Which preset (if any) the given square colors are, for highlighting its swatch.
export function matchingPreset(colors) {
  const preset = BOARD_COLOR_PRESETS.find(
    (p) => p.lightSquares === colors.lightSquares && p.darkSquares === colors.darkSquares
  );
  return preset ? preset.id : null;
}

// Whether the colors are already the wood defaults (the reset button is
// pointless then).
export function isDefaultProjectorColors(colors) {
  return Object.keys(DEFAULT_PROJECTOR_COLORS).every((key) => colors[key] === DEFAULT_PROJECTOR_COLORS[key]);
}

// Visibility + text of the two text overlays.
export function overlayView(pointer, overlays) {
  const moveLabel = pointer.moveLabel || "";
  const title = pointer.gameTitle || "";
  return {
    moveNumber: { hidden: !overlays.moveNumber || !moveLabel, text: moveLabel },
    gameTitle: { hidden: !overlays.gameTitle || !title, text: title },
  };
}

// The annotations to draw: nothing when the arrows overlay is off, and an
// unknown color falls back to "success" instead of throwing mid-lesson.
export function annotationsToDraw(pointer, overlays, knownArrowColors, knownMarkerColors) {
  if (!overlays.arrows) return { arrows: [], markers: [] };
  const pick = (color, known) => (known.includes(color) ? color : "success");
  return {
    arrows: (pointer.arrows || []).map((a) => ({
      color: pick(a.color, knownArrowColors),
      from: a.from,
      to: a.to,
    })),
    markers: (pointer.markers || []).map((m) => ({ color: pick(m.color, knownMarkerColors), square: m.square })),
  };
}

// The from/to squares to highlight, or null when the lastMove overlay is off.
export function lastMoveToDraw(pointer, overlays) {
  return overlays.lastMove ? pointer.lastMove || null : null;
}

export function isBlack(orientation) {
  return orientation === "black";
}
