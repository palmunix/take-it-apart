(() => {
  "use strict";

  const API = "https://gen.pollinations.ai";
  const CHAT_MODEL = "openai/gpt-5.4-nano";

  const $ = (id) => document.getElementById(id);

  const state = {
    apiKey: null,
    objectId: null,
    out: new Set(),
    selected: null,
    busy: false,
    why: {},
    quiz: null,
  };

  /* ---------- data access ---------- */

  function objects() {
    return Array.isArray(window.TAKE_IT_APART_OBJECTS) ? window.TAKE_IT_APART_OBJECTS : [];
  }

  function current() {
    return objects().find((o) => o.id === state.objectId) || null;
  }

  function partById(obj, id) {
    return (obj && obj.parts ? obj.parts : []).find((p) => p.id === id) || null;
  }

  /* ---------- drawing ---------- */

  function svgEl(name, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.keys(attrs || {}).forEach((k) => el.setAttribute(k, attrs[k]));
    return el;
  }

  // The parts are stored as small SVG fragments in data.js so the drawing can
  // be edited by hand without touching this file. Each fragment is drawn in
  // its assembled position, which is why no part needs an offset.
  function fragment(markup) {
    const holder = document.createElementNS("http://www.w3.org/2000/svg", "g");
    holder.innerHTML = markup;
    return holder;
  }

  function paint(part, group) {
    const inner = fragment(part.svg);
    while (inner.firstChild) group.appendChild(inner.firstChild);
  }

  function outlineOf(part) {
    const outline = svgEl("g", { class: "outline" });
    paint(part, outline);
    return outline;
  }

  function stagePart(part) {
    const g = svgEl("g", {
      class: "part",
      "data-part": part.id,
      tabindex: "0",
      role: "button",
      "aria-label": part.name,
      "aria-pressed": "false",
    });
    paint(part, g);
    g.appendChild(outlineOf(part));
    return g;
  }

  // A tile in the tray: the same drawing, cropped to the part itself so a
  // half-millimetre ball is still visible when it is lying on the table.
  function tilePart(obj, part) {
    const svg = svgEl("svg", {
      viewBox: obj.viewBox || "0 0 400 400",
      class: "tilesvg",
      "aria-hidden": "true",
      focusable: "false",
    });
    const g = svgEl("g", {});
    paint(part, g);
    svg.appendChild(g);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tile";
    btn.dataset.part = part.id;
    btn.setAttribute("aria-label", "Put " + part.name + " back");
    btn.title = part.name + " — " + part.short.toLowerCase();
    btn.appendChild(svg);

    const cap = document.createElement("span");
    cap.className = "tilecap";
    cap.textContent = part.name.replace(/^The /, "");
    btn.appendChild(cap);

    return { btn: btn, svg: svg, group: g };
  }

  // Cropping needs a rendered box, so the tiles are measured after insertion.
  function cropTile(svg, group) {
    let bb;
    try {
      bb = group.getBBox();
    } catch (e) {
      return;
    }
    if (!bb || !bb.width || !bb.height) return;
    const pad = Math.max(bb.width, bb.height) * 0.14;
    svg.setAttribute(
      "viewBox",
      [bb.x - pad, bb.y - pad, bb.width + pad * 2, bb.height + pad * 2].join(" "),
    );
  }

  // Rebuilding the drawing on every change would steal focus from the part a
  // keyboard user just pressed, so the stage is only rebuilt when the object
  // changes. Everything else is a class update on the existing groups.
  let staged = { objectId: null, groups: {} };

  function markStage(part) {
    const g = staged.groups[part.id];
    if (!g) return;
    const out = state.out.has(part.id);
    g.classList.toggle("is-out", out);
    g.classList.toggle("is-active", state.selected === part.id);
    g.setAttribute("aria-pressed", String(out));
  }

  // All four drawings live in a 400x400 box, but a pen is tall and narrow, so
  // the frame is fitted to whatever the parts actually cover. Without this the
  // pen is drawn at a third of the stage and the small parts are unclickable.
  function fitFrame(svg, groups) {
    let box = null;
    groups.forEach((g) => {
      let b;
      try {
        b = g.getBBox();
      } catch (e) {
        return;
      }
      if (!b || (!b.width && !b.height)) return;
      if (!box) box = { x: b.x, y: b.y, r: b.x + b.width, b: b.y + b.height };
      else {
        box.x = Math.min(box.x, b.x);
        box.y = Math.min(box.y, b.y);
        box.r = Math.max(box.r, b.x + b.width);
        box.b = Math.max(box.b, b.y + b.height);
      }
    });
    if (!box) return;
    const w = box.r - box.x;
    const h = box.b - box.y;
    const pad = Math.max(w, h) * 0.06;
    svg.setAttribute("viewBox", [box.x - pad, box.y - pad, w + pad * 2, h + pad * 2].join(" "));
    svg.setAttribute("data-ratio", (w / h).toFixed(3));
    svg.style.setProperty("--ratio", String(w / h));
  }

  function render() {
    const obj = current();
    if (!obj) return;

    $("blurb").textContent = obj.blurb;

    if (staged.objectId !== obj.id) {
      staged = { objectId: obj.id, groups: {} };
      $("svg").setAttribute("viewBox", obj.viewBox || "0 0 400 400");
      const parts = $("parts");
      parts.textContent = "";
      obj.parts.forEach((part) => {
        const g = stagePart(part);
        staged.groups[part.id] = g;
        parts.appendChild(g);
      });
      fitFrame($("svg"), obj.parts.map((p) => staged.groups[p.id]));
    }
    obj.parts.forEach(markStage);

    // The tray must be visible before the tiles are measured: getBBox() on a
    // group inside a display:none subtree returns zeros, which would leave
    // every tile showing the whole drawing at thumbnail size.
    const tray = $("tray");
    tray.textContent = "";
    const loose = obj.parts.filter((p) => state.out.has(p.id));
    $("trayWrap").hidden = loose.length === 0;

    loose.forEach((part) => {
      const t = tilePart(obj, part);
      tray.appendChild(t.btn);
      cropTile(t.svg, t.group);
    });

    $("trayCount").textContent =
      loose.length === 0 ? "" : loose.length + " of " + obj.parts.length + " pieces on the table";

    $("count").textContent = state.out.size + " of " + obj.parts.length + " parts out";
    $("allBtn").disabled = state.out.size === obj.parts.length;
    $("resetBtn").disabled = state.out.size === 0;
    renderSide(obj);
    renderQuiz();
  }

  function renderSide(obj) {
    const part = partById(obj, state.selected);
    if (!part) {
      $("partName").textContent = "Pick a part";
      $("partShort").textContent = "";
      $("partFact").textContent =
        "Select a piece of the drawing to take it out and read what it is for.";
      $("partAbsence").hidden = true;
      $("whyBtn").disabled = true;
      $("whyBox").hidden = true;
      return;
    }
    $("partName").textContent = part.name;
    $("partShort").textContent = part.short;
    $("partFact").textContent = part.fact;

    if (state.out.has(part.id)) {
      $("partAbsence").hidden = false;
      $("partAbsence").textContent = "";
      const b = document.createElement("b");
      b.textContent = "Without it: ";
      $("partAbsence").appendChild(b);
      $("partAbsence").appendChild(document.createTextNode(part.absence));
    } else {
      $("partAbsence").hidden = true;
    }

    const saved = state.why[part.id];
    $("whyBox").hidden = !saved;
    $("whyQ").textContent = saved ? "Why it matters:" : "";
    $("whyA").textContent = saved || "";

    // Kept clickable while signed out on purpose: a disabled button says
    // nothing, while a click can explain what signing in is for.
    $("whyBtn").disabled = state.busy;
    $("whyBtn").textContent = saved ? "Ask again" : "Why does this matter?";
  }

  /* ---------- interaction ---------- */

  function selectPart(id) {
    const obj = current();
    if (!partById(obj, id)) return;
    state.selected = id;
    render();
    const side = $("side");
    if (side && side.scrollIntoView && window.matchMedia && window.matchMedia("(max-width: 840px)").matches) {
      side.scrollIntoView({ block: "nearest" });
    }
  }

  function togglePart(id) {
    const obj = current();
    const part = partById(obj, id);
    if (!part) return;
    if (state.out.has(id)) state.out.delete(id);
    else state.out.add(id);
    state.selected = id;
    render();
    if (state.out.size === obj.parts.length) {
      $("status").textContent = "Every piece is on the table. Try the rebuild below.";
      startQuiz();
    } else {
      $("status").textContent = "";
      if (state.quiz && state.out.size < obj.parts.length) hideQuiz();
    }
  }

  function takeAll() {
    const obj = current();
    if (!obj) return;
    obj.parts.forEach((p) => state.out.add(p.id));
    state.selected = null;
    render();
    $("status").textContent = "Every piece is on the table. Try the rebuild below.";
    startQuiz();
  }

  function resetAll() {
    state.out.clear();
    state.selected = null;
    state.why = {};
    render();
    $("status").textContent = "";
    hideQuiz();
  }

  /* ---------- rebuild quiz ---------- */

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // The clue is the part's own one-line job, so the quiz can never ask about
  // something the app did not just show.
  function makeQuestion(obj, part) {
    const others = obj.parts.filter((p) => p.id !== part.id).map((p) => p.name);
    const wrong = shuffle(others).slice(0, 3);
    return {
      partId: part.id,
      clue: part.short,
      answer: part.name,
      options: shuffle([part.name].concat(wrong)),
    };
  }

  function startQuiz() {
    const obj = current();
    if (!obj) return;
    state.quiz = {
      asked: 0,
      right: 0,
      total: obj.parts.length,
      question: makeQuestion(obj, obj.parts[0]),
    };
    nextQuestion();
  }

  function hideQuiz() {
    state.quiz = null;
    $("quiz").hidden = true;
  }

  function nextQuestion() {
    const obj = current();
    const q = state.quiz;
    if (!obj || !q) return;
    if (q.asked >= q.total) return finishQuiz();

    $("quiz").hidden = false;
    $("clue").textContent = "";
    const lead = document.createElement("span");
    lead.textContent = "Which part " + q.question.clue.charAt(0).toLowerCase() + q.question.clue.slice(1) + "?";
    const tag = document.createElement("b");
    tag.textContent = " Part " + (q.asked + 1) + " of " + q.total + ".";
    $("clue").appendChild(lead);
    $("clue").appendChild(tag);

    const opts = $("opts");
    opts.textContent = "";
    q.question.options.forEach((name) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "opt";
      b.textContent = name;
      b.addEventListener("click", () => answerQuiz(name, b));
      opts.appendChild(b);
    });

    $("verdict").textContent = "";
    $("verdict").className = "verdict";
    $("nextBtn").hidden = true;
    $("againBtn").hidden = true;
  }

  function answerQuiz(name, button) {
    const q = state.quiz;
    if (!q || q.locked) return;
    q.locked = true;
    const right = name === q.question.answer;
    if (right) q.right += 1;

    const obj = current();
    const part = partById(obj, q.question.partId);
    Array.prototype.forEach.call($("opts").children, (b) => {
      b.disabled = true;
      if (b.textContent === q.question.answer) b.classList.add("right");
    });
    if (!right) button.classList.add("wrong");

    $("verdict").className = "verdict " + (right ? "good" : "bad");
    $("verdict").textContent = right
      ? "Right. " + part.name + " — " + part.short.toLowerCase() + "."
      : "It is " + q.question.answer + " — " + part.short.toLowerCase() + ".";

    q.asked += 1;
    q.locked = false;
    if (q.asked >= q.total) {
      // The last answer keeps its own feedback on screen; only the headline
      // line changes to the final score, so the player still sees what they
      // got wrong a second ago.
      $("nextBtn").hidden = true;
      $("againBtn").hidden = false;
      $("clue").textContent = scoreLine(q);
      $("verdict").className =
        "verdict " + (q.right === q.total ? "good" : right ? "good" : "bad");
    } else {
      $("nextBtn").hidden = false;
      q.question = makeQuestion(obj, obj.parts[q.asked]);
    }
  }

  function scoreLine(q) {
    return "Rebuild done: " + q.right + " of " + q.total + " parts recognised.";
  }

  function finishQuiz() {
    const q = state.quiz;
    if (!q) return;
    $("quiz").hidden = false;
    $("clue").textContent = scoreLine(q);
    $("opts").textContent = "";
    $("verdict").textContent =
      q.right === q.total
        ? "You know this object now. Try another one, or ask why a part matters."
        : "Look at the drawing again and read the parts you missed, then play again.";
    $("verdict").className = "verdict " + (q.right === q.total ? "good" : "");
    $("nextBtn").hidden = true;
    $("againBtn").hidden = false;
  }

  function renderQuiz() {
    $("quiz").hidden = !state.quiz;
  }

  /* ---------- model ---------- */

  // The model is given exactly three things per part — the one-line job, the
  // verified fact and what happens without it — and nothing else. The last two
  // lines exist because the leaks were never random: they were contrast and
  // consequence ("the only part that", "rather than", "nothing else would"),
  // which need knowledge of the other parts to produce.
  const WHY_SYSTEM = [
    "You explain one part of an everyday object to a curious adult.",
    "You are given three things: the part's one-line job, one verified fact about it, and what the object is like without it. Those three are everything you know.",
    "Use only them, plus reasoning that follows directly from them. Putting them in your own words is the job.",
    "Never add a component, a number, a material, a measurement, a name or a piece of history that they do not contain.",
    'Never add a comparison or a consequence for another part — no "the only part that", no "rather than", no "nothing else would" — unless one of the three says it.',
    "If they do not settle the question, say what they do establish and stop there.",
    "Answer in 2 or 3 sentences of plain prose. No headings, no lists, no markdown.",
  ].join("\n");

  async function askWhy(part) {
    const obj = current();
    const user =
      "Object: " +
      obj.name +
      ".\nPart: " +
      part.name +
      " — " +
      part.short +
      ".\nVerified fact about this part: " +
      part.fact +
      "\nWhat the object is like without it: " +
      part.absence +
      "\n\nQuestion: why does this part matter to how the whole object behaves?";
    const res = await fetch(API + "/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + state.apiKey,
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        temperature: 0.4,
        messages: [
          { role: "system", content: WHY_SYSTEM },
          { role: "user", content: user },
        ],
      }),
    });
    if (res.status === 402) throw new Error("credits");
    if (!res.ok) throw new Error("The model did not answer (HTTP " + res.status + ").");
    const data = await res.json();
    const text =
      data && data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : "";
    return String(text || "").trim();
  }

  async function onWhy() {
    const obj = current();
    const part = partById(obj, state.selected);
    if (!part) {
      $("status").textContent = "Pick a part first.";
      return;
    }
    if (!state.apiKey) {
      $("status").textContent =
        "Sign in above to ask the model. Taking things apart and the rebuild work without signing in.";
      return;
    }
    state.busy = true;
    renderSide(obj);
    $("status").textContent = "";
    $("status").className = "status";
    try {
      const answer = await askWhy(part);
      state.why[part.id] = answer || "The model returned nothing.";
    } catch (e) {
      $("status").textContent = errorText(e);
      $("status").className = "status err";
    } finally {
      state.busy = false;
      renderSide(obj);
    }
  }

  function errorText(e) {
    if (e && e.message === "credits") {
      return "This needs credits. Add a little Pollen to your balance, or lower the budget in the sign-in panel.";
    }
    return (e && e.message) || "Something went wrong.";
  }

  /* ---------- object picker ---------- */

  function renderObjects() {
    const holder = $("objects");
    holder.textContent = "";
    objects().forEach((obj) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = obj.name;
      b.setAttribute("aria-pressed", String(obj.id === state.objectId));
      b.addEventListener("click", () => chooseObject(obj.id));
      holder.appendChild(b);
    });
  }

  function chooseObject(id) {
    if (state.objectId === id) return;
    state.objectId = id;
    state.out = new Set();
    state.selected = null;
    state.why = {};
    hideQuiz();
    $("status").textContent = "";
    $("status").className = "status";
    renderObjects();
    render();
  }

  /* ---------- wiring ---------- */

  function partFromEvent(e) {
    const el = e.target.closest ? e.target.closest("[data-part]") : null;
    return el ? el.getAttribute("data-part") : null;
  }

  function onStageClick(e) {
    const id = partFromEvent(e);
    if (id) togglePart(id);
  }

  function onStageKey(e) {
    const id = partFromEvent(e);
    if (!id) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      togglePart(id);
    } else if (
      e.key === "ArrowRight" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowUp"
    ) {
      e.preventDefault();
      const obj = current();
      const idx = obj.parts.findIndex((p) => p.id === id);
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      const next = obj.parts[(idx + step + obj.parts.length) % obj.parts.length];
      const el = $("parts").querySelector('[data-part="' + next.id + '"]');
      if (el) el.focus();
    }
  }

  function init() {
    const list = objects();
    if (!list.length) {
      $("status").textContent = "The object data did not load.";
      return;
    }
    state.objectId = list[0].id;
    renderObjects();
    render();

    $("svg").addEventListener("click", onStageClick);
    $("svg").addEventListener("keydown", onStageKey);
    $("svg").addEventListener("focusin", (e) => {
      const id = partFromEvent(e);
      if (id) selectPart(id);
    });

    $("tray").addEventListener("click", (e) => {
      const id = partFromEvent(e);
      if (id) togglePart(id);
    });

    $("allBtn").addEventListener("click", takeAll);
    $("resetBtn").addEventListener("click", resetAll);
    $("whyBtn").addEventListener("click", onWhy);
    $("nextBtn").addEventListener("click", nextQuestion);
    $("againBtn").addEventListener("click", () => {
      const obj = current();
      state.quiz = {
        asked: 0,
        right: 0,
        total: obj.parts.length,
        question: makeQuestion(obj, obj.parts[0]),
      };
      nextQuestion();
    });

    const widget = document.querySelector("polli-connect");
    if (widget) {
      const sync = () => {
        state.apiKey = widget.apiKey || null;
        if (state.apiKey) {
          $("connectBanner").hidden = true;
          $("connPill").hidden = false;
        }
        renderSide(current());
      };
      widget.addEventListener("change", sync);
      state.apiKey = widget.apiKey || null;
      if (state.apiKey) {
        $("connectBanner").hidden = true;
        $("connPill").hidden = false;
      }
    }

    renderSide(current());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.__app = {
    get apiKey() {
      return state.apiKey;
    },
    get objectId() {
      return state.objectId;
    },
    get out() {
      return Array.from(state.out);
    },
    get selected() {
      return state.selected;
    },
    get quiz() {
      return state.quiz;
    },
    get why() {
      return state.why;
    },
    objects: objects,
    current: current,
    partById: partById,
    chooseObject: chooseObject,
    togglePart: togglePart,
    selectPart: selectPart,
    takeAll: takeAll,
    resetAll: resetAll,
    makeQuestion: makeQuestion,
    startQuiz: startQuiz,
    answerQuiz: answerQuiz,
    shuffle: shuffle,
    WHY_SYSTEM: WHY_SYSTEM,
    errorText: errorText,
  };
})();
