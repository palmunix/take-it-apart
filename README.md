# Take it apart — open an everyday thing and see what each part is really for

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

Pull apart a ballpoint pen, a padlock, an LED bulb or an electric kettle, one piece at a time, and
read what each piece actually does. Then put the thing back together from memory: the app names a
job — *"starts and stops the writing tip"* — and you pick the part that does it.

Built for the [take it apart quest](https://github.com/pollinations/pollinations/issues/24040).

Live: **https://palmunix.github.io/take-it-apart/**

## The point of the quest, taken literally

The quest says the problem with AI pictures of mechanisms is that they invent parts. A generated
exploded view of a padlock will happily show six pins, a spring in the wrong place and a keyway
that leads nowhere, and someone learning from it learns something false.

So in this app **the model cannot describe the object at all**. Every part name, every one-line job,
every fact and every "without it" line lives in `data.js`, written by hand from how the object
actually works. The picture is hand-drawn SVG in the same file. The runtime never generates
geometry, never asks the model which parts exist, and never lets an answer overwrite a fact.

The model has exactly one job: answer *"why does this matter?"* about a part, using **only the fact
it was given**.

```
You are given one verified fact about the part. Use only that fact, plus reasoning that
follows directly from it.
Never invent a component, a number, a material, a measurement or a piece of history that is
not in the fact.
If the fact does not settle the question, say what it does establish and stop there.
```

That is the whole grounding strategy: the fact is the boundary, the model is allowed to reason
across it. If it drifts, the drift can only be in the explanation — the part list, the drawing and
the fact itself stay exactly as written.

## What is in the box

| Object | Parts | The one detail people get wrong |
| --- | --- | --- |
| Ballpoint pen | 8 | The ball is half a millimetre of tungsten carbide; it carries ink across and leaves soft-edged lines, which is why a pen writes best at an angle |
| Padlock | 8 | Five pins of different lengths; the key does not push them all the way, it lifts each to the shear line |
| LED bulb | 8 | The dome makes no light at all; a phosphor coating turns blue chip light white |
| Electric kettle | 8 | The switch is held closed by steam pushing a bimetallic strip, not by a timer |

Thirty-two parts, thirty-two facts, all checkable against a teardown.

## How a session runs

1. **Pick an object.** The stage shows a cutaway with every part drawn in its assembled position.
2. **Take parts out.** Click or press Enter on a part; it dims in the drawing and appears as a tile
   in the tray below, cropped to just that piece. The card on the right shows its name, its job, the
   fact, and — once it is out — what the object is like without it.
3. **Ask why** (optional, signed in). One request per part on `openai/gpt-5.4-nano`, sent with the
   verified fact and the absence line. Answers are kept per part, so switching around does not lose
   them.
4. **The rebuild.** When everything is on the table the quiz opens: eight questions, each with the
   part's own job as the clue and four part names as options. The score is honest — a wrong pick
   shows the right answer and does not count.

Taking things apart and the whole rebuild work signed out. Only the "why" question needs a key.

## Billing and privacy

Everything runs in the browser — no build step, no server, no account, no stored history. Three
files: `index.html`, `data.js`, `app.js`.

Pollinations is the only backend. Payment goes through the `<polli-connect>` widget with a **$2
budget over 7 days**, spending your own Pollen credits; a "why" answer costs a fraction of a cent
on this model. A `402` becomes a plain sentence about adding Pollen rather than a stack trace.
The app sends nothing to the model except the object name, the part name, its job, its fact and its
absence line.

## Accessibility

The drawing is a `role="group"` of real focusable `role="button"` groups with `aria-label` and
`aria-pressed`; arrow keys move between parts, Enter and Space toggle them. The tray tiles are real
`<button>` elements. Status, verdict and the part card are `aria-live`. Focus rings are visible, the
stage keeps keyboard focus across re-renders (the SVG is rebuilt only when the object changes), and
there is no horizontal scroll at 320 px.

## Tests

```bash
node build-harness.mjs      # writes test-harness.html with the CDN widget stubbed
node --check app.js && node --check data.js
```

Open `test-harness.html` over any static server and load `page-tests.js` — **96 assertions**,
run against the real page in a browser, covering:

- data integrity for all four objects: unique ids and names, no part outside the frame, facts long
  enough to be facts, no fact mentioning the model, no hedging words, no HTML in text
- drawing: one group per part, keyboard roles, the tray appearing and hiding, every tile cropped to
  its own part rather than the whole object
- taking a part out and putting it back, the absence line appearing only when it is out, take-all,
  reset, switching objects starting clean
- the quiz: four distinct options per question, the answer always present, every option belonging to
  the object, scoring, a locked question refusing a second answer, the end-of-game score
- the model: no request while signed out, one request per "why", the exact model id, the fact sent
  verbatim, the system prompt forbidding invention, a `402` surfacing as a credits message, and a
  hostile reply that tries to overwrite the part fact being ignored
- layout: no horizontal overflow, focus surviving a toggle

The harness stubs `polli-connect` and `fetch`, so the suite is deterministic and spends no credits.

## Auditing the facts against a model

The hand-written facts only help if a model can explain them without adding anything. `audit-why.mjs`
checks that directly: for every part it sends the real `WHY_SYSTEM` (read out of `app.js`, so the audit
tests what ships), then hands the answer to a second, stricter pass that has to quote any detail the
prompt did not contain.

```bash
node audit-why.mjs --base http://localhost:8080/v1 --model <model> --key <key> --jobs 4
```

It writes `audit-why.json` and prints a short report. It is worth running against any cheap local model:
if a weaker model stays inside the facts, the prompt is doing its job rather than the model's world
knowledge.

The first run scored 6 of 32. The leaks had a consistent shape — **contrast and consequence**: *"the only
part that"*, *"rather than"*, *"nothing else would"*, *"if you removed it"*. Those need knowledge of the
other seven parts, which is precisely what the model is not given. Adding one line that forbids
comparisons and consequences scored 26, and grounding the checker in the exact prompt the model received
(rather than just the fact) scored **28 of 32**. The four that remain are one-step consequences the prompt
explicitly allows, such as "the strip trips" being described as switching the kettle off.

Two findings that were about the harness, not the app, are worth knowing if you extend it:

- A small `max_tokens` looks exactly like a bad answer. The model spends ~150 tokens reasoning before it
  writes, so a tight budget truncates mid-sentence and leaves the second pass with nothing to check. The
  script now flags truncation as its own category.
- The second pass must be given everything the first pass was given. Checking an answer against the fact
  alone flags the model for using the absence text, the object name or the part name.

A single part can be re-checked without walking all thirty-two, and the new verdict is merged into the
existing report rather than replacing it:

```bash
node audit-why.mjs --only padlock/drivers,bulb/dome --jobs 2
```

Re-running the four leftovers scored three of them clean, which says more about how thin the line is
between a consequence and an invention than about the prompt: verdicts on boundary cases move between
runs. What the audit is good for is catching a *class* of leak, not certifying a sentence.

## Why the drawings are SVG and not images

A generated image of a padlock is the exact failure the quest is about, and it is also unclickable.
Hand-written SVG gives each part real geometry, so the part you click is the part you read about, the
tray tile can be cropped to the piece itself, and nothing has to guess where a part is. One rule
learned while drawing them: no part may be a zero-width path with only a stroke, because `getBBox()`
ignores stroke width and the part ends up with no box at all.

## License

MIT.
