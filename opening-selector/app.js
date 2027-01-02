// Wayfinder — Chess Opening Advisor
// UI/DOM layer only — question-flow and scoring logic live in engine.js.

(function () {
  "use strict";

  var DATA_URL = "wayfinder/assets/opening-catalog.json";
  var E = window.Engine;

  var state = {
    data: null,
    mode: null, // null = start screen, "wizard", or "search"
    answers: {},
    stepIndex: 0,
    styleTouched: {},
    searchQuery: "",
    searchSelected: null,
    searchCaret: null,
    activeTimeControl: null,
    openAlternatives: {}
  };

  var appEl = document.getElementById("app");
  var rankEl = document.getElementById("rank");
  var footnoteEl = document.getElementById("data-footnote");

  // ---- answer persistence (wayfinder/tickets/0012) ------------------------

  function loadAnswersFromStorage() {
    var persisted = E.loadPersistedAnswers(window.localStorage);
    state.answers = persisted;
    state.styleTouched = {};
    // A persisted style axis was, by definition, explicitly set on a past
    // visit — mark it touched so its step shows the remembered value
    // pre-selected instead of looking untouched.
    if (persisted.style) {
      Object.keys(persisted.style).forEach(function (axisId) {
        state.styleTouched[axisId] = true;
      });
    }
  }

  function persistAnswers() {
    E.savePersistedAnswers(window.localStorage, state.answers);
  }

  loadAnswersFromStorage();

  function currentSteps() {
    return E.buildSteps(state.answers);
  }

  // ---- rendering: progress rank -------------------------------------------

  function renderProgress() {
    var steps = currentSteps();
    var total = 8; // one visual "rank" of 8 squares, scaled regardless of true step count
    var fraction = Math.min(state.stepIndex / steps.length, 1);
    var filled = Math.round(fraction * total);
    var squares = rankEl.querySelectorAll(".rank-square");
    squares.forEach(function (sq, i) {
      sq.classList.toggle("is-filled", i < filled);
    });
  }

  function resetProgress() {
    var squares = rankEl.querySelectorAll(".rank-square");
    squares.forEach(function (sq) { sq.classList.remove("is-filled"); });
  }

  // ---- rendering: question steps ------------------------------------------

  function clearApp() {
    appEl.innerHTML = "";
  }

  function makeBackButton() {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "step-back";
    btn.textContent = "← Back";
    if (state.stepIndex === 0) {
      btn.addEventListener("click", function () {
        state.mode = null;
        render();
      });
      return btn;
    }
    btn.addEventListener("click", function () {
      state.stepIndex -= 1;
      render();
    });
    return btn;
  }

  // No back button — used directly by the start/search screens, which have
  // their own back semantics instead of the wizard's "previous question" one.
  function makeCardShell(eyebrow, questionText, hint) {
    var card = document.createElement("div");
    card.className = "card";

    var eb = document.createElement("p");
    eb.className = "eyebrow";
    eb.textContent = eyebrow;
    card.appendChild(eb);

    var h1 = document.createElement("h1");
    h1.className = "question";
    h1.textContent = questionText;
    card.appendChild(h1);

    if (hint) {
      var p = document.createElement("p");
      p.className = "question-hint";
      p.textContent = hint;
      card.appendChild(p);
    }
    return card;
  }

  function makeCard(eyebrow, questionText, hint) {
    var card = makeCardShell(eyebrow, questionText, hint);
    card.insertBefore(makeBackButton(), card.firstChild);
    return card;
  }

  function renderContinueRow(isEnabled, onContinue) {
    var row = document.createElement("div");
    row.className = "continue-row";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn";
    btn.textContent = "Continue";
    btn.disabled = !isEnabled;
    btn.addEventListener("click", onContinue);
    row.appendChild(btn);
    return row;
  }

  function renderChoiceStep(opts) {
    // opts: { eyebrow, question, hint, key, choices: [{value,label,sub}], columns }
    var card = makeCard(opts.eyebrow, opts.question, opts.hint);
    var list = document.createElement("div");
    list.className = "options" + (opts.columns ? " grid-2" : "");
    var current = state.answers[opts.key];

    opts.choices.forEach(function (choice) {
      var tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile" + (current === choice.value ? " is-selected" : "");
      var label = document.createElement("span");
      label.className = "tile-label";
      label.textContent = choice.label;
      tile.appendChild(label);
      if (choice.sub) {
        var sub = document.createElement("span");
        sub.className = "tile-sub";
        sub.textContent = choice.sub;
        tile.appendChild(sub);
      }
      tile.setAttribute("aria-pressed", String(current === choice.value));
      tile.addEventListener("click", function () {
        if (opts.key === "color") state.answers = E.withColor(state.answers, choice.value);
        state.answers[opts.key] = choice.value;
        persistAnswers();
        render();
      });
      list.appendChild(tile);
    });

    card.appendChild(list);
    card.appendChild(renderContinueRow(current !== undefined, function () {
      state.stepIndex += 1;
      render();
    }));
    appEl.appendChild(card);
  }

  function renderColorStep() {
    renderChoiceStep({
      eyebrow: "Step 1",
      question: "Which side do you want an opening for?",
      key: "color",
      columns: true,
      choices: [
        { value: "White", label: "White" },
        { value: "Black", label: "Black" }
      ]
    });
  }

  function renderFirstMovesStep() {
    var isBlack = state.answers.color === "Black";
    var card = makeCard(
      "First move(s)",
      isBlack
        ? "Which first moves do you want to be ready for?"
        : "Which first move do you want to play?",
      isBlack
        ? "White decides this, not you — so all are selected. You'll get a defence against each one."
        : "Pick your move (or a few). You'll get an answer to every main Black reply to it."
    );
    var list = document.createElement("div");
    list.className = "options";
    var selected = state.answers.firstMoves ? state.answers.firstMoves.slice() : [];

    E.firstMoveOptionsFor(state.answers.color).forEach(function (opt) {
      var tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile" + (selected.indexOf(opt.value) !== -1 ? " is-selected" : "");
      var label = document.createElement("span");
      label.className = "tile-label";
      label.textContent = opt.label;
      tile.appendChild(label);
      tile.addEventListener("click", function () {
        var idx = selected.indexOf(opt.value);
        if (idx === -1) selected.push(opt.value);
        else selected.splice(idx, 1);
        state.answers.firstMoves = selected;
        persistAnswers();
        render();
      });
      list.appendChild(tile);
    });

    card.appendChild(list);
    card.appendChild(renderContinueRow(selected.length > 0, function () {
      state.stepIndex += 1;
      render();
    }));

    appEl.appendChild(card);
  }

  function renderRatingStep() {
    renderChoiceStep({
      eyebrow: "Rating",
      question: "How would you describe your current level?",
      key: "rating",
      choices: E.RATING_OPTIONS
    });
  }

  function renderStudyTimeStep() {
    renderChoiceStep({
      eyebrow: "Study time",
      question: "How much time can you put into studying an opening each day?",
      key: "studyTime",
      choices: E.STUDY_TIME_OPTIONS
    });
  }

  function renderDepthStep() {
    var hint = E.isAdvancedPlus(state.answers)
      ? "At your level, this is used to exclude openings that need more theory than you'll keep up with."
      : "At your level any opening is fair game — this mainly shapes the rationale, not the shortlist.";
    renderChoiceStep({
      eyebrow: "Depth of knowledge tolerance",
      question: "How much memorization are you willing to take on?",
      hint: hint,
      key: "depth",
      choices: E.DEPTH_OPTIONS
    });
  }

  function renderTimeControlsStep() {
    var card = makeCard(
      "Time control(s)",
      "Which time control(s) do you want an opening for?",
      "Select one or more — you'll get a tailored shortlist per time control."
    );
    var list = document.createElement("div");
    list.className = "options";
    var selected = state.answers.timeControls ? state.answers.timeControls.slice() : [];

    E.TIME_CONTROL_OPTIONS.forEach(function (tc) {
      var tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile" + (selected.indexOf(tc) !== -1 ? " is-selected" : "");
      var label = document.createElement("span");
      label.className = "tile-label";
      label.textContent = tc;
      tile.appendChild(label);
      tile.addEventListener("click", function () {
        var idx = selected.indexOf(tc);
        if (idx === -1) selected.push(tc);
        else selected.splice(idx, 1);
        state.answers.timeControls = selected;
        persistAnswers();
        render();
      });
      list.appendChild(tile);
    });

    card.appendChild(list);
    card.appendChild(renderContinueRow(selected.length > 0, function () {
      state.stepIndex += 1;
      render();
    }));

    appEl.appendChild(card);
  }

  function renderStyleStep(axisId) {
    var axis = E.STYLE_AXES[axisId];
    var card = makeCard("Style", axis.question);

    var scale = document.createElement("div");
    scale.className = "scale";

    var labels = document.createElement("div");
    labels.className = "scale-labels";
    var l1 = document.createElement("span");
    l1.textContent = axis.negLabel;
    var l2 = document.createElement("span");
    l2.textContent = axis.posLabel;
    labels.appendChild(l1);
    labels.appendChild(l2);
    scale.appendChild(labels);

    var row = document.createElement("div");
    row.className = "scale-row";
    var touched = !!state.styleTouched[axisId];
    var current = touched ? state.answers.style[axisId] : undefined;

    var pointLabels = {
      "-2": "Definitely " + axis.negLabel.toLowerCase(),
      "-1": "Slightly " + axis.negLabel.toLowerCase(),
      "0": "No preference",
      "1": "Slightly " + axis.posLabel.toLowerCase(),
      "2": "Definitely " + axis.posLabel.toLowerCase()
    };

    [-2, -1, 0, 1, 2].forEach(function (val) {
      var pt = document.createElement("button");
      pt.type = "button";
      pt.className = "scale-point" + (current === val ? " is-selected" : "");
      pt.setAttribute("aria-label", pointLabels[val]);
      pt.setAttribute("aria-pressed", String(current === val));
      pt.title = pointLabels[val];
      pt.addEventListener("click", function () {
        if (!state.answers.style) state.answers.style = E.defaultStyle();
        state.answers.style[axisId] = val;
        state.styleTouched[axisId] = true;
        persistAnswers();
        render();
      });
      row.appendChild(pt);
    });

    scale.appendChild(row);
    var chosenLabel = document.createElement("p");
    chosenLabel.className = "scale-choice";
    chosenLabel.textContent = touched ? pointLabels[current] : "Pick a point — the middle means no preference.";
    scale.appendChild(chosenLabel);
    card.appendChild(scale);
    card.appendChild(renderContinueRow(touched, function () {
      state.stepIndex += 1;
      render();
    }));
    appEl.appendChild(card);
  }

  function renderLongevityStep() {
    renderChoiceStep({
      eyebrow: "Longevity",
      question: "How much do you care about an opening lasting as you improve?",
      key: "longevity",
      choices: E.LONGEVITY_OPTIONS
    });
  }

  var STEP_RENDERERS = {
    color: renderColorStep,
    firstMoves: renderFirstMovesStep,
    rating: renderRatingStep,
    studyTime: renderStudyTimeStep,
    depth: renderDepthStep,
    timeControls: renderTimeControlsStep,
    longevity: renderLongevityStep
  };

  // ---- rendering: results (wayfinder/tickets/0014) ---------------------------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeButton(className, text, onClick) {
    var btn = el("button", className, text);
    btn.type = "button";
    btn.addEventListener("click", onClick);
    return btn;
  }

  // Re-render in place: picking an alternative or switching tab must not
  // throw the reader back to the top of a long page.
  function rerenderKeepingScroll() {
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function renderMoves(pgn) {
    var row = el("div", "line-moves");
    row.appendChild(el("span", "result-pgn", pgn));
    var link = el("a", "line-board", "View on board ↗");
    link.href = E.analysisUrl(pgn);
    link.target = "_blank";
    link.rel = "noopener";
    link.setAttribute("aria-label", "View " + pgn + " on a Lichess analysis board");
    row.appendChild(link);
    return row;
  }

  function lineMeta(option) {
    return E.ratingLabelFor(option.ratingBand) + " level · " + option.depthOfTheory + " theory · ≈" +
      option.estimatedHoursToCompetency + " h";
  }

  function renderTries(tries) {
    var wrap = el("div", "result-deeper");
    wrap.appendChild(el("p", "result-deeper-label", "Then, when White chooses…"));
    var list = el("ul", "tries");
    tries.forEach(function (t) {
      var item = el("li");
      item.appendChild(el("span", "try-vs", t.vs));
      item.appendChild(renderMoves(t.pgn));
      item.appendChild(el("span", "try-idea", t.idea));
      list.appendChild(item);
    });
    wrap.appendChild(list);
    return wrap;
  }

  function renderAlternatives(slot) {
    var details = el("details", "alternatives");
    details.open = !!state.openAlternatives[slot.key];
    details.addEventListener("toggle", function () {
      state.openAlternatives[slot.key] = details.open;
    });
    details.appendChild(el("summary", null, "Other options (" + slot.alternatives.length + ")"));

    slot.alternatives.forEach(function (entry) {
      var option = entry.option;
      var alt = el("div", "alternative");
      var head = el("div", "alternative-head");
      head.appendChild(el("span", "result-name", option.name));
      head.appendChild(makeButton("btn secondary alternative-use", "Use this", function () {
        var picks = Object.assign({}, state.answers.picks);
        if (option.name === slot.suggestedName) delete picks[slot.key];
        else picks[slot.key] = option.name;
        state.answers.picks = picks;
        state.openAlternatives[slot.key] = false;
        persistAnswers();
        rerenderKeepingScroll();
      }));
      alt.appendChild(head);
      alt.appendChild(el("div", "result-meta", lineMeta(option) +
        (option.name === slot.suggestedName ? " · suggested for you" : "")));
      alt.appendChild(renderMoves(option.pgn));
      alt.appendChild(el("p", "result-overview", option.idea));
      if (entry.limitation) alt.appendChild(el("p", "limitation", entry.limitation));
      details.appendChild(alt);
    });
    return details;
  }

  function renderSlot(slot, answers) {
    var option = slot.chosen.option;
    var card = el("article", "result-card");
    var body = el("div");
    body.appendChild(el("h3", "slot-vs", "Against " + slot.vs));
    body.appendChild(el("div", "result-name", option.name));
    body.appendChild(el("div", "result-meta", lineMeta(option) +
      (option.name !== slot.suggestedName ? " · your choice" : "")));
    body.appendChild(renderMoves(option.pgn));
    body.appendChild(el("p", "result-overview", option.idea));
    body.appendChild(el("p", "result-rationale", E.buildRationale(option, answers)));
    if (slot.chosen.limitation) body.appendChild(el("p", "limitation", slot.chosen.limitation));
    if (option.tries) body.appendChild(renderTries(option.tries));
    if (slot.alternatives.length) body.appendChild(renderAlternatives(slot));
    card.appendChild(body);
    return card;
  }

  function renderTimeControlTabs(timeControls, active) {
    var tabs = el("div", "tabs");
    timeControls.forEach(function (tc) {
      var tab = makeButton("tab" + (tc === active ? " is-selected" : ""), tc, function () {
        state.activeTimeControl = tc;
        rerenderKeepingScroll();
      });
      tab.setAttribute("aria-pressed", String(tc === active));
      tabs.appendChild(tab);
    });
    return tabs;
  }

  function renderResults() {
    var answers = state.answers;
    var timeControls = E.TIME_CONTROL_OPTIONS.filter(function (tc) {
      return answers.timeControls.indexOf(tc) !== -1;
    });
    var active = timeControls.indexOf(state.activeTimeControl) !== -1
      ? state.activeTimeControl
      : timeControls[0];

    var head = el("div", "results-head");
    head.appendChild(el("h1", null, "Your " + answers.color + " repertoire"));
    head.appendChild(el("p", null, answers.color === "White"
      ? "Black chooses the reply, so here is a line against each main one."
      : "White chooses the first move and the system, so here is a defence against each, plus what to do next."));
    appEl.appendChild(head);
    if (timeControls.length > 1) appEl.appendChild(renderTimeControlTabs(timeControls, active));

    E.buildRepertoire(answers, active, window.REPERTOIRE).forEach(function (group) {
      var section = el("section", "timecontrol-section");
      section.appendChild(el("h2", "timecontrol-title", active + " · " + group.firstMove.label));
      group.slots.forEach(function (slot) {
        section.appendChild(renderSlot(slot, answers));
      });
      appEl.appendChild(section);
    });

    var other = answers.color === "White" ? "Black" : "White";
    var row = el("div", "restart-row");
    row.appendChild(makeButton("btn", "Now build your " + other + " repertoire", function () {
      state.answers = E.withColor(state.answers, other);
      persistAnswers();
      // Black's first moves are pre-selected; White still has to pick one.
      if (other === "White") state.stepIndex = currentSteps().indexOf("firstMoves");
      render();
      window.scrollTo(0, 0);
    }));
    row.appendChild(makeButton("btn secondary", "Change answers", function () {
      state.stepIndex = 0;
      render();
      window.scrollTo(0, 0);
    }));
    row.appendChild(makeButton("btn secondary", "Start screen", function () {
      state.stepIndex = 0;
      state.mode = null;
      render();
    }));
    appEl.appendChild(row);
  }

  function renderDeeperList(deeper) {
    var wrap = el("div", "result-deeper");
    wrap.appendChild(el("p", "result-deeper-label", "Go deeper:"));
    var list = el("ul");
    deeper.forEach(function (entry) {
      var item = el("li");
      item.appendChild(el("span", "result-deeper-name", entry.opening.name));
      item.appendChild(el("span", "result-deeper-pgn", entry.opening.pgn));
      list.appendChild(item);
    });
    wrap.appendChild(list);
    return wrap;
  }

  // The search screen's detail card — wayfinder/tickets/0013.
  // options: { rationale (optional string), deeper (optional array) }
  function renderOpeningCard(opening, options) {
    options = options || {};
    var card = document.createElement("div");
    card.className = "result-card";

    var body = document.createElement("div");

    var name = document.createElement("div");
    name.className = "result-name";
    name.textContent = opening.name;
    body.appendChild(name);

    var meta = document.createElement("div");
    meta.className = "result-meta";
    // No colour here: the catalog tags it per family, so e.g. White's Alapin
    // reads "Black" — more confusing than useful.
    meta.textContent = opening.eco + " · " + E.ratingLabelFor(opening.ratingBand) + " · " + opening.depthOfTheory + " theory";
    body.appendChild(meta);

    var pgn = document.createElement("div");
    pgn.className = "result-pgn";
    pgn.textContent = opening.pgn;
    body.appendChild(pgn);

    if (opening.overview) {
      var overview = document.createElement("p");
      overview.className = "result-overview";
      overview.textContent = opening.overview;
      body.appendChild(overview);
    }

    if (options.rationale) {
      var rationale = document.createElement("p");
      rationale.className = "result-rationale";
      rationale.textContent = options.rationale;
      body.appendChild(rationale);
    }

    if (opening.reputationNotes) {
      var reputation = document.createElement("div");
      reputation.className = "result-reputation";
      var reputationLabel = document.createElement("span");
      reputationLabel.className = "result-reputation-label";
      reputationLabel.textContent = "Reputation";
      reputation.appendChild(reputationLabel);
      var reputationText = document.createElement("p");
      reputationText.textContent = opening.reputationNotes;
      reputation.appendChild(reputationText);
      body.appendChild(reputation);
    }

    if (options.deeper && options.deeper.length > 0) {
      body.appendChild(renderDeeperList(options.deeper));
    }

    card.appendChild(body);
    return card;
  }

  // ---- rendering: start screen (wayfinder/tickets/0011) -----------------------

  function makeStartOption(title, sub, onSelect) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "start-option";
    var titleEl = document.createElement("span");
    titleEl.className = "start-option-title";
    titleEl.textContent = title;
    btn.appendChild(titleEl);
    var subEl = document.createElement("span");
    subEl.className = "start-option-sub";
    subEl.textContent = sub;
    btn.appendChild(subEl);
    btn.addEventListener("click", onSelect);
    return btn;
  }

  function renderStartScreen() {
    var card = makeCardShell("PairFX Opening Selector", "How do you want to start?");

    var options = document.createElement("div");
    options.className = "start-options";
    if (E.hasAllAnswers(state.answers)) {
      options.appendChild(makeStartOption(
        "My " + state.answers.color + " repertoire",
        "Pick up where you left off.",
        function () {
          state.mode = "wizard";
          state.stepIndex = currentSteps().length;
          render();
        }
      ));
    }
    options.appendChild(makeStartOption(
      "Guided wizard",
      "Answer a few questions and get a repertoire tailored to you.",
      function () {
        state.mode = "wizard";
        state.stepIndex = 0;
        render();
      }
    ));
    options.appendChild(makeStartOption(
      "Search openings",
      "Already know what you're after? Look it up directly.",
      function () {
        state.mode = "search";
        state.searchQuery = "";
        state.searchSelected = null;
        state.searchCaret = null;
        render();
      }
    ));
    card.appendChild(options);

    appEl.appendChild(card);
  }

  // ---- rendering: search screen (wayfinder/tickets/0013) ----------------------

  function renderSearchDetail(family) {
    appEl.appendChild(renderOpeningCard(family.opening, {
      rationale: E.formatEstimate(family.opening.estimatedHoursToCompetency, state.answers.studyTime),
      deeper: family.deeper
    }));
  }

  function renderSearchResults(query) {
    var families = E.searchOpeningFamilies(query, state.data.openings);
    var list = document.createElement("div");
    list.className = "search-results";

    if (families.length === 0) {
      var note = document.createElement("p");
      note.className = "empty-note";
      note.textContent = "No openings match \"" + query.trim() + "\".";
      list.appendChild(note);
      return list;
    }

    families.forEach(function (family) {
      var opening = family.opening;
      var item = document.createElement("button");
      item.type = "button";
      item.className = "search-result";
      var name = document.createElement("span");
      name.className = "search-result-name";
      name.textContent = opening.name;
      item.appendChild(name);
      var meta = document.createElement("span");
      meta.className = "search-result-meta";
      meta.textContent = opening.eco +
        (family.deeper.length > 0 ? " · +" + family.deeper.length + " more" : "");
      item.appendChild(meta);
      item.addEventListener("click", function () {
        state.searchSelected = family;
        render();
      });
      list.appendChild(item);
    });
    return list;
  }

  function renderSearchScreen() {
    var card = makeCardShell("Search openings", state.searchSelected ? "Here's what we know" : "Which opening are you looking for?");

    var back = document.createElement("button");
    back.type = "button";
    back.className = "step-back";
    back.textContent = "← Back";
    back.addEventListener("click", function () {
      if (state.searchSelected) {
        state.searchSelected = null;
        state.searchQuery = "";
        state.searchCaret = null;
      } else {
        state.mode = null;
      }
      render();
    });
    card.insertBefore(back, card.firstChild);

    appEl.appendChild(card);

    if (state.searchSelected) {
      renderSearchDetail(state.searchSelected);
      return;
    }

    var input = document.createElement("input");
    input.type = "search";
    input.className = "search-input";
    input.placeholder = "Start typing an opening name…";
    input.value = state.searchQuery || "";
    input.addEventListener("input", function (e) {
      state.searchQuery = e.target.value;
      state.searchCaret = e.target.selectionStart;
      render();
    });
    card.appendChild(input);

    if (state.searchQuery && state.searchQuery.trim()) {
      card.appendChild(renderSearchResults(state.searchQuery));
    }

    // A full re-render on every keystroke (this app's usual pattern) would
    // otherwise steal focus and caret position from the input the user is
    // actively typing into.
    input.focus();
    if (typeof state.searchCaret === "number") {
      input.setSelectionRange(state.searchCaret, state.searchCaret);
    }
  }

  // ---- top-level render ------------------------------------------------------

  function render() {
    clearApp();

    if (state.mode === null) {
      resetProgress();
      renderStartScreen();
      return;
    }

    if (state.mode === "search") {
      resetProgress();
      renderSearchScreen();
      return;
    }

    renderProgress();
    var steps = currentSteps();
    if (state.stepIndex >= steps.length) {
      renderResults();
      return;
    }

    var stepId = steps[state.stepIndex];
    if (stepId.indexOf("style:") === 0) {
      renderStyleStep(stepId.slice(6));
      return;
    }
    STEP_RENDERERS[stepId]();
  }

  // ---- boot -------------------------------------------------------------

  fetch(DATA_URL)
    .then(function (res) {
      if (!res.ok) throw new Error("Failed to load opening data: " + res.status);
      return res.json();
    })
    .then(function (data) {
      state.data = data;
      footnoteEl.textContent = data.openings.length + " openings, ECO A–E · lichess-org/chess-openings (CC0)";
      render();
    })
    .catch(function (err) {
      appEl.innerHTML = "";
      var p = document.createElement("p");
      p.className = "loading";
      p.textContent = "Couldn't load opening data (" + err.message + "). Serve this page over HTTP rather than opening the file directly.";
      appEl.appendChild(p);
    });
})();
