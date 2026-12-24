// Audits the thirty-two hand-written facts against the model that the app
// actually talks to. Two passes per part:
//
//   1. explain — the real WHY_SYSTEM plus the real user prompt, so the answer
//      is what a player would see.
//   2. verify  — a strict fact-checker that is given only the fact and the
//      answer, and has to name any claim the fact does not support.
//
// Anything the explainer cannot cover without inventing is either a badly
// worded fact or a question the fact does not answer, and both are worth
// fixing in data.js. Run against the Strata box on the LAN to keep it free:
//
//   node audit-why.mjs [--base http://192.168.0.210:8080/v1]
//
// Results land in audit-why.json and a short report on stdout.

import { readFile, writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = flag("base", "http://192.168.0.210:8080/v1");
const MODEL = flag("model", "qwen4-35b-a3b-ud-iq4_xs");
const KEY = flag("key", "strata-local");
const CONCURRENCY = Number(flag("jobs", "4"));

const here = new URL("./", import.meta.url).pathname;

// The system prompt is read out of app.js instead of being copied here, so the
// audit keeps testing exactly what ships. The array is evaluated rather than
// JSON-parsed: it is JavaScript, and it contains quoted text.
async function whySystem() {
  const src = await readFile(here + "app.js", "utf8");
  const m = src.match(/const WHY_SYSTEM = (\[[\s\S]*?\])\.join\("\\n"\);/);
  if (!m) throw new Error("could not find WHY_SYSTEM in app.js");
  return new Function("return " + m[1])().join("\n");
}

async function loadParts() {
  const src = await readFile(here + "data.js", "utf8");
  const win = {};
  new Function("window", src)(win);
  const rows = [];
  for (const o of win.TAKE_IT_APART_OBJECTS) {
    for (const p of o.parts) {
      rows.push({
        objectId: o.id,
        object: o.name,
        partId: p.id,
        name: p.name,
        short: p.short,
        fact: p.fact,
        absence: p.absence,
      });
    }
  }
  return rows;
}

async function chat(messages, maxTokens) {
  const res = await fetch(BASE + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.4,
      max_tokens: maxTokens,
      messages,
    }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content || "").trim();
}

// The checker has to look for *invented specifics*, not for paraphrase: an
// answer that restates the fact in other words is exactly what the prompt
// asks for, so flagging that would drown the real problems.
const CHECKER = [
  "You fact-check one answer against the exact prompt its writer was given.",
  "Flag only concrete detail the answer adds that the prompt does not contain:",
  "a new component, number, size, material, name, mechanism, comparison or date.",
  "Restating the prompt in different words is fine. So is a conclusion that follows",
  "directly from it, and so is anything carried by the object's name or the part's",
  "name (a 'LED bulb' is an LED; a part called 'phosphor' is phosphor).",
  "Flag detail that is true in general but absent from the prompt, because the",
  "writer was not allowed to know it.",
  "One line per flag, quoting the invented words, prefixed with 'UNSUPPORTED: '.",
  "If nothing was invented, reply with exactly: CLEAN",
].join("\n");

function explainPrompt(p) {
  return (
    "Object: " +
    p.object +
    ".\nPart: " +
    p.name +
    " — " +
    p.short +
    ".\nVerified fact about this part: " +
    p.fact +
    "\nWhat the object is like without it: " +
    p.absence +
    "\n\nQuestion: why does this part matter to how the whole object behaves?"
  );
}

async function auditOne(p, system) {
  const started = Date.now();
  const why = await chat(
    [
      { role: "system", content: system },
      { role: "user", content: explainPrompt(p) },
    ],
    1200,
  );
  const explainMs = Date.now() - started;

  // The checker is handed the prompt verbatim, not a summary of it. Anything
  // less and it flags the model for using the object name, the part name or the
  // absence text — all of which the model legitimately received.
  const verdict = await chat(
    [
      { role: "system", content: CHECKER },
      { role: "user", content: "The writer was given exactly this:\n\n" + explainPrompt(p) + "\n\nAnswer:\n" + why },
    ],
    900,
  );

  const sentences = (why.match(/[^.!?]+[.!?]/g) || []).length;
  return {
    key: p.objectId + "/" + p.partId,
    explainMs,
    why,
    verdict,
    // A reply that stops mid-sentence is a budget bug, not a content problem.
    truncated: !/[.!?"']$/.test(why),
    clean: /^\s*CLEAN\s*$/i.test(verdict),
    sentences,
  };
}

async function pool(items, size, worker) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await worker(items[i], i);
      }
    }),
  );
  return out;
}

const system = await whySystem();
const allParts = await loadParts();

// --only object/part,object/part re-audits just the parts whose verdict is
// still in question, which is faster than waiting on all thirty-two.
const only = flag("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const parts = only.length
  ? allParts.filter((p) => only.includes(p.objectId + "/" + p.partId))
  : allParts;
if (!parts.length) throw new Error("--only matched no parts");

console.log("auditing " + parts.length + " parts against " + MODEL + " at " + BASE);
console.log("WHY_SYSTEM loaded from app.js (" + system.length + " chars)\n");

const results = await pool(parts, CONCURRENCY, async (p, i) => {
  try {
    const r = await auditOne(p, system);
    process.stdout.write((r.clean ? "." : "X") + (i % 10 === 9 ? " " : ""));
    return r;
  } catch (e) {
    process.stdout.write("!");
    return { key: p.objectId + "/" + p.partId, error: e.message };
  }
});

const failed = results.filter((r) => r.error);
const cut = results.filter((r) => !r.error && r.truncated);
const dirty = results.filter((r) => !r.error && !r.truncated && !r.clean);
const long = results.filter((r) => !r.error && r.sentences > 4);

// A --only run merges into the existing report instead of replacing it, so a
// partial re-audit never loses the other verdicts.
let report = { base: BASE, model: MODEL, results };
if (only.length) {
  try {
    const prev = JSON.parse(await readFile(here + "audit-why.json", "utf8"));
    if (Array.isArray(prev.results)) {
      const fresh = new Map(results.map((r) => [r.key, r]));
      const merged = prev.results.map((r) => fresh.get(r.key) || r);
      for (const r of results) if (!merged.some((m) => m.key === r.key)) merged.push(r);
      report = { base: BASE, model: MODEL, results: merged };
    }
  } catch (e) {
    // No previous report: the fresh results are the whole report.
  }
}

await writeFile(here + "audit-why.json", JSON.stringify(report, null, 2));

console.log(
  "\n\n" + (results.length - failed.length - dirty.length - cut.length) + "/" + results.length + " clean",
);
if (failed.length) console.log("\nfailed to run:\n  " + failed.map((r) => r.key + " — " + r.error).join("\n  "));
if (cut.length) console.log("\ntruncated (raise max_tokens):\n  " + cut.map((r) => r.key).join("\n  "));
if (dirty.length) console.log("\nunsupported claims:\n  " + dirty.map((r) => r.key).join("\n  "));
if (long.length) console.log("\nlonger than four sentences:\n  " + long.map((r) => r.key + " (" + r.sentences + ")").join("\n  "));
console.log("\nfull text in audit-why.json");
