(async () => {
  const out = document.getElementById("test-out");
  const log = (name, data) => {
    out.textContent += "\n" + name + ": " + JSON.stringify(data);
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const app = window.__app;

  const fail = [];
  const results = [];
  const ok = (cond, label, extra) => {
    results.push(label);
    if (!cond) fail.push(label + (extra === undefined ? "" : " :: " + JSON.stringify(extra)));
  };

  window.__chatCalls = 0;
  window.__askedAll = [];

  // ---- 1. boot ----
  ok(!!app, "app exposed");
  const objs = app.objects();
  ok(Array.isArray(objs) && objs.length === 4, "four objects available", objs && objs.length);
  ok(document.querySelectorAll("#objects .chip").length === 4, "four object chips rendered");
  ok(document.getElementById("connPill").hidden === true, "pill hidden before connect");
  ok(document.getElementById("connectBanner").hidden === false, "banner visible before connect");
  ok(document.getElementById("quiz").hidden === true, "quiz hidden at start");
  ok(document.getElementById("trayWrap").hidden === true, "tray hidden at start");
  ok(app.objectId === objs[0].id, "first object selected", app.objectId);

  // ---- 2. data integrity ----
  const ids = objs.map((o) => o.id);
  ok(new Set(ids).size === 4, "object ids are unique", ids);
  let dataProblems = [];
  objs.forEach((o) => {
    if (!o.name || !o.blurb) dataProblems.push(o.id + ": missing name/blurb");
    if (!o.viewBox) dataProblems.push(o.id + ": missing viewBox");
    const pids = o.parts.map((p) => p.id);
    if (new Set(pids).size !== pids.length) dataProblems.push(o.id + ": duplicate part ids");
    if (o.parts.length < 6) dataProblems.push(o.id + ": fewer than 6 parts");
    const names = o.parts.map((p) => p.name);
    if (new Set(names).size !== names.length) dataProblems.push(o.id + ": duplicate part names");
    o.parts.forEach((p) => {
      if (!p.name || !p.short || !p.fact || !p.absence) dataProblems.push(o.id + "/" + p.id + ": missing text");
      if (!p.svg || !/<[a-z]/i.test(p.svg)) dataProblems.push(o.id + "/" + p.id + ": missing svg");
      if (p.fact.length < 90) dataProblems.push(o.id + "/" + p.id + ": fact too thin (" + p.fact.length + ")");
      if (p.short.length > 62) dataProblems.push(o.id + "/" + p.id + ": short is too long to be a clue");
      if (/<[a-z]/i.test(p.fact)) dataProblems.push(o.id + "/" + p.id + ": fact contains html");
      if (/\b(model|gpt|pollinations|the ai|an ai)\b/i.test(p.fact)) dataProblems.push(o.id + "/" + p.id + ": fact mentions the model");
      if (/\bprobably\b|\bpresumably\b|\bmay have been\b/i.test(p.fact)) dataProblems.push(o.id + "/" + p.id + ": fact hedges instead of stating");
      if (!/^\s*[a-z]/i.test(p.absence)) dataProblems.push(o.id + "/" + p.id + ": absence should read as a clause");
    });
  });
  ok(dataProblems.length === 0, "all four objects pass the data checks", dataProblems);

  // every part must actually sit inside the viewBox of its object
  const bounds = [];
  objs.forEach((o) => {
    const stage = document.getElementById("parts");
    app.chooseObject(o.id);
    const groups = stage.querySelectorAll("[data-part]");
    groups.forEach((g) => {
      let bb;
      try {
        bb = g.getBBox();
      } catch (e) {
        bounds.push(o.id + "/" + g.getAttribute("data-part") + ": no bbox");
        return;
      }
      if (bb.width <= 0 || bb.height <= 0) bounds.push(o.id + "/" + g.getAttribute("data-part") + ": empty bbox");
      if (bb.x < -10 || bb.y < -10 || bb.x + bb.width > 410 || bb.y + bb.height > 410) {
        bounds.push(o.id + "/" + g.getAttribute("data-part") + ": drawn outside the frame");
      }
    });
  });
  ok(bounds.length === 0, "every part is drawn inside its frame", bounds);

  app.chooseObject(objs[0].id);

  // ---- 3. drawing ----
  const pen = app.current();
  const svgParts = document.querySelectorAll("#parts [data-part]");
  ok(svgParts.length === pen.parts.length, "one svg group per part", svgParts.length);
  ok(svgParts[0].getAttribute("role") === "button", "parts are keyboard focusable buttons");
  ok(svgParts[0].getAttribute("tabindex") === "0", "parts have tabindex");
  ok(svgParts[0].getAttribute("aria-label") === pen.parts[0].name, "part aria-label is the part name");
  ok(document.getElementById("tray").children.length === 0, "nothing in the tray at start");

  // ---- 4. taking a part out ----
  const first = pen.parts[0];
  app.togglePart(first.id);
  ok(app.out.length === 1 && app.out[0] === first.id, "part is out", app.out);
  const g = document.querySelector('#parts [data-part="' + first.id + '"]');
  ok(g.classList.contains("is-out"), "the drawing dims the removed part");
  ok(getComputedStyle(g).pointerEvents === "none", "an out part does not intercept clicks", getComputedStyle(g).pointerEvents);
  ok(g.getAttribute("aria-pressed") === "true", "out part is pressed");
  ok(document.getElementById("trayWrap").hidden === false, "the tray appears");
  ok(document.getElementById("tray").children.length === 1, "one tile in the tray", document.getElementById("tray").children.length);
  const tile = document.getElementById("tray").children[0];
  ok(tile.dataset.part === first.id, "the tile belongs to the part", tile.dataset.part);
  ok(/Put .* back/.test(tile.getAttribute("aria-label")), "the tile explains it puts the part back", tile.getAttribute("aria-label"));
  ok(tile.querySelector(".tilecap").textContent.length > 0, "the tile is captioned");
  ok(document.getElementById("count").textContent === "1 of " + pen.parts.length + " parts out", "count text updates", document.getElementById("count").textContent);
  ok(
    /^1 of \d+ pieces on the table$/.test(document.getElementById("trayCount").textContent),
    "tray count updates",
    document.getElementById("trayCount").textContent,
  );

  // every tile is cropped to the part, not left at the whole-object viewBox
  const croppedFailures = [];
  app.takeAll();
  Array.prototype.forEach.call(document.getElementById("tray").children, (t) => {
    const svg = t.querySelector("svg");
    const vb = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
    if (vb.length !== 4 || vb.some((n) => !isFinite(n))) croppedFailures.push(t.dataset.part + ": bad viewBox " + svg.getAttribute("viewBox"));
    else if (vb[2] >= 400) croppedFailures.push(t.dataset.part + ": not cropped (" + vb[2] + ")");
  });
  ok(croppedFailures.length === 0, "every tile is cropped to its own part", croppedFailures);
  ok(document.getElementById("tray").children.length === pen.parts.length, "all tiles present", document.getElementById("tray").children.length);

  // ---- 5. side card ----
  app.resetAll();
  app.selectPart(first.id);
  ok(document.getElementById("partName").textContent === first.name, "side card shows the part name");
  ok(document.getElementById("partFact").textContent === first.fact, "side card shows the fact");
  ok(document.getElementById("partAbsence").hidden === true, "absence hidden while the part is in place");
  app.togglePart(first.id);
  ok(document.getElementById("partAbsence").hidden === false, "absence shown for an out part");
  ok(/Without it:/.test(document.getElementById("partAbsence").textContent), "absence is labelled");

  // putting it back from the tray
  document.getElementById("tray").children[0].click();
  ok(app.out.length === 0, "clicking a tile puts the part back", app.out);
  ok(document.getElementById("trayWrap").hidden === true, "the tray hides again when empty");

  app.togglePart(first.id);
  ok(app.out.length === 1, "toggling again takes it out");
  app.togglePart(first.id);
  ok(app.out.length === 0, "toggling puts it back");
  ok(document.getElementById("partAbsence").hidden === true, "absence hidden when the part is back");

  // ---- 6. take everything out ----
  app.takeAll();
  ok(app.out.length === pen.parts.length, "all parts out", app.out.length);
  ok(document.getElementById("quiz").hidden === false, "quiz opens when the object is fully apart");
  ok(document.getElementById("allBtn").disabled === true, "take-all disabled when all are out");

  // ---- 7. quiz ----
  const q = app.quiz;
  ok(!!q && q.total === pen.parts.length, "quiz covers every part", q && q.total);
  ok(q.question.options.length === 4, "four options per question", q.question.options.length);
  ok(new Set(q.question.options).size === 4, "options are distinct", q.question.options);
  ok(q.question.options.indexOf(q.question.answer) >= 0, "the right answer is among the options");
  ok(q.question.clue === app.partById(pen, q.question.partId).short, "the clue is the part's own job text");

  let quizProblems = [];
  objs.forEach((o) =>
    o.parts.forEach((p) => {
      const qq = app.makeQuestion(o, p);
      if (qq.answer !== p.name) quizProblems.push(o.id + "/" + p.id + ": answer mismatch");
      if (qq.options.indexOf(p.name) < 0) quizProblems.push(o.id + "/" + p.id + ": answer not in options");
      if (new Set(qq.options).size !== 4) quizProblems.push(o.id + "/" + p.id + ": duplicate options");
      qq.options.forEach((opt) => {
        if (opt !== p.name && !o.parts.some((x) => x.name === opt)) {
          quizProblems.push(o.id + "/" + p.id + ": option is not a part of this object");
        }
      });
    }),
  );
  ok(quizProblems.length === 0, "quiz questions are consistent for every part of every object", quizProblems);

  const quizObj = app.quiz;
  const rightName = quizObj.question.answer;
  const rightBtn = Array.prototype.find.call(document.getElementById("opts").children, (b) => b.textContent === rightName);
  app.answerQuiz(rightName, rightBtn);
  ok(document.querySelector(".opt.right") !== null, "correct option is marked");
  ok(document.getElementById("verdict").className.indexOf("good") >= 0, "verdict is positive", document.getElementById("verdict").className);
  ok(app.quiz.right === 1, "score counts a right answer", app.quiz.right);
  ok(app.quiz.asked === 1, "asked count advances", app.quiz.asked);

  document.getElementById("nextBtn").click();
  const quiz2 = app.quiz;
  const wrongName = quiz2.question.options.find((o) => o !== quiz2.question.answer);
  const wrongBtn = Array.prototype.find.call(document.getElementById("opts").children, (b) => b.textContent === wrongName);
  app.answerQuiz(wrongName, wrongBtn);
  ok(document.getElementById("verdict").className.indexOf("bad") >= 0, "verdict is negative for a wrong pick");
  ok(/It is /.test(document.getElementById("verdict").textContent), "wrong pick still reveals the answer");
  ok(app.quiz.right === 1, "wrong answer does not score", app.quiz.right);

  const before = app.quiz.right;
  app.answerQuiz(rightName, rightBtn);
  ok(app.quiz.right === before, "a locked question cannot be answered twice", app.quiz.right);

  while (app.quiz.asked < app.quiz.total) {
    const qn = app.quiz;
    const b = Array.prototype.find.call(document.getElementById("opts").children, (x) => x.textContent === qn.question.answer);
    app.answerQuiz(qn.question.answer, b);
    if (app.quiz.asked < app.quiz.total) document.getElementById("nextBtn").click();
  }
  ok(app.quiz.asked === app.quiz.total, "the whole object can be rebuilt", app.quiz.asked);
  ok(document.getElementById("againBtn").hidden === false, "play again offered at the end");
  ok(/Rebuild done:/.test(document.getElementById("clue").textContent), "end state reports the score", document.getElementById("clue").textContent);

  // ---- 8. reset ----
  app.resetAll();
  ok(app.out.length === 0, "reset clears the parts", app.out);
  ok(document.getElementById("quiz").hidden === true, "reset closes the quiz");
  ok(document.getElementById("count").textContent === "0 of " + pen.parts.length + " parts out", "count back to zero");

  // ---- 9. switching objects ----
  const kettle = objs.find((o) => o.id === "kettle") || objs[1];
  app.chooseObject(kettle.id);
  ok(app.objectId === kettle.id, "object switched", app.objectId);
  ok(app.out.length === 0, "switching object starts clean");
  ok(document.querySelectorAll("#parts [data-part]").length === kettle.parts.length, "new object drawn", kettle.parts.length);
  ok(document.getElementById("quiz").hidden === true, "quiz closed after switching");
  ok(
    Array.prototype.find.call(document.querySelectorAll("#objects .chip"), (c) => c.getAttribute("aria-pressed") === "true").textContent === kettle.name,
    "the pressed chip follows the object",
  );

  // ---- 10. "why" without a key ----
  app.selectPart(kettle.parts[0].id);
  ok(document.getElementById("partName").textContent === kettle.parts[0].name, "selecting shows the part");
  ok(document.getElementById("whyBtn").disabled === false, "why stays clickable while signed out so it can explain itself");
  document.getElementById("whyBtn").click();
  await sleep(30);
  ok(/Sign in/.test(document.getElementById("status").textContent), "clicking why signed out asks to sign in", document.getElementById("status").textContent);
  ok(window.__chatCalls === 0, "no request is made while signed out", window.__chatCalls);

  // ---- 11. "why" with a key ----
  window.__testConnect("test-key");
  ok(document.getElementById("connPill").hidden === false, "pill shows after connect");
  ok(document.getElementById("connectBanner").hidden === true, "banner hides after connect");
  ok(document.getElementById("whyBtn").disabled === false, "why enabled after connect");

  document.getElementById("whyBtn").click();
  await sleep(80);
  ok(window.__chatCalls === 1, "one request per why", window.__chatCalls);
  const req = window.__lastChatRequest;
  ok(req && req.model === "openai/gpt-5.4-nano", "uses the cheap model", req && req.model);
  const sys = req.messages.filter((m) => m.role === "system").map((m) => m.content).join(" ");
  const user = req.messages.filter((m) => m.role === "user").map((m) => m.content).join(" ");
  ok(/Never add a component/i.test(sys), "the system prompt forbids invention");
  ok(/Use only them/i.test(sys), "the system prompt limits the model to what it was given");
  ok(/no "rather than"/i.test(sys), "the system prompt forbids inventing comparisons with other parts");
  ok(/2 or 3 sentences/.test(sys), "the answer length is bounded");
  ok(user.indexOf(kettle.parts[0].fact) >= 0, "the verified fact is sent verbatim");
  ok(user.indexOf(kettle.parts[0].absence) >= 0, "the absence is sent too");
  ok(user.indexOf(kettle.name) >= 0, "the object name is sent");
  ok(document.getElementById("whyBox").hidden === false, "the answer is shown");
  ok(/two metals/.test(document.getElementById("whyA").textContent), "the answer text is the model's", document.getElementById("whyA").textContent);
  ok(app.why[kettle.parts[0].id] !== undefined, "the answer is remembered for that part");
  ok(document.getElementById("whyBtn").textContent === "Ask again", "button offers to ask again");

  // a second part gets its own answer, not the first one
  app.selectPart(kettle.parts[1].id);
  ok(document.getElementById("whyBox").hidden === true, "a part without an answer shows no box");
  document.getElementById("whyBtn").click();
  await sleep(80);
  ok(window.__chatCalls === 2, "a second part makes its own request", window.__chatCalls);
  ok(window.__lastChatRequest.messages.some((m) => m.content.indexOf(kettle.parts[1].fact) >= 0), "the second fact is sent");

  // ---- 12. credits error ----
  window.__failChat = true;
  document.getElementById("whyBtn").click();
  await sleep(80);
  ok(/needs credits/.test(document.getElementById("status").textContent), "402 becomes a credits message", document.getElementById("status").textContent);
  ok(document.getElementById("whyBox").hidden === false, "the earlier answer survives a failure");
  window.__failChat = false;

  // ---- 13. the model can never touch the fact ----
  window.__mergeReply = true;
  document.getElementById("whyBtn").click();
  await sleep(80);
  ok(document.getElementById("partFact").textContent === kettle.parts[1].fact, "the fact field is never overwritten by the model");
  ok(document.getElementById("partShort").textContent === kettle.parts[1].short, "the part name and job survive too");
  window.__mergeReply = false;

  // ---- 14. keyboard ----
  const p1 = kettle.parts[2];
  const partEl = document.querySelector('#parts [data-part="' + p1.id + '"]');
  const wasOut = app.out.indexOf(p1.id) >= 0;
  partEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  ok((app.out.indexOf(p1.id) >= 0) !== wasOut, "Enter toggles a part from the keyboard", app.out);
  partEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  ok(document.activeElement && document.activeElement.getAttribute("data-part") === kettle.parts[3].id, "arrow keys move between parts", document.activeElement && document.activeElement.getAttribute("data-part"));

  // ---- 15. layout ----
  ok(document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, "no horizontal overflow", {
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  });

  // ---- 16. report ----
  const total = results.length;
  const passed = total - fail.length;
  out.textContent += "\n\n" + passed + "/" + total + " passed";
  if (fail.length) out.textContent += "\nFAILURES:\n" + fail.join("\n");
  document.title = "done:" + passed + "/" + total;
  log("failures", fail);
})();
