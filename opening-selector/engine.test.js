// Run with: node --test

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const E = require("./engine.js");

const sample = JSON.parse(
  fs.readFileSync(path.join(__dirname, "wayfinder", "assets", "opening-sample.json"), "utf8")
).openings;

function baseAnswers(overrides) {
  return Object.assign(
    {
      color: "White",
      rating: 2,
      studyTime: "30to60",
      depth: "Moderate",
      timeControls: ["Rapid"],
      style: E.defaultStyle(),
      longevity: "neutral"
    },
    overrides
  );
}

// ---- question flow ---------------------------------------------------------

test("buildSteps: Beginner/Intermediate asks 2 style axes, defaults the other 2", () => {
  var steps = E.buildSteps({ rating: 1 });
  assert.deepEqual(
    steps.filter((s) => s.indexOf("style:") === 0),
    ["style:riskTolerance", "style:tacticalVsPositional"]
  );
});

test("buildSteps: Advanced+ asks all 4 style axes", () => {
  var steps = E.buildSteps({ rating: 4 });
  assert.deepEqual(
    steps.filter((s) => s.indexOf("style:") === 0),
    ["style:tacticalVsPositional", "style:riskTolerance", "style:dynamicVsStatic", "style:forgivingVsPunishing"]
  );
});

test("buildSteps: firstMoves step comes right after color", () => {
  var steps = E.buildSteps({ rating: 2 });
  assert.equal(steps[0], "color");
  assert.equal(steps[1], "firstMoves");
});

test("isAdvancedPlus: true from Advanced (3) up, false below", () => {
  assert.equal(E.isAdvancedPlus({ rating: 2 }), false);
  assert.equal(E.isAdvancedPlus({ rating: 3 }), true);
  assert.equal(E.isAdvancedPlus({ rating: 5 }), true);
});

// ---- first move --------------------------------------------------------------

test("firstMoveOptionsFor: White gets e4/d4/c4/Nf3 plus an 'other' bucket", () => {
  var values = E.firstMoveOptionsFor("White").map((o) => o.value);
  assert.deepEqual(values, ["e4", "d4", "c4", "Nf3", "other"]);
});

test("firstMoveOptionsFor: Black gets exactly the 4 first moves that occur, no 'other' bucket", () => {
  var values = E.firstMoveOptionsFor("Black").map((o) => o.value);
  assert.deepEqual(values, ["e4", "d4", "Nf3", "c4"]);
});

test("movesOf: tokenizes a pgn into move tokens, ignoring move numbers", () => {
  assert.deepEqual(E.movesOf("1. d4 Nf6 2. c4 c5"), ["d4", "Nf6", "c4", "c5"]);
  assert.deepEqual(E.movesOf("1.Nh3"), ["Nh3"]);
  assert.deepEqual(E.movesOf("1. d4 Nf6 2. c4 c5 3. d5 b5 4. cxb5 a6"), ["d4", "Nf6", "c4", "c5", "d5", "b5", "cxb5", "a6"]);
});

// ---- scoring ----------------------------------------------------------------

test("scoreOpening: exact rating-band match scores higher than a distant one", () => {
  var answers = baseAnswers({ color: "White", rating: 1 });
  var italian = sample.find((o) => o.eco === "C50"); // ratingBand 1
  var ruyLopez = sample.find((o) => o.eco === "C60"); // ratingBand 4
  assert.ok(E.scoreOpening(italian, answers) > E.scoreOpening(ruyLopez, answers));
});

test("scoreOpening: style axes asked at the user's rating band outweigh defaulted ones", () => {
  // Beginner flow only asks riskTolerance + tacticalVsPositional; dynamicVsStatic/
  // forgivingVsPunishing are defaulted to 0 and should count for less.
  var answers = baseAnswers({ rating: 1, style: { tacticalVsPositional: 0, riskTolerance: 0, dynamicVsStatic: 0, forgivingVsPunishing: 0 } });
  var matchesAskedAxis = { ratingBand: 1, style: { tacticalVsPositional: 2, riskTolerance: 0, dynamicVsStatic: 0, forgivingVsPunishing: 0 }, healthAtHigherLevels: 0 };
  var matchesDefaultedAxis = { ratingBand: 1, style: { tacticalVsPositional: 0, riskTolerance: 0, dynamicVsStatic: 2, forgivingVsPunishing: 0 }, healthAtHigherLevels: 0 };
  assert.ok(E.scoreOpening(matchesDefaultedAxis, answers) > E.scoreOpening(matchesAskedAxis, answers));
});

test("scoreOpening: 'stays sound as I improve' rewards high healthAtHigherLevels", () => {
  var soundAnswers = baseAnswers({ longevity: "sound" });
  var indifferentAnswers = baseAnswers({ longevity: "now" });
  var opening = { ratingBand: 2, style: E.defaultStyle(), healthAtHigherLevels: 2 };
  assert.ok(E.scoreOpening(opening, soundAnswers) > E.scoreOpening(opening, indifferentAnswers));
});

// ---- study-time estimate -----------------------------------------------------

test("formatEstimate: short competency times render in days, naming the actual pace", () => {
  assert.equal(E.formatEstimate(3, "2plus"), "≈3 hours total — about 2 days at 2+ hours a day.");
});

test("formatEstimate: long competency times render in weeks, naming the actual pace", () => {
  assert.equal(E.formatEstimate(80, "30to60"), "≈80 hours total — about 15 weeks at 30-60 minutes a day.");
});

test("formatEstimate: falls back to a neutral total when no study time is stored", () => {
  assert.equal(E.formatEstimate(24), "≈24 hours total to competency.");
});

// ---- search -------------------------------------------------------------------

test("searchOpenings: empty query returns no results", () => {
  assert.deepEqual(E.searchOpenings("", sample), []);
  assert.deepEqual(E.searchOpenings("   ", sample), []);
});

test("searchOpenings: matches by substring anywhere in the name, case-insensitively", () => {
  var results = E.searchOpenings("queen", sample);
  assert.deepEqual(results.map((o) => o.name), ["Queen's Gambit"]);
});

test("searchOpenings: matches earlier in the name sort before matches later in the name", () => {
  var results = E.searchOpenings("defense", sample);
  assert.ok(results.length > 1);
  for (var i = 1; i < results.length; i++) {
    var prevIndex = results[i - 1].name.toLowerCase().indexOf("defense");
    var curIndex = results[i].name.toLowerCase().indexOf("defense");
    assert.ok(prevIndex <= curIndex);
  }
});

test("searchOpenings: caps results at the given limit", () => {
  var results = E.searchOpenings("e", sample, 2);
  assert.equal(results.length, 2);
});

test("searchOpeningFamilies: collapses same-named rows into one family, others attached as deeper", () => {
  // Real-world shape (wayfinder/assets/opening-catalog.json): many rows share
  // the exact same name — e.g. 8 different "Sicilian Defense: Closed" rows at
  // increasing PGN depth, differing only by ECO code — which used to make the
  // search dropdown look like the same result repeated with nothing to tell
  // them apart.
  var shallow = { name: "Sicilian Defense: Closed", eco: "B23", color: "Black", pgn: "1. e4 c5 2. Nc3" };
  var medium = { name: "Sicilian Defense: Closed", eco: "B24", color: "Black", pgn: "1. e4 c5 2. Nc3 Nc6 3. g3" };
  var deep = { name: "Sicilian Defense: Closed", eco: "B25", color: "Black", pgn: "1. e4 c5 2. Nc3 Nc6 3. g3 g6 4. Bg2" };
  var unrelated = { name: "French Defense", eco: "C00", color: "Black", pgn: "1. e4 e6" };

  var families = E.searchOpeningFamilies("sicilian", [medium, unrelated, deep, shallow]);

  assert.equal(families.length, 1);
  assert.equal(families[0].opening, shallow);
  assert.deepEqual(families[0].deeper.map((d) => d.opening), [medium, deep]);
});

test("searchOpeningFamilies: distinct families stay separate and keep search-relevance order", () => {
  var najdorf = { name: "Sicilian Defense: Najdorf Variation", eco: "B90", color: "Black", pgn: "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6" };
  var sicilian = { name: "Sicilian Defense", eco: "B20", color: "Black", pgn: "1. e4 c5" };

  var families = E.searchOpeningFamilies("sicilian", [najdorf, sicilian]);

  assert.deepEqual(families.map((f) => f.opening), [sicilian, najdorf]);
  assert.deepEqual(families[0].deeper, []);
  assert.deepEqual(families[1].deeper, []);
});

test("searchOpeningFamilies: limit caps the number of families, not raw rows", () => {
  var shallow = { name: "Sicilian Defense: Closed", eco: "B23", color: "Black", pgn: "1. e4 c5 2. Nc3" };
  var deeper1 = { name: "Sicilian Defense: Closed", eco: "B24", color: "Black", pgn: "1. e4 c5 2. Nc3 Nc6 3. g3" };
  var deeper2 = { name: "Sicilian Defense: Closed", eco: "B25", color: "Black", pgn: "1. e4 c5 2. Nc3 Nc6 3. g3 g6" };
  // Matches "sicilian" later in the name (not at index 0 like the others
  // above), so it reliably sorts after them regardless of name-length
  // tie-breaking — isolating the thing this test actually checks (the
  // families list, not raw rows, gets capped).
  var other = { name: "English Opening: Sicilian Reversed", eco: "A15", color: "White", pgn: "1. Nf3" };

  var families = E.searchOpeningFamilies("sicilian", [shallow, deeper1, deeper2, other], 1);
  assert.equal(families.length, 1);
  assert.equal(families[0].opening, shallow);
  assert.deepEqual(families[0].deeper.map((d) => d.opening), [deeper1, deeper2]);
});

// ---- persisted answers ----------------------------------------------------------

function fakeStorage(initial) {
  var store = Object.assign({}, initial);
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem: function (key, value) {
      store[key] = String(value);
    }
  };
}

test("loadPersistedAnswers: empty storage yields an empty object", () => {
  assert.deepEqual(E.loadPersistedAnswers(fakeStorage()), {});
});

test("loadPersistedAnswers: tolerates corrupt JSON instead of throwing", () => {
  var storage = fakeStorage();
  storage.setItem(E.STORAGE_KEY, "{not json");
  assert.deepEqual(E.loadPersistedAnswers(storage), {});
});

test("savePersistedAnswers + loadPersistedAnswers: round-trips exactly the persistable fields", () => {
  var storage = fakeStorage();
  var answers = baseAnswers({ color: "Black", firstMoves: ["e4"] });
  E.savePersistedAnswers(storage, answers);
  assert.deepEqual(E.loadPersistedAnswers(storage), answers);
});

test("savePersistedAnswers: drops keys outside the known answer fields", () => {
  var storage = fakeStorage();
  E.savePersistedAnswers(storage, { color: "White", bogus: "nope" });
  assert.deepEqual(E.loadPersistedAnswers(storage), { color: "White" });
});

// ---- repertoire (wayfinder/tickets/0014) ------------------------------------

const R = require("./repertoire.js");

function repertoireAnswers(overrides) {
  return baseAnswers(Object.assign({ firstMoves: ["e4"] }, overrides));
}

function allLines() {
  const lines = [];
  Object.keys(R).forEach((color) => {
    Object.keys(R[color]).forEach((move) => {
      R[color][move].forEach((entry) => {
        (entry.options || [entry]).forEach((option) => {
          lines.push({ color, move, pgn: option.pgn });
          (option.tries || []).forEach((t) => lines.push({ color, move, pgn: t.pgn }));
        });
      });
    });
  });
  return lines;
}

test("repertoire data: every line is legal and starts with its section's first move", async () => {
  const { Chess } = await import("../opening-trainer/vendor/chess-js/chess.js");
  allLines().forEach(({ move, pgn }) => {
    const game = new Chess();
    const moves = E.movesOf(pgn);
    moves.forEach((san) => {
      assert.doesNotThrow(() => game.move(san, { strict: true }), pgn + " -> " + san);
    });
    if (move !== "other") assert.equal(moves[0], move, pgn);
  });
});

test("repertoire data: White lines actually meet the reply their branch names", () => {
  const replies = { e5: ["e5"], c5: ["c5"], e6: ["e6"], c6: ["c6"], d5: ["d5"], pirc: ["d6", "g6"], nf6: ["Nf6"] };
  R.White.e4.forEach((branch) => {
    branch.options.forEach((option) => {
      assert.ok(replies[branch.id].includes(E.movesOf(option.pgn)[1]), branch.id + ": " + option.pgn);
    });
  });
});

test("buildRepertoire: White 1.e4 gets a line against every main Black reply", () => {
  const [group] = E.buildRepertoire(repertoireAnswers(), "Rapid", R);
  assert.deepEqual(group.slots.map((s) => s.id), ["e5", "c5", "e6", "c6", "d5", "pirc", "nf6"]);
  group.slots.forEach((slot) => assert.ok(slot.chosen.option.pgn.startsWith("1. e4 ")));
});

test("buildRepertoire: Black gets one defence, with White's systems, per White first move", () => {
  const answers = repertoireAnswers(E.withColor({ color: "White" }, "Black"));
  const groups = E.buildRepertoire(answers, "Rapid", R);
  assert.deepEqual(groups.map((g) => g.firstMove.value), ["e4", "d4", "Nf3", "c4"]);
  groups.forEach((group) => {
    assert.equal(group.slots.length, 1);
    assert.ok(group.slots[0].chosen.option.tries.length >= 2);
  });
});

test("buildRepertoire: every slot is filled for every level, depth and time control", () => {
  ["White", "Black"].forEach((color) => {
    [1, 2, 3, 4, 5].forEach((rating) => {
      ["Shallow", "Moderate", "Deep"].forEach((depth) => {
        E.TIME_CONTROL_OPTIONS.forEach((tc) => {
          const answers = repertoireAnswers({
            color, rating, depth,
            firstMoves: E.firstMoveOptionsFor(color).map((o) => o.value)
          });
          E.buildRepertoire(answers, tc, R).forEach((group) => {
            group.slots.forEach((slot) => assert.ok(slot.chosen, color + " " + slot.key));
          });
        });
      });
    });
  });
});

test("buildRepertoire: Advanced+ with Shallow tolerance avoids Deep lines where any alternative exists", () => {
  const [group] = E.buildRepertoire(repertoireAnswers({ rating: 4, depth: "Shallow" }), "Rapid", R);
  group.slots.forEach((slot) => {
    const everyOptionTooDeep = [slot.chosen, ...slot.alternatives].every((e) => e.limitation);
    if (!everyOptionTooDeep) assert.equal(slot.chosen.limitation, null, slot.key);
  });
});

test("buildRepertoire: style answers change the suggestions", () => {
  const pick = (value) => {
    const style = { tacticalVsPositional: value, riskTolerance: value, dynamicVsStatic: value, forgivingVsPunishing: value };
    const [group] = E.buildRepertoire(repertoireAnswers({ rating: 3, depth: "Deep", style }), "Rapid", R);
    return group.slots.map((s) => s.chosen.option.name);
  };
  assert.notDeepEqual(pick(-2), pick(2));
});

test("buildRepertoire: a saved pick replaces the suggestion for that slot only", () => {
  const before = E.buildRepertoire(repertoireAnswers(), "Rapid", R)[0].slots;
  const target = before[1];
  const name = target.alternatives[0].option.name;
  const after = E.buildRepertoire(repertoireAnswers({ picks: { [target.key]: name } }), "Rapid", R)[0].slots;
  assert.equal(after[1].chosen.option.name, name);
  assert.equal(after[1].suggestedName, target.suggestedName);
  assert.equal(after[0].chosen.option.name, before[0].chosen.option.name);
});

test("withColor: switching to Black selects all of White's first moves; switching back clears them", () => {
  const black = E.withColor({ color: "White", firstMoves: ["other"], rating: 2 }, "Black");
  assert.deepEqual(black.firstMoves, ["e4", "d4", "Nf3", "c4"]);
  assert.equal(black.rating, 2);
  assert.deepEqual(E.withColor(black, "White").firstMoves, []);
});

test("hasAllAnswers: false until every step is answered with a valid first move", () => {
  const full = repertoireAnswers();
  assert.equal(E.hasAllAnswers(full), true);
  assert.equal(E.hasAllAnswers({}), false);
  assert.equal(E.hasAllAnswers(Object.assign({}, full, { color: "Black", firstMoves: ["other"] })), false);
});

test("buildRationale: never claims a style match the player didn't state", () => {
  const sharp = { style: { tacticalVsPositional: 2, riskTolerance: 2, dynamicVsStatic: 2, forgivingVsPunishing: 2 }, healthAtHigherLevels: 0, estimatedHoursToCompetency: 10 };
  const calm = { tacticalVsPositional: -2, riskTolerance: -2, dynamicVsStatic: -2, forgivingVsPunishing: -2 };
  assert.doesNotMatch(E.buildRationale(sharp, baseAnswers({ style: calm })), /matching your style/);
});

test("buildRationale: 'no preference' is never reported as a style match, and ends with one period", () => {
  const line = R.White.e4[0].options[0];
  const text = E.buildRationale(line, baseAnswers());
  assert.doesNotMatch(text, /matching your style/);
  assert.match(text, /[^.]\.$/);
});

test("analysisUrl: encodes check marks in the move list", () => {
  assert.equal(E.analysisUrl("1. d4 Nf6 2. c4 e6 3. Nc3 Bb4+"), "https://lichess.org/analysis/pgn/d4_Nf6_c4_e6_Nc3_Bb4%2B");
});
