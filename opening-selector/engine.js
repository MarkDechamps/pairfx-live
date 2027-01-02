// Wayfinder — Chess Opening Advisor
// Pure question-flow + scoring/filtering engine, per wayfinder/map.md and tickets 0001-0004.
// No DOM in here — kept separate from app.js so it can be unit-tested with `node --test`.

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Engine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var RATING_OPTIONS = [
    { value: 1, label: "Beginner", sub: "Just learning the rules / new to openings" },
    { value: 2, label: "Intermediate", sub: "Comfortable with the rules, played a fair number of games, no formal rating" },
    { value: 3, label: "Advanced", sub: "Regular/club player, solid tactics, but limited deep opening theory" },
    { value: 4, label: "Expert", sub: "FIDE rating 2000+" },
    { value: 5, label: "Master", sub: "FIDE Master (FM) title or higher, or FIDE rating 2300+" }
  ];

  var STUDY_TIME_OPTIONS = [
    { value: "under30", label: "Under 30 min/day", hoursPerDay: 0.4, paceLabel: "under 30 minutes a day" },
    { value: "30to60", label: "30-60 min/day", hoursPerDay: 0.75, paceLabel: "30-60 minutes a day" },
    { value: "1to2", label: "1-2 hours/day", hoursPerDay: 1.5, paceLabel: "1-2 hours a day" },
    { value: "2plus", label: "2+ hours/day", hoursPerDay: 2.5, paceLabel: "2+ hours a day" }
  ];

  // Only these fields are ever saved to/loaded from local storage — a
  // whitelist, not just "whatever's in state.answers", so a future stray key
  // in app.js's state can never leak into (or crash) persisted data.
  var PERSISTED_ANSWER_KEYS = [
    "color", "firstMoves", "rating", "studyTime", "depth", "timeControls", "style", "longevity", "picks"
  ];
  var STORAGE_KEY = "wayfinder:wizardAnswers";

  var DEPTH_OPTIONS = [
    { value: "Shallow", label: "Shallow", sub: "General understanding, few forced moves" },
    { value: "Moderate", label: "Moderate", sub: "Main lines plus typical plans" },
    { value: "Deep", label: "Deep", sub: "Long, precise theoretical lines" }
  ];
  var DEPTH_RANK = { Shallow: 1, Moderate: 2, Deep: 3 };

  var TIME_CONTROL_OPTIONS = ["Bullet/Blitz", "Rapid", "Classical/Correspondence"];

  var LONGEVITY_OPTIONS = [
    { value: "sound", label: "Stays sound as I improve", sub: "Even if it's less punchy right now" },
    { value: "neutral", label: "No strong preference" },
    { value: "now", label: "Best fit for right now", sub: "I'll switch later if I outgrow it" }
  ];

  var STYLE_AXES = {
    tacticalVsPositional: {
      question: "Do you prefer general understanding, or memorizing precise lines?",
      negLabel: "General understanding",
      posLabel: "Memorizing precise lines",
      negDesc: "calm, positional play",
      posDesc: "sharp, tactical play"
    },
    riskTolerance: {
      question: "Calm and solid chess — or sharp and attacking?",
      negLabel: "Calm and solid",
      posLabel: "Sharp and attacking",
      negDesc: "solid, safe structures",
      posDesc: "sharp, gambit-friendly play"
    },
    dynamicVsStatic: {
      question: "Do you prefer imbalanced, initiative-chasing positions, or stable long-term structures?",
      negLabel: "Stable, long-term",
      posLabel: "Imbalanced, initiative-chasing",
      negDesc: "stable, static structures",
      posDesc: "dynamic, imbalanced structures"
    },
    forgivingVsPunishing: {
      question: "How much margin for error do you want after a mistake?",
      negLabel: "Forgiving of mistakes",
      posLabel: "Punishing of mistakes",
      negDesc: "forgiving lines that stay recoverable",
      posDesc: "razor-sharp lines that punish inaccuracy"
    }
  };

  function movesOf(pgn) {
    return pgn.replace(/\d+\.\s*/g, "").trim().split(/\s+/).filter(Boolean);
  }

  var WHITE_NAMED_FIRST_MOVES = ["e4", "d4", "c4", "Nf3"];
  var BLACK_FIRST_MOVE_OPTIONS = ["e4", "d4", "Nf3", "c4"];

  function firstMoveOptionsFor(color) {
    if (color === "Black") {
      return BLACK_FIRST_MOVE_OPTIONS.map(function (move) {
        return { value: move, label: "1. " + move };
      });
    }
    var options = WHITE_NAMED_FIRST_MOVES.map(function (move) {
      return { value: move, label: "1. " + move };
    });
    options.push({ value: "other", label: "Other / flank openings" });
    return options;
  }

  function isAdvancedPlus(answers) {
    return answers.rating != null && answers.rating >= 3;
  }

  function styleAxesForFlow(answers) {
    if (answers.rating != null && answers.rating <= 2) {
      return ["riskTolerance", "tacticalVsPositional"];
    }
    return ["tacticalVsPositional", "riskTolerance", "dynamicVsStatic", "forgivingVsPunishing"];
  }

  function buildSteps(answers) {
    var steps = ["color", "firstMoves", "rating", "studyTime", "depth", "timeControls"];
    styleAxesForFlow(answers).forEach(function (axis) {
      steps.push("style:" + axis);
    });
    steps.push("longevity");
    return steps;
  }

  function defaultStyle() {
    return { tacticalVsPositional: 0, riskTolerance: 0, dynamicVsStatic: 0, forgivingVsPunishing: 0 };
  }

  // Axes explicitly asked score at full weight; axes defaulted to the neutral
  // midpoint (skipped at Beginner/Intermediate) score at reduced weight, since
  // "0" there is an assumption, not a stated preference.
  var ASKED_AXIS_WEIGHT = 1;
  var DEFAULTED_AXIS_WEIGHT = 0.4;

  function longevityWeight(longevity) {
    if (longevity === "sound") return 1.5;
    if (longevity === "now") return 0;
    return 0.5; // "no strong preference" — mild default lean toward durability as a tiebreak
  }

  function scoreOpening(opening, answers) {
    var askedAxes = styleAxesForFlow(answers);
    var score = 0;

    score -= Math.abs(opening.ratingBand - answers.rating);

    Object.keys(STYLE_AXES).forEach(function (axisId) {
      var weight = askedAxes.indexOf(axisId) !== -1 ? ASKED_AXIS_WEIGHT : DEFAULTED_AXIS_WEIGHT;
      score -= weight * Math.abs(opening.style[axisId] - answers.style[axisId]);
    });

    score += longevityWeight(answers.longevity) * opening.healthAtHigherLevels;

    return score;
  }

  function hoursPerDayFor(studyTimeValue) {
    var match = STUDY_TIME_OPTIONS.filter(function (o) { return o.value === studyTimeValue; })[0];
    return match ? match.hoursPerDay : 1;
  }

  function paceLabelFor(studyTimeValue) {
    var match = STUDY_TIME_OPTIONS.filter(function (o) { return o.value === studyTimeValue; })[0];
    return match ? match.paceLabel : null;
  }

  // studyTimeValue is optional — the search screen (wayfinder/tickets/0013)
  // calls this without one when the user has never touched the wizard and so
  // has no stored study time, getting a neutral total instead of a fabricated
  // pace.
  function formatEstimate(hoursToCompetency, studyTimeValue) {
    var totalHours = Math.round(hoursToCompetency);
    var totalPhrase = "≈" + totalHours + " hour" + (totalHours === 1 ? "" : "s") + " total";
    var pace = paceLabelFor(studyTimeValue);
    if (!pace) return totalPhrase + " to competency.";

    var hoursPerDay = hoursPerDayFor(studyTimeValue);
    var days = Math.max(1, Math.ceil(hoursToCompetency / hoursPerDay));
    var timePhrase;
    if (days < 14) {
      timePhrase = "about " + days + " day" + (days === 1 ? "" : "s");
    } else {
      timePhrase = "about " + Math.round(days / 7) + " weeks";
    }
    return totalPhrase + " — " + timePhrase + " at " + pace + ".";
  }

  function ratingLabelFor(band) {
    var match = RATING_OPTIONS.filter(function (o) { return o.value === band; })[0];
    return match ? match.label : String(band);
  }

  function buildRationale(opening, answers) {
    var askedAxes = styleAxesForFlow(answers);
    var timeEstimate = formatEstimate(opening.estimatedHoursToCompetency, answers.studyTime);
    var lead;

    if (answers.longevity === "sound" && opening.healthAtHigherLevels >= 1) {
      lead = "A mainstay that stays sound as you improve";
    } else {
      var best = null; // closest strongly-flavoured axis the player agrees with
      askedAxes.forEach(function (axisId) {
        var val = opening.style[axisId];
        var wanted = answers.style[axisId];
        if (val * wanted <= 0) return; // never claim a match the player didn't state
        var diff = Math.abs(val - wanted);
        if (!best || diff < best.diff) best = { axisId: axisId, val: val, diff: diff };
      });
      if (best) {
        var axis = STYLE_AXES[best.axisId];
        lead = "Leans " + (best.val >= 1 ? axis.posDesc : axis.negDesc) + ", matching your style";
      } else {
        lead = "A solid fit for your rating level";
      }
    }

    return lead + " — " + timeEstimate;
  }

  // Name-only substring search over the full catalog (wayfinder/tickets/0013)
  // — filter-free, no color/rating/style gating. Matches earlier in the name
  // rank first (typing "najdorf" should surface the Najdorf line above a
  // family whose name merely contains "najdorf" further in), tied names
  // broken by shorter-then-alphabetical so a family root outranks its own
  // longer sub-variation names.
  var DEFAULT_SEARCH_LIMIT = 20;

  function searchOpenings(query, openings, limit) {
    var q = (query || "").trim().toLowerCase();
    if (!q) return [];
    return openings
      .map(function (o) { return { opening: o, index: o.name.toLowerCase().indexOf(q) }; })
      .filter(function (entry) { return entry.index !== -1; })
      .sort(function (a, b) {
        if (a.index !== b.index) return a.index - b.index;
        if (a.opening.name.length !== b.opening.name.length) return a.opening.name.length - b.opening.name.length;
        return a.opening.name < b.opening.name ? -1 : a.opening.name > b.opening.name ? 1 : 0;
      })
      .slice(0, limit || DEFAULT_SEARCH_LIMIT)
      .map(function (entry) { return entry.opening; });
  }

  // Same search, but collapses matches sharing the exact same name into one
  // family (root = shallowest PGN, deeper = the rest, sorted shallow-to-deep)
  // before capping at `limit` — otherwise typing e.g. "Sicilian" surfaces the
  // same family name many times over with nothing but an ECO code to tell
  // them apart (the catalog genuinely has several distinct PGNs sharing one
  // exact name — see engine.test.js). Deliberately *exact*-name grouping,
  // not a family-root-prefix grouping — that would also merge e.g. "Sicilian Defense" with
  // "Sicilian Defense: Najdorf Variation", which is wrong here: those are meaningfully different results a
  // searcher can already tell apart by name, and merging them would bury the
  // exact one they typed for under an unrelated sibling's info.
  function searchOpeningFamilies(query, openings, limit) {
    var matches = searchOpenings(query, openings, Infinity);
    var order = [];
    var byName = {};
    matches.forEach(function (opening, rank) {
      var family = byName[opening.name];
      if (!family) {
        byName[opening.name] = { opening: opening, deeper: [], rank: rank };
        order.push(opening.name);
        return;
      }
      if (movesOf(opening.pgn).length < movesOf(family.opening.pgn).length) {
        family.deeper.push({ opening: family.opening });
        family.opening = opening;
      } else {
        family.deeper.push({ opening: opening });
      }
      family.rank = Math.min(family.rank, rank);
    });
    return order
      .map(function (name) { return byName[name]; })
      .sort(function (a, b) { return a.rank - b.rank; })
      .slice(0, limit || DEFAULT_SEARCH_LIMIT)
      .map(function (family) {
        var deeper = family.deeper.slice().sort(function (a, b) {
          return movesOf(a.opening.pgn).length - movesOf(b.opening.pgn).length;
        });
        return { opening: family.opening, deeper: deeper };
      });
  }

  // Reads/writes the wizard's answers via an injected storage object (real
  // usage passes window.localStorage; tests inject an in-memory fake) so
  // this stays a pure function of its arguments like the rest of engine.js —
  // wayfinder/tickets/0012.
  function loadPersistedAnswers(storage) {
    if (!storage) return {};
    var raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return {};
    }
    if (!raw) return {};
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return {};
    }
    if (!parsed || typeof parsed !== "object") return {};
    var result = {};
    PERSISTED_ANSWER_KEYS.forEach(function (key) {
      if (parsed[key] !== undefined) result[key] = parsed[key];
    });
    return result;
  }

  function savePersistedAnswers(storage, answers) {
    if (!storage) return;
    var toStore = {};
    PERSISTED_ANSWER_KEYS.forEach(function (key) {
      if (answers[key] !== undefined) toStore[key] = answers[key];
    });
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch (e) {
      // Storage unavailable/full/disabled — persistence is a convenience,
      // never a requirement for the app to function.
    }
  }

  // ---- repertoire (wayfinder/tickets/0014) ---------------------------------
  // The player only chooses their own moves, so the result has one slot per
  // choice the *opponent* can make, each filled with the best-fitting line.

  var CONSISTENCY_BONUS = 0.75; // slight: breaks near-ties, never overrides fit

  var BLITZ = "Bullet/Blitz";

  // White picks a line per Black reply; Black picks one defence per White
  // first move (its `tries` then cover White's systems inside it).
  function slotsFor(color, firstMove, repertoire) {
    var entries = repertoire[color][firstMove] || [];
    if (color === "Black") {
      return [{ id: "defence", vs: "1. " + firstMove, options: entries }];
    }
    return entries;
  }

  // Same hard filters as before (ticket 0003): depth tolerance only bites for
  // Advanced+, and deep theory is never a Bullet/Blitz pick.
  function limitationOf(option, answers, timeControl) {
    if (isAdvancedPlus(answers) && DEPTH_RANK[option.depthOfTheory] > DEPTH_RANK[answers.depth]) {
      return "Needs more theory than you said you want to learn.";
    }
    if (timeControl === BLITZ && option.depthOfTheory === "Deep") {
      return "Heavy theory for Bullet/Blitz.";
    }
    return null;
  }

  function pickKey(color, firstMove, slotId) {
    return color + "|" + firstMove + "|" + slotId;
  }

  function buildRepertoire(answers, timeControl, repertoire) {
    var style = answers.style || defaultStyle();
    var scoring = Object.assign({}, answers, { style: style });
    var picks = answers.picks || {};
    var slots = [];
    var chosenMoves = firstMoveOptionsFor(answers.color).filter(function (opt) {
      return (answers.firstMoves || []).indexOf(opt.value) !== -1;
    });

    chosenMoves.forEach(function (move) {
      slotsFor(answers.color, move.value, repertoire).forEach(function (slot) {
        var ranked = slot.options
          .map(function (option) {
            return {
              option: option,
              score: scoreOpening(option, scoring),
              limitation: limitationOf(option, scoring, timeControl)
            };
          })
          .sort(function (a, b) {
            return (a.limitation ? 1 : 0) - (b.limitation ? 1 : 0) || b.score - a.score;
          });
        slots.push({
          firstMove: move,
          id: slot.id,
          vs: slot.vs,
          key: pickKey(answers.color, move.value, slot.id),
          ranked: ranked
        });
      });
    });

    // Second pass: nudge towards set-ups already used elsewhere. Judged
    // against the first-pass winners so the result doesn't depend on order.
    var firstPass = slots.map(function (slot) { return slot.ranked[0].option.group; });
    slots.forEach(function (slot, i) {
      slot.ranked.forEach(function (entry) {
        var shared = entry.option.group && firstPass.some(function (group, j) {
          return j !== i && group === entry.option.group;
        });
        if (shared) entry.score += CONSISTENCY_BONUS;
      });
      slot.ranked.sort(function (a, b) {
        return (a.limitation ? 1 : 0) - (b.limitation ? 1 : 0) || b.score - a.score;
      });

      var suggested = slot.ranked[0];
      var picked = slot.ranked.filter(function (e) { return e.option.name === picks[slot.key]; })[0];
      slot.chosen = picked || suggested;
      slot.suggestedName = suggested.option.name;
      slot.alternatives = slot.ranked.filter(function (e) { return e !== slot.chosen; });
    });

    return chosenMoves.map(function (move) {
      return {
        firstMove: move,
        slots: slots.filter(function (slot) { return slot.firstMove === move; })
      };
    });
  }

  // Switching sides invalidates the first-move answer. Black can't choose what
  // White opens with, so starts with all of them selected.
  function withColor(answers, color) {
    if (answers.color === color) return answers;
    return Object.assign({}, answers, {
      color: color,
      firstMoves: color === "Black" ? BLACK_FIRST_MOVE_OPTIONS.slice() : []
    });
  }

  function hasAllAnswers(answers) {
    return buildSteps(answers).every(function (step) {
      if (step.indexOf("style:") === 0) return !!answers.style;
      var value = answers[step];
      if (step === "firstMoves") {
        return firstMoveOptionsFor(answers.color).some(function (opt) {
          return (value || []).indexOf(opt.value) !== -1;
        });
      }
      return Array.isArray(value) ? value.length > 0 : value !== undefined;
    });
  }

  function analysisUrl(pgn) {
    return "https://lichess.org/analysis/pgn/" + movesOf(pgn).map(encodeURIComponent).join("_");
  }

  return {
    RATING_OPTIONS: RATING_OPTIONS,
    STUDY_TIME_OPTIONS: STUDY_TIME_OPTIONS,
    DEPTH_OPTIONS: DEPTH_OPTIONS,
    DEPTH_RANK: DEPTH_RANK,
    TIME_CONTROL_OPTIONS: TIME_CONTROL_OPTIONS,
    LONGEVITY_OPTIONS: LONGEVITY_OPTIONS,
    STYLE_AXES: STYLE_AXES,
    movesOf: movesOf,
    firstMoveOptionsFor: firstMoveOptionsFor,
    isAdvancedPlus: isAdvancedPlus,
    styleAxesForFlow: styleAxesForFlow,
    buildSteps: buildSteps,
    defaultStyle: defaultStyle,
    scoreOpening: scoreOpening,
    hoursPerDayFor: hoursPerDayFor,
    formatEstimate: formatEstimate,
    ratingLabelFor: ratingLabelFor,
    buildRationale: buildRationale,
    buildRepertoire: buildRepertoire,
    withColor: withColor,
    hasAllAnswers: hasAllAnswers,
    analysisUrl: analysisUrl,
    searchOpenings: searchOpenings,
    searchOpeningFamilies: searchOpeningFamilies,
    STORAGE_KEY: STORAGE_KEY,
    loadPersistedAnswers: loadPersistedAnswers,
    savePersistedAnswers: savePersistedAnswers
  };
});
