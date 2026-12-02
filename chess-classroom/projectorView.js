// projectorView.js — what the projector tab should show for a sync pointer
// and the overlay prefs, as plain data. projector.js only paints this.

import { DEFAULT_BOARD_COLORS } from "./syncProtocol.js";

// Ready-made square color pairs offered in the settings dialog; `labelKey`
// is the i18n key of the preset's name.
export const BOARD_COLOR_PRESETS = [
  { id: "Wood", labelKey: "boardThemeWood", ...DEFAULT_BOARD_COLORS },
  { id: "Green", labelKey: "boardThemeGreen", light: "#eeeed2", dark: "#769656" },
  { id: "Blue", labelKey: "boardThemeBlue", light: "#dee3e6", dark: "#8ca2ad" },
  { id: "Grey", labelKey: "boardThemeGrey", light: "#e6e6e6", dark: "#8f8f8f" },
];

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// The projector board's square colors from the overlay prefs. Anything that
// isn't a #rrggbb color (hand-edited storage, an older teacher tab) falls back
// to the default, so it can never end up as an arbitrary CSS value.
export function boardColors(overlays) {
  const pick = (value, fallback) => (HEX_COLOR.test(value) ? value.toLowerCase() : fallback);
  return {
    light: pick(overlays.boardLight, DEFAULT_BOARD_COLORS.light),
    dark: pick(overlays.boardDark, DEFAULT_BOARD_COLORS.dark),
  };
}

// Which preset (if any) the given colors are, for highlighting its swatch.
export function matchingPreset(colors) {
  const preset = BOARD_COLOR_PRESETS.find((p) => p.light === colors.light && p.dark === colors.dark);
  return preset ? preset.id : null;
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
