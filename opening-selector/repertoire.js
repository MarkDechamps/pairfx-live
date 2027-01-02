// Curated repertoire map (wayfinder/tickets/0014).
//
// opening-catalog.json cannot answer "what do I play against 1...c5?": its
// `color` and style tags are set per opening *family*, so every anti-Sicilian
// is filed as a Black opening with the Sicilian's tags. This table is keyed the
// other way round: by the moves the *opponent* chooses, with candidate replies
// tagged from the point of view of the player using them.
//
// Every line is checked for legality by engine.test.js.
//
// line(name, pgn, style, level, depth, health, hours, idea, group)
//   style:  [tacticalVsPositional, riskTolerance, dynamicVsStatic,
//            forgivingVsPunishing], each -2..+2
//   level:  1 Beginner .. 5 Master
//   depth:  1 Shallow, 2 Moderate, 3 Deep
//   health: -2..+2, how well it holds up against stronger opposition
//   group:  lines sharing a group reuse the same setup/plans

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.REPERTOIRE = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DEPTHS = { 1: "Shallow", 2: "Moderate", 3: "Deep" };

  function line(name, pgn, style, level, depth, health, hours, idea, group) {
    return {
      name: name,
      pgn: pgn,
      style: {
        tacticalVsPositional: style[0],
        riskTolerance: style[1],
        dynamicVsStatic: style[2],
        forgivingVsPunishing: style[3]
      },
      ratingBand: level,
      depthOfTheory: DEPTHS[depth],
      healthAtHigherLevels: health,
      estimatedHoursToCompetency: hours,
      idea: idea,
      group: group || null
    };
  }

  // A move the opponent can choose, and our candidate replies to it.
  function branch(id, vs, options) {
    return { id: id, vs: vs, options: options };
  }

  // A White system met inside a Black defence: one recommended reply.
  function meet(vs, pgn, idea) {
    return { vs: vs, pgn: pgn, idea: idea };
  }

  function defence(base, tries) {
    base.tries = tries;
    return base;
  }

  // ---- White ----------------------------------------------------------------

  var WHITE_E4 = [
    branch("e5", "1...e5 (Open Game)", [
      line("Italian Game", "1. e4 e5 2. Nf3 Nc6 3. Bc4", [0, 0, 0, -1], 2, 2, 2, 25,
        "Develop fast, aim the bishop at f7, then build the centre with c3 and d4.", "italian"),
      line("Scotch Game", "1. e4 e5 2. Nf3 Nc6 3. d4", [1, 1, 1, 0], 2, 2, 2, 25,
        "Open the centre at once and get free piece play without a long manoeuvring fight.", "open-d4"),
      line("Ruy Lopez", "1. e4 e5 2. Nf3 Nc6 3. Bb5", [-1, 0, -1, 0], 4, 3, 2, 90,
        "The long-term squeeze on e5. The most respected try for an edge, with the most theory."),
      line("Vienna Gambit", "1. e4 e5 2. Nc3 Nf6 3. f4", [2, 2, 2, 1], 2, 2, 0, 20,
        "A delayed King's Gambit: open the f-file and attack early."),
      line("King's Gambit", "1. e4 e5 2. f4", [2, 2, 2, 2], 2, 2, -1, 30,
        "Give a pawn for the centre and an open f-file. Sharp for both sides.")
    ]),
    branch("c5", "1...c5 (Sicilian)", [
      line("Alapin Sicilian", "1. e4 c5 2. c3", [-1, -1, -1, -1], 2, 2, 1, 20,
        "Prepare d4 with a pawn ready to recapture. Same plan against almost everything Black does.", "c3"),
      line("Open Sicilian", "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4", [2, 1, 2, 1], 4, 3, 2, 120,
        "The critical test: a development lead and attacking chances, at the price of heavy theory.", "open-d4"),
      line("Smith-Morra Gambit", "1. e4 c5 2. d4 cxd4 3. c3", [2, 2, 2, 1], 2, 2, -1, 20,
        "A pawn for open c- and d-files and quick development.", "c3"),
      line("Rossolimo / Moscow (Bb5)", "1. e4 c5 2. Nf3 Nc6 3. Bb5", [-1, 0, -1, 0], 3, 2, 2, 35,
        "Bb5 against 2...Nc6 or 2...d6: sidestep the Open Sicilian and play for structure."),
      line("Grand Prix Attack", "1. e4 c5 2. Nc3 Nc6 3. f4", [1, 2, 1, 0], 2, 2, 0, 20,
        "A simple kingside attacking set-up with f4, Nf3 and Bc4 or Bb5."),
      line("Closed Sicilian", "1. e4 c5 2. Nc3 Nc6 3. g3", [-1, -1, -1, -1], 2, 2, 0, 20,
        "Fianchetto and build slowly; plans matter more than move order.", "kia")
    ]),
    branch("e6", "1...e6 (French)", [
      line("French Advance", "1. e4 e6 2. d4 d5 3. e5", [0, 0, -1, -1], 2, 2, 1, 20,
        "Grab space and keep the pawn chain; play for the kingside.", "c3"),
      line("French Exchange", "1. e4 e6 2. d4 d5 3. exd5", [-2, -2, -2, -2], 1, 1, 0, 8,
        "Symmetrical and easy to play: develop and outplay from a level position."),
      line("French Tarrasch", "1. e4 e6 2. d4 d5 3. Nd2", [-1, -1, -1, -1], 3, 2, 2, 35,
        "Avoid the Winawer pin and keep a small, safe edge."),
      line("French, 3.Nc3", "1. e4 e6 2. d4 d5 3. Nc3", [2, 1, 1, 1], 4, 3, 2, 70,
        "The main line. Most ambitious, and you must know the Winawer."),
      line("King's Indian Attack vs French", "1. e4 e6 2. d3 d5 3. Nd2", [0, 0, 0, -1], 2, 1, 0, 15,
        "One set-up (g3, Bg2, e5) with a ready-made kingside attack.", "kia")
    ]),
    branch("c6", "1...c6 (Caro-Kann)", [
      line("Caro-Kann Advance", "1. e4 c6 2. d4 d5 3. e5", [0, 0, 0, 0], 2, 2, 2, 22,
        "Take space and restrict Black before developing quietly with Nf3 and Be2.", "c3"),
      line("Caro-Kann Exchange", "1. e4 c6 2. d4 d5 3. exd5 cxd5 4. Bd3", [-1, -1, -1, -1], 2, 1, 1, 12,
        "Clear plans: Bd3, c3, Bf4 and a kingside initiative."),
      line("Panov Attack", "1. e4 c6 2. d4 d5 3. exd5 cxd5 4. c4", [1, 1, 2, 0], 3, 2, 1, 30,
        "Accept an isolated queen's pawn in return for active pieces.", "iqp"),
      line("Caro-Kann Fantasy", "1. e4 c6 2. d4 d5 3. f3", [2, 2, 2, 1], 3, 2, 0, 20,
        "Keep the big centre and surprise a solid opponent with a sharp fight."),
      line("Two Knights vs Caro-Kann", "1. e4 c6 2. Nc3 d5 3. Nf3", [0, 0, 0, -1], 2, 1, 0, 12,
        "Natural development that dodges the main lines.", "kia")
    ]),
    branch("d5", "1...d5 (Scandinavian)", [
      line("Scandinavian Main Line", "1. e4 d5 2. exd5 Qxd5 3. Nc3", [0, -1, -1, -1], 1, 1, 2, 10,
        "Gain time on the queen, then d4 and Nf3 with the freer game."),
      line("Scandinavian, 2...Nf6 with 3.d4", "1. e4 d5 2. exd5 Nf6 3. d4", [-1, -1, -1, -1], 2, 1, 2, 10,
        "Don't cling to the extra pawn: develop and keep more space.", "open-d4")
    ]),
    branch("pirc", "1...d6 / 1...g6 (Pirc & Modern)", [
      line("Classical set-up vs Pirc", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Nf3", [-1, -1, -1, -1], 2, 2, 2, 18,
        "Nf3, Be2, castle. A big centre with no risk."),
      line("150 Attack", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3", [1, 1, 1, 0], 2, 2, 1, 18,
        "Be3, Qd2, long castling and h4-h5. Easy to remember, dangerous to face."),
      line("Austrian Attack", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. f4", [2, 2, 2, 1], 3, 3, 2, 45,
        "Three central pawns and a direct attack. Punishes slow play, but you must be precise.")
    ]),
    branch("nf6", "1...Nf6 (Alekhine)", [
      line("Alekhine Modern", "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. Nf3", [-1, -1, -1, -1], 2, 2, 2, 15,
        "Keep a modest, firm space edge and refuse to overextend.", "open-d4"),
      line("Four Pawns Attack", "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. c4 Nb6 5. f4", [2, 2, 2, 2], 3, 3, 1, 35,
        "Take all the space on offer and back it up with accurate play."),
      line("Alekhine Exchange", "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. c4 Nb6 5. exd6", [0, -1, 0, -1], 2, 1, 1, 10,
        "Release the tension early and keep a simple space advantage.")
    ])
  ];

  var WHITE_D4 = [
    branch("d5", "1...d5", [
      line("Queen's Gambit", "1. d4 d5 2. c4", [-1, 0, 0, -1], 2, 2, 2, 35,
        "Pressure the centre from move two; plans against the QGD, Slav and QGA.", "c4"),
      line("London System", "1. d4 d5 2. Bf4", [-1, -1, -1, -2], 1, 1, 1, 10,
        "Bf4, e3, c3, Nf3: the same solid pyramid whatever Black does.", "london"),
      line("Colle System", "1. d4 d5 2. Nf3 Nf6 3. e3", [-1, -1, -1, -2], 1, 1, 0, 8,
        "Quiet development, then the e4 break.", "colle"),
      line("Jobava London", "1. d4 d5 2. Nc3 Nf6 3. Bf4", [2, 2, 2, 1], 2, 2, 0, 18,
        "A sharp London cousin with Nb5 ideas and long castling.", "london"),
      line("Blackmar-Diemer Gambit", "1. d4 d5 2. e4", [2, 2, 2, 2], 1, 2, -2, 20,
        "A pawn for open lines and an early attack. Best at club level and faster games.")
    ]),
    branch("nf6-g6", "1...Nf6 with ...g6 (King's Indian & Grünfeld)", [
      line("London vs ...g6", "1. d4 Nf6 2. Nf3 g6 3. Bf4", [-1, -1, -1, -2], 1, 1, 1, 10,
        "Keep your London set-up; h3 protects the bishop.", "london"),
      line("Main lines with c4 and Nc3", "1. d4 Nf6 2. c4 g6 3. Nc3", [0, 0, 1, 0], 3, 3, 2, 80,
        "Take the full centre. Be ready for both the King's Indian and the Grünfeld.", "c4"),
      line("Fianchetto System", "1. d4 Nf6 2. c4 g6 3. g3", [-2, -1, -1, -1], 3, 2, 2, 40,
        "The calmest main-line answer: safe king, long-term pressure.", "c4"),
      line("Torre vs ...g6", "1. d4 Nf6 2. Nf3 g6 3. Bg5", [0, -1, -1, -1], 2, 1, 1, 12,
        "Develop the bishop actively before e3.", "colle")
    ]),
    branch("nf6-e6", "1...Nf6 with ...e6 (Nimzo & Queen's Indian)", [
      line("London vs ...e6", "1. d4 Nf6 2. Nf3 e6 3. Bf4", [-1, -1, -1, -2], 1, 1, 1, 10,
        "The London again; watch for ...c5 and ...Qb6.", "london"),
      line("3.Nf3 with c4", "1. d4 Nf6 2. c4 e6 3. Nf3", [-1, -1, -1, -1], 3, 2, 2, 35,
        "Main-line chess that avoids the Nimzo-Indian.", "c4"),
      line("3.Nc3, allowing the Nimzo", "1. d4 Nf6 2. c4 e6 3. Nc3", [0, 0, 1, 0], 4, 3, 2, 80,
        "The most ambitious choice; the Nimzo-Indian is a deep subject.", "c4"),
      line("Catalan", "1. d4 Nf6 2. c4 e6 3. g3", [-2, -1, -1, 0], 4, 3, 2, 60,
        "Queen's Gambit pawns with a powerful g2 bishop.", "c4"),
      line("Torre Attack", "1. d4 Nf6 2. Nf3 e6 3. Bg5", [0, -1, -1, -1], 2, 1, 1, 12,
        "Pin, e3, Nbd2 and e4. Little theory.", "colle")
    ]),
    branch("f5", "1...f5 (Dutch)", [
      line("Fianchetto vs Dutch", "1. d4 f5 2. g3", [-1, -1, -1, -1], 2, 2, 2, 18,
        "Bg2 takes the sting out of Black's kingside play.", "c4"),
      line("2.Bg5 vs Dutch", "1. d4 f5 2. Bg5", [1, 1, 1, 0], 2, 1, 1, 10,
        "An early pin that drags Black out of their set-up.", "london"),
      line("Staunton Gambit", "1. d4 f5 2. e4", [2, 2, 2, 1], 2, 2, -1, 15,
        "Open the position immediately, a pawn down.")
    ]),
    branch("other", "1...d6, ...c5 & others", [
      line("Advance vs Benoni", "1. d4 c5 2. d5", [0, 0, 1, 0], 2, 2, 2, 18,
        "Against ...c5, push past and keep the space. Against ...d6 or ...g6 simply play e4 or c4.", "c4"),
      line("London set-up", "1. d4 d6 2. Nf3 g6 3. Bf4", [-1, -1, -1, -2], 1, 1, 1, 8,
        "Same pyramid again; against ...c5 reply e3 and c3.", "london")
    ])
  ];

  var WHITE_C4 = [
    branch("e5", "1...e5 (Reversed Sicilian)", [
      line("Four Knights English", "1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. g3", [-1, -1, -1, -1], 3, 2, 2, 30,
        "A Sicilian with colours reversed and an extra tempo.", "g3"),
      line("Closed English", "1. c4 e5 2. Nc3 Nc6 3. g3", [-1, 0, 0, -1], 2, 2, 1, 20,
        "Fianchetto, then expand with Rb1 and b4.", "g3")
    ]),
    branch("c5", "1...c5 (Symmetrical)", [
      line("Symmetrical with g3", "1. c4 c5 2. Nc3 Nc6 3. g3", [-1, -1, -1, -1], 2, 2, 2, 22,
        "Same fianchetto plan; wait for the right moment for b4 or d4.", "g3"),
      line("Open Symmetrical", "1. c4 c5 2. Nf3 Nf6 3. d4", [1, 1, 1, 0], 3, 2, 2, 35,
        "Open the centre and use the Maroczy-style space.")
    ]),
    branch("nf6", "1...Nf6", [
      line("English with g3", "1. c4 Nf6 2. Nc3 g6 3. g3", [-1, -1, -1, -1], 2, 2, 2, 20,
        "Works against King's Indian style set-ups without entering their main lines.", "g3"),
      line("Mikenas Attack", "1. c4 Nf6 2. Nc3 e6 3. e4", [2, 1, 2, 1], 3, 2, 1, 25,
        "Seize the centre at once when Black plays ...e6.")
    ]),
    branch("e6-c6", "1...e6 / 1...c6", [
      line("Réti-style with g3 and b3", "1. c4 e6 2. Nf3 d5 3. g3", [-2, -1, -1, -1], 2, 2, 2, 20,
        "Pressure d5 from the flank; the same shape against ...c6.", "g3"),
      line("Transpose to Queen's Gambit", "1. c4 c6 2. d4 d5", [-1, 0, 0, -1], 3, 2, 2, 40,
        "Meet the Slav/QGD set-ups as a Queen's Gambit player.", "c4")
    ])
  ];

  var WHITE_NF3 = [
    branch("d5", "1...d5", [
      line("Réti Gambit", "1. Nf3 d5 2. c4", [0, 0, 1, 0], 3, 2, 2, 30,
        "Hit d5 from the side before committing your centre.", "c4"),
      line("King's Indian Attack", "1. Nf3 d5 2. g3", [-1, -1, -1, -2], 1, 1, 1, 12,
        "Nf3, g3, Bg2, d3, e4: one set-up, minimal theory.", "kia")
    ]),
    branch("nf6", "1...Nf6", [
      line("Flexible c4", "1. Nf3 Nf6 2. c4", [-1, 0, 0, -1], 3, 2, 2, 30,
        "Keep d4 and the English in reserve until Black shows a set-up.", "c4"),
      line("King's Indian Attack", "1. Nf3 Nf6 2. g3", [-1, -1, -1, -2], 1, 1, 1, 8,
        "The same set-up as against 1...d5.", "kia")
    ]),
    branch("c5", "1...c5", [
      line("Symmetrical English", "1. Nf3 c5 2. c4", [-1, 0, 0, -1], 3, 2, 2, 25,
        "Transpose to the English and fight for d4.", "c4"),
      line("Open Sicilian by transposition", "1. Nf3 c5 2. e4", [2, 1, 2, 1], 4, 3, 2, 120,
        "If you know the Sicilian, this steers straight into it."),
      line("King's Indian Attack", "1. Nf3 c5 2. g3", [-1, -1, -1, -2], 1, 1, 0, 8,
        "Carry on with your usual set-up.", "kia")
    ])
  ];

  var WHITE_FLANK = [
    branch("d5", "1...d5", [
      line("Nimzo-Larsen Attack", "1. b3 d5 2. Bb2", [0, 0, 0, -1], 2, 1, 0, 12,
        "Control the centre from the long diagonal.", "b3"),
      line("Bird Opening", "1. f4 d5 2. Nf3", [1, 1, 1, 0], 2, 2, -1, 18,
        "A Dutch with an extra tempo, aiming at e5.", "f4"),
      line("King's Fianchetto", "1. g3 d5 2. Bg2", [-1, -1, -1, -2], 1, 1, 1, 10,
        "Safe, flexible, transposes to many set-ups.", "g3")
    ]),
    branch("e5", "1...e5", [
      line("Nimzo-Larsen Attack", "1. b3 e5 2. Bb2 Nc6 3. e3", [0, 0, 1, 0], 2, 2, 0, 15,
        "Pile up on e5 with Bb5 and Bb2.", "b3"),
      line("Bird Opening, From Gambit accepted", "1. f4 e5 2. fxe5 d6 3. Nf3", [1, 2, 1, 1], 2, 2, -2, 18,
        "Be ready for the From Gambit: accept and develop carefully.", "f4"),
      line("King's Fianchetto", "1. g3 e5 2. Bg2 d5 3. d3", [-1, -1, -1, -2], 1, 1, 0, 10,
        "Let Black take the centre, then undermine it.", "g3")
    ]),
    branch("nf6", "1...Nf6", [
      line("Nimzo-Larsen Attack", "1. b3 Nf6 2. Bb2", [0, 0, 0, -1], 2, 1, 0, 10,
        "Same diagonal, same plans.", "b3"),
      line("Bird Opening", "1. f4 Nf6 2. Nf3", [0, 1, 0, 0], 2, 1, -1, 12,
        "Stonewall or Leningrad-style structures with colours reversed.", "f4"),
      line("King's Fianchetto", "1. g3 Nf6 2. Bg2", [-1, -1, -1, -2], 1, 1, 1, 8,
        "Wait and see, then choose c4 or d3 and e4.", "g3")
    ])
  ];

  // ---- Black vs 1.e4 ---------------------------------------------------------

  var BLACK_E4 = [
    defence(
      line("Open Game (1...e5)", "1. e4 e5", [0, 0, 0, -1], 1, 2, 2, 40,
        "Meet the centre head on and develop naturally. The best school for open positions.", "e5"),
      [
        meet("Italian Game", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5", "Mirror the bishop, then ...Nf6 and ...d6."),
        meet("Ruy Lopez", "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6", "Ask the bishop its intentions, develop, and castle."),
        meet("Scotch Game", "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6", "Take, then hit e4."),
        meet("King's Gambit", "1. e4 e5 2. f4 exf4 3. Nf3 g5", "Accept and hold the pawn; 3...d5 is the calmer choice."),
        meet("Vienna Game", "1. e4 e5 2. Nc3 Nf6 3. f4 d5", "Answer f4 with ...d5, not ...exf4."),
        meet("Bishop's Opening", "1. e4 e5 2. Bc4 Nf6", "Develop with tempo on e4; don't fear the early queen.")
      ]),
    defence(
      line("Sicilian Defence", "1. e4 c5", [2, 2, 2, 2], 3, 3, 2, 90,
        "Unbalance the game from move one and play for the full point.", "c5"),
      [
        meet("Open Sicilian (2.Nf3, 3.d4)", "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6", "The Najdorf move order; 5...g6 (Dragon) is the easier-to-learn cousin."),
        meet("Alapin (2.c3)", "1. e4 c5 2. c3 d5 3. exd5 Qxd5", "Hit the centre before White gets d4 in."),
        meet("Closed Sicilian (2.Nc3)", "1. e4 c5 2. Nc3 Nc6 3. g3 g6", "Copy the fianchetto and expand with ...b5."),
        meet("Rossolimo (Bb5)", "1. e4 c5 2. Nf3 Nc6 3. Bb5 g6", "Finish development; the bishop pair is a fair trade."),
        meet("Smith-Morra Gambit", "1. e4 c5 2. d4 cxd4 3. c3 Nf6", "Decline: this transposes to a comfortable Alapin."),
        meet("Grand Prix Attack", "1. e4 c5 2. Nc3 Nc6 3. f4 g6", "Fianchetto and counter in the centre with ...d5 or ...e6.")
      ]),
    defence(
      line("French Defence", "1. e4 e6", [0, 0, -1, -1], 2, 2, 2, 40,
        "A solid chain, then counterattack with ...c5 and ...f6.", "e6"),
      [
        meet("Advance (3.e5)", "1. e4 e6 2. d4 d5 3. e5 c5 4. c3 Nc6 5. Nf3 Qb6", "Pile pressure on d4."),
        meet("3.Nc3", "1. e4 e6 2. d4 d5 3. Nc3 Nf6", "The Classical; 3...Bb4 (Winawer) is the sharper option."),
        meet("Tarrasch (3.Nd2)", "1. e4 e6 2. d4 d5 3. Nd2 c5", "Strike at once; an isolated pawn gives you activity."),
        meet("Exchange (3.exd5)", "1. e4 e6 2. d4 d5 3. exd5 exd5 4. Nf3 Bd6", "Develop actively; your bad bishop is gone."),
        meet("King's Indian Attack (2.d3)", "1. e4 e6 2. d3 d5 3. Nd2 c5", "Take the centre and play on the queenside.")
      ]),
    defence(
      line("Caro-Kann Defence", "1. e4 c6", [-1, -2, -2, -1], 2, 2, 2, 30,
        "Support ...d5 and keep the light-squared bishop free. Very hard to break down.", "c6"),
      [
        meet("Advance (3.e5)", "1. e4 c6 2. d4 d5 3. e5 Bf5", "Bishop out first, then ...e6 and ...c5."),
        meet("Classical (3.Nc3 / 3.Nd2)", "1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5", "Trade in the centre and develop with tempo."),
        meet("Exchange (3.exd5)", "1. e4 c6 2. d4 d5 3. exd5 cxd5 4. Bd3 Nc6", "Challenge d3 and develop ...Nf6, ...Bg4."),
        meet("Panov (4.c4)", "1. e4 c6 2. d4 d5 3. exd5 cxd5 4. c4 Nf6 5. Nc3 e6", "Blockade the isolated pawn if White pushes on."),
        meet("Two Knights (2.Nc3, 3.Nf3)", "1. e4 c6 2. Nc3 d5 3. Nf3 Bg4", "Pin the knight before White gets organised."),
        meet("Fantasy (3.f3)", "1. e4 c6 2. d4 d5 3. f3 e6", "Stay compact and hit back with ...c5.")
      ]),
    defence(
      line("Scandinavian Defence", "1. e4 d5", [0, -1, -1, -1], 1, 1, 0, 12,
        "Force the game onto your ground on move one. Very little to learn.", "c6"),
      [
        meet("2.exd5, 3.Nc3", "1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5 4. d4 Nf6 5. Nf3 c6", "Keep the queen safe and set up a Caro-Kann shape."),
        meet("2.exd5, 3.d4", "1. e4 d5 2. exd5 Qxd5 3. d4 Nf6 4. Nf3 c6", "Same shape: ...Bf5 and ...e6 next."),
        meet("2.Nc3", "1. e4 d5 2. Nc3 d4 3. Nce2 e5", "Gain space while the knight retreats."),
        meet("2.e5", "1. e4 d5 2. e5 Bf5", "A favourable French/Caro: your bishop is already out.")
      ]),
    defence(
      line("Pirc Defence", "1. e4 d6 2. d4 Nf6 3. Nc3 g6", [1, 1, 1, 1], 3, 2, 0, 35,
        "Let White build a centre, then attack it from the flanks.", "g6"),
      [
        meet("Classical (4.Nf3)", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Nf3 Bg7 5. Be2 O-O", "Castle, then ...c6 or ...c5."),
        meet("Austrian Attack (4.f4)", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. f4 Bg7 5. Nf3 c5", "Counter immediately; passivity loses."),
        meet("150 Attack (4.Be3)", "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 c6 5. Qd2 b5", "Race on the queenside before committing your king.")
      ]),
    defence(
      line("Modern Defence", "1. e4 g6", [0, 1, 1, 1], 3, 2, -1, 25,
        "Maximum flexibility: one set-up against nearly anything.", "g6"),
      [
        meet("2.d4 with Nc3", "1. e4 g6 2. d4 Bg7 3. Nc3 d6", "Then ...a6/...c6 and ...b5."),
        meet("2.d4 with c3", "1. e4 g6 2. d4 Bg7 3. c3 d5", "Challenge the centre before it settles."),
        meet("2.d4 with c4", "1. e4 g6 2. d4 Bg7 3. c4 d6", "Head for King's Indian positions.")
      ]),
    defence(
      line("Alekhine Defence", "1. e4 Nf6", [1, 1, 2, 1], 3, 2, 0, 30,
        "Invite the pawns forward and then take them apart.", "nf6"),
      [
        meet("Modern (4.Nf3)", "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. Nf3 Bg4", "Pin and pressure e5."),
        meet("Four Pawns Attack", "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. c4 Nb6 5. f4 dxe5 6. fxe5 Nc6", "Attack the big centre piece by piece."),
        meet("2.Nc3", "1. e4 Nf6 2. Nc3 d5", "Take your share of the centre.")
      ])
  ];

  // ---- Black vs 1.d4 ---------------------------------------------------------

  var BLACK_D4 = [
    defence(
      line("Queen's Gambit Declined", "1. d4 d5 2. c4 e6", [-1, -1, -1, -1], 2, 2, 2, 35,
        "The classical solid answer: hold d5 and free yourself later.", "e6"),
      [
        meet("3.Nc3 / Exchange", "1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7", "Unpin calmly and castle."),
        meet("London System", "1. d4 d5 2. Bf4 c5 3. e3 Nc6", "Hit d4 and look for ...Qb6."),
        meet("Catalan", "1. d4 d5 2. c4 e6 3. Nf3 Nf6 4. g3 Be7", "Develop first; decide about ...dxc4 after castling."),
        meet("Colle / quiet set-ups", "1. d4 d5 2. Nf3 Nf6 3. e3 c5", "Take the initiative in the centre.")
      ]),
    defence(
      line("Slav Defence", "1. d4 d5 2. c4 c6", [-1, -1, -1, 0], 3, 2, 2, 40,
        "Solid like the QGD, but the c8 bishop stays free.", "c6"),
      [
        meet("3.Nf3, 4.Nc3", "1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 dxc4 5. a4 Bf5", "Take on c4 and develop the bishop."),
        meet("Exchange Slav", "1. d4 d5 2. c4 c6 3. cxd5 cxd5 4. Nc3 Nf6", "Symmetrical: develop ...Nc6 and ...Bf5."),
        meet("London System", "1. d4 d5 2. Bf4 c5 3. e3 Nc6", "Use ...c5 here, not ...c6."),
        meet("Colle / quiet set-ups", "1. d4 d5 2. Nf3 Nf6 3. e3 Bf5", "Bishop out before ...e6.")
      ]),
    defence(
      line("Queen's Gambit Accepted", "1. d4 d5 2. c4 dxc4", [0, 0, 1, 0], 3, 2, 1, 30,
        "Give up the centre for a moment, then strike with ...c5.", "d5-open"),
      [
        meet("3.Nf3", "1. d4 d5 2. c4 dxc4 3. Nf3 Nf6 4. e3 e6", "Then ...c5 and ...a6."),
        meet("3.e4", "1. d4 d5 2. c4 dxc4 3. e4 e5", "Counter in the centre at once."),
        meet("London System", "1. d4 d5 2. Bf4 c5 3. e3 Nc6", "Hit d4 and look for ...Qb6.")
      ]),
    defence(
      line("King's Indian Defence", "1. d4 Nf6 2. c4 g6 3. Nc3 Bg7", [2, 2, 2, 2], 3, 3, 2, 80,
        "Let White take the centre and then attack it, often with a kingside pawn storm.", "g6"),
      [
        meet("Classical (e4, Nf3)", "1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 O-O 6. Be2 e5", "The main battle: ...e5, then ...f5."),
        meet("Sämisch (f3)", "1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. f3 O-O 6. Be3 c5", "Break with ...c5."),
        meet("Fianchetto (g3)", "1. d4 Nf6 2. c4 g6 3. g3 Bg7 4. Bg2 O-O 5. Nc3 d6", "...Nbd7 and ...e5."),
        meet("London System", "1. d4 Nf6 2. Bf4 g6 3. e3 Bg7 4. Nf3 d6", "Prepare ...e5 or ...c5.")
      ]),
    defence(
      line("Nimzo-Indian Defence", "1. d4 Nf6 2. c4 e6 3. Nc3 Bb4", [-1, 0, 0, 0], 4, 3, 2, 70,
        "Pin the knight and fight for e4. Among the most respected defences there is.", "e6"),
      [
        meet("4.e3 / 4.Qc2", "1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. e3 O-O", "Castle and choose ...d5 or ...c5."),
        meet("3.Nf3 (avoiding the pin)", "1. d4 Nf6 2. c4 e6 3. Nf3 b6", "Switch to the Queen's Indian."),
        meet("Catalan (3.g3)", "1. d4 Nf6 2. c4 e6 3. g3 d5", "A Queen's Gambit structure."),
        meet("London System", "1. d4 Nf6 2. Bf4 c5 3. e3 Qb6", "Hit b2 and d4 early.")
      ]),
    defence(
      line("Grünfeld Defence", "1. d4 Nf6 2. c4 g6 3. Nc3 d5", [2, 1, 2, 2], 4, 3, 2, 90,
        "Give White a big centre and dismantle it with piece pressure.", "g6"),
      [
        meet("Exchange", "1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. cxd5 Nxd5 5. e4 Nxc3 6. bxc3 Bg7", "Then ...c5."),
        meet("Fianchetto (g3)", "1. d4 Nf6 2. c4 g6 3. g3 Bg7 4. Bg2 d5", "Challenge the centre."),
        meet("London System", "1. d4 Nf6 2. Bf4 g6 3. e3 Bg7 4. Nf3 d6", "Play King's Indian style.")
      ]),
    defence(
      line("Dutch Defence", "1. d4 f5", [1, 2, 1, 1], 2, 2, 0, 30,
        "Claim e4 and play for a kingside attack from the start.", "f5"),
      [
        meet("2.g3 (main line)", "1. d4 f5 2. g3 Nf6 3. Bg2 g6", "The Leningrad set-up."),
        meet("2.Bg5", "1. d4 f5 2. Bg5 g6", "Fianchetto and avoid early ...h6 weaknesses."),
        meet("2.Nc3", "1. d4 f5 2. Nc3 d5", "Switch to a Stonewall shape."),
        meet("Staunton Gambit (2.e4)", "1. d4 f5 2. e4 fxe4 3. Nc3 Nf6", "Take and develop.")
      ]),
    defence(
      line("Benoni Defence", "1. d4 Nf6 2. c4 c5 3. d5 e6", [2, 2, 2, 1], 4, 3, 0, 55,
        "A queenside majority against White's centre: sharp and unbalanced.", "c5"),
      [
        meet("Main line", "1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 d6", "...g6, ...Bg7 and ...b5."),
        meet("3.Nf3", "1. d4 Nf6 2. c4 c5 3. Nf3 cxd4 4. Nxd4 e6", "A sound English-style position."),
        meet("London System", "1. d4 Nf6 2. Bf4 c5 3. e3 Qb6", "Hit b2 and d4 early.")
      ])
  ];

  // ---- Black vs 1.c4 and 1.Nf3 -----------------------------------------------

  var BLACK_C4 = [
    defence(
      line("Reversed Sicilian (1...e5)", "1. c4 e5", [1, 1, 1, 0], 2, 2, 2, 20,
        "Take the centre while White plays on the flank.", "e5"),
      [
        meet("2.Nc3", "1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6", "Develop, then ...d5 or ...Bb4."),
        meet("2.g3", "1. c4 e5 2. g3 Nf6 3. Bg2 d5", "Open the centre early.")
      ]),
    defence(
      line("Symmetrical (1...c5)", "1. c4 c5", [-1, 0, 0, -1], 2, 2, 2, 22,
        "Mirror White and break when the moment comes.", "c5"),
      [
        meet("2.Nc3, 3.g3", "1. c4 c5 2. Nc3 Nc6 3. g3 g6", "Copy the fianchetto."),
        meet("2.Nf3, 3.d4", "1. c4 c5 2. Nf3 Nf6 3. d4 cxd4 4. Nxd4 e6", "A flexible Sicilian-style set-up.")
      ]),
    defence(
      line("1...e6 with ...d5", "1. c4 e6", [-1, -1, -1, -1], 2, 2, 2, 15,
        "Steer into Queen's Gambit structures you may already know.", "e6"),
      [
        meet("2.Nc3 / 2.Nf3 with d4", "1. c4 e6 2. Nc3 d5 3. d4 Nf6", "A normal Queen's Gambit Declined."),
        meet("g3 set-ups", "1. c4 e6 2. Nf3 d5 3. g3 Nf6 4. Bg2 Be7", "Develop and castle.")
      ]),
    defence(
      line("1...c6 with ...d5", "1. c4 c6", [-1, -1, -1, -1], 2, 2, 2, 15,
        "A Slav or Caro-Kann player's answer to the English.", "c6"),
      [
        meet("2.d4", "1. c4 c6 2. d4 d5", "Transposes to the Slav."),
        meet("2.e4", "1. c4 c6 2. e4 d5", "Meet it like a Caro-Kann."),
        meet("2.Nf3", "1. c4 c6 2. Nf3 d5 3. g3 Nf6 4. Bg2 Bf5", "Bishop out first.")
      ]),
    defence(
      line("King's Indian set-up", "1. c4 Nf6 2. Nc3 g6", [1, 1, 1, 0], 3, 2, 1, 20,
        "Play your ...g6, ...Bg7, ...d6 set-up against the English too.", "g6"),
      [
        meet("3.e4", "1. c4 Nf6 2. Nc3 g6 3. e4 d6", "Then ...Bg7, ...O-O and ...e5."),
        meet("3.g3", "1. c4 Nf6 2. Nc3 g6 3. g3 Bg7 4. Bg2 O-O", "...d6 and ...e5.")
      ])
  ];

  var BLACK_NF3 = [
    defence(
      line("1...d5", "1. Nf3 d5", [-1, -1, -1, -1], 1, 2, 2, 15,
        "Take the centre; ...c6 or ...e6 as in your Queen's Gambit defence.", "e6"),
      [
        meet("2.d4", "1. Nf3 d5 2. d4 Nf6", "Back to 1.d4 positions."),
        meet("2.c4 (Réti)", "1. Nf3 d5 2. c4 e6 3. g3 Nf6", "Hold d5 and develop."),
        meet("2.g3", "1. Nf3 d5 2. g3 c6 3. Bg2 Bg4", "A solid anti-fianchetto shape.")
      ]),
    defence(
      line("1...Nf6 with ...g6", "1. Nf3 Nf6 2. c4 g6", [1, 1, 1, 0], 3, 2, 2, 20,
        "Keeps the King's Indian and Grünfeld available.", "g6"),
      [
        meet("3.Nc3", "1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7", "...O-O and ...d6."),
        meet("3.g3", "1. Nf3 Nf6 2. c4 g6 3. g3 Bg7 4. Bg2 O-O", "...d6 and ...e5, or ...d5.")
      ]),
    defence(
      line("Sicilian-style (1...c5)", "1. Nf3 c5", [1, 0, 1, 0], 3, 2, 2, 20,
        "Stops an easy d4 and keeps Sicilian structures in hand.", "c5"),
      [
        meet("2.e4", "1. Nf3 c5 2. e4 d6", "Now an ordinary Sicilian."),
        meet("2.c4", "1. Nf3 c5 2. c4 Nc6", "A Symmetrical English."),
        meet("2.g3", "1. Nf3 c5 2. g3 Nc6 3. Bg2 g6", "Mirror and wait.")
      ])
  ];

  return {
    White: { e4: WHITE_E4, d4: WHITE_D4, c4: WHITE_C4, Nf3: WHITE_NF3, other: WHITE_FLANK },
    Black: { e4: BLACK_E4, d4: BLACK_D4, c4: BLACK_C4, Nf3: BLACK_NF3 }
  };
});
