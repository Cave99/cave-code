# FUZZING.md: agent guide

`fz` is a CLI over a persistent browser. Each command takes about 100–200ms and prints a few terse lines.
Add `--json` for `{ok, command, data, errors, screenshot?}`. Exit code 0 means ok and 1 means failure.
`fz --help` lists every command; `fz <cmd> --help` gives options and an example.
Setup: start the app (`npm run demo`), then `npx fz …`. The daemon starts on the first command;
`fz stop` closes your session, `fz stop --all` ends it. `fz config` shows which checks are on and off, and why.

## Parallel agents: one session each
`--session <id>` (or `FZ_SESSION=<id>`) gives you your own browser context (cookies, refs, error
buffer, action log) **and** your own backend tenant, if the app adapter is `isolated`. Sessions share one
Chromium and never block each other. `fz sessions` lists them.
```sh
export FZ_SESSION=agent-3        # once per agent; then every command is isolated
```
**Multi-user bugs** (lost updates, stale tabs, sync): give two sessions the *same* tenant, then interleave.
```sh
export FZ_TENANT=shared-1
fz --session alice open-doc welcome; fz --session bob open-doc welcome   # (after login/reset/seed as alice)
fz --session alice type 'textbox "Title"' ' A'; fz --session bob type 'textbox "Title"' ' B' --diff
fz --session bob check            # expect a conflict warning, never silent loss
```

## The loop: inspect → act → errors → check → expect
```sh
fz login && fz reset && fz seed && fz open-doc welcome   # teleport to a known state (no UI)
fz inspect                       # what can I touch?
fz click e18 --diff              # act; print only what appeared/disappeared/changed
fz errors                        # anything break? ("none" = clean)
fz check                         # errors + editor schema + layout + perf budgets + open overlays
fz settle && fz reload && fz expect 'textbox "Title"' value='Q3 plan'   # did it do the RIGHT thing?
```
`check` proves nothing broke; only `expect` proves the outcome. Assertions (they poll up to 2s): `visible`
`hidden` `checked` `unchecked` `enabled` `disabled` `value=..` `value~=regex` `text=..` `text~=regex` `count=n`, on a
target, `url`, or `editor` (its text).
`inspect` output, one element per line:
```
[toolbar "Formatting"]           <- container (dialog, listbox, toolbar, editor...)
e17 button "Block type" [expanded]
e26 button "Add row" [disabled]
f1e14 textbox "Title" ="Welcome" [active]   <- value, focus
e90 generic :"raw div" [clickable] ?unreachable   <- no role/name/testid: add a data-testid
```
`--diff` output (on any action, or `inspect --diff`): `+` appeared, `-` gone, `~` changed, then `(N unchanged)`,
then changed visible text (prices, totals, status lines, headings), paired by where it is:
```
~ text "$100.00" -> "$90.00" in main
+ text "SAVE20 applied" in main
```
Plain `inspect` also lists live values (status, alert, meter...: what the app announces as a result) as
`= status "Total" "$90.00"` lines; `inspect --values` lists all visible text (one `· "…"` line each).
- Refs (`e12`) last until the next inspect, or the next `--diff`. Use `inspect --in dialog` to list one container.
- Every action reports `! N new page errors` the moment something breaks, and `! slow: …` over the perf budget.

### Targets
A ref, or a stable form that also works in scripts and flows: `button "Bold"` · `button "Bold" #2` ·
`paragraph #5` (nameless: nth of that role) · `tid=save` · `f1:button "OK"` (iframe 1).
Logs always store the stable form. CSS and XPath are rejected by design. Misses fail in about 1s with
near misses; disabled targets say so; covered targets name the element that intercepts the click.

### Acting
```sh
fz type 'textbox "Title"' 'Q3 plan'   # click the target, then real key events
fz type 'more text'                   # into whatever has focus
fz type 'spinbutton "Qty"' 3 --replace --submit   # select existing content first; Enter afterwards
fz press Mod+B ArrowLeft*3 Enter      # Mod = Ctrl/Cmd; *n repeats
fz select word-left 2                 # also left/right/up/down/home/end/all
fz paste '<b>x</b>' --html            # real Mod+V from the clipboard
fz hover 'button "Help"'; fz click-outside
fz fault offline 3                    # next 3 actions: API offline (also http500 [n], slow <ms> [steps], clear)
```
Faults only hit `fuzz.faultUrls`; the requests themselves aren't errors, but the app's reaction is.

### Seeing the page (screenshots, fast)
```sh
fz screenshot --max 800 --jpeg        # ~40KB, longest side 800px (scaled at capture, no resize pass)
fz screenshot --marks                 # every interactive element boxed and labelled with its ref, + the ref list
fz screenshot --el dialog             # crop to one target: a dialog, 'row "Apples"', 'table "Cart"'
fz click e12 --screenshot             # any command: act, then attach a screenshot
```
Every screenshot is also written to `.fz/shots/<session>/latest.png` (`.jpg` with `--jpeg`), so you can read a fixed
path after any command without parsing output. `--marks` is the quickest way to connect what you see to what you can
click: the labels are the same refs `fz click e12` takes. Failures always carry one: `repro/<dir>/failure.png`, and
`fz replay <dir> --shots` saves a JPEG after every step (`replay-steps/007-click.jpg`) listed with its action.

### Bridge, layout, perf
- `fz editor-state [--normalized]` · `fz editor-check` · `fz editor-load fixtures/x.json` (setup only).
  Never use the bridge to make the change you're testing. Drive the UI and read with the bridge.
- `fz layout`: horizontal overflow, zero-size or occluded controls, broken images, clipped labels, WCAG contrast.
  No screenshot needed. Use `fz screenshot` only when a human or a vision model must judge looks.
- `fz perf`: last action ms, long tasks since the last call, CLS, retained heap (MB after GC).
- `fz viewport mobile` (presets in config, or `390x844`) · `fz layout --viewports` checks every preset in one call.

## State invariants (business rules, checked everywhere)
A check proves one journey. An invariant states a rule and fz asserts it after **every** step wherever it applies,
so whatever sequence the fuzzer used to get there is checked:
```ts
invariants: {
  'totals-add-up': { when: 'status "Total"',
    assert: async ({ num }) => (await num('status "Total"')) === (await num('status "Subtotal"'))! - (await num('status "Discount"'))! || 'total != subtotal - discount' },
  'saved-badge': { route: '^/doc/', expect: [`'status "Save state"' text~=^(Saved|Saving)`] },
},
milestones: { review: 'heading "Review order"', confirmed: { route: '^/orders/' } },
```
Helpers: `text`, `value`, `num` (first number: `"$1,234.50"` -> 1234.5), `visible`, `count`, `page`, `url`. `fz check`
evaluates the ones that apply to the page you're on and lists them (`asserted: totals-add-up`).
A failure is a shrinkable `state` failure. The end-of-run coverage says how often each rule was asserted, and which
were **never** asserted (the page they apply to was never reached): add a milestone and `--require` it.

## Outcome checks (what users care about)
Name the outcomes that matter in `fuzz.config.ts`. They're CLI lines ending in `expect`, so they run from fresh state
in parallel, fail with what was actually seen, write a repro, and replay:
```ts
checks: { 'title-persists': { description: 'Renamed note keeps its title after reload',
  steps: [`set-title 'Quarterly plan'`, 'settle', 'reload', `expect 'textbox "Title"' value='Quarterly plan'`], fuzz: true } }
```
`fz checks` runs all of them (`fz checks <name>`, `--viewport all`). A check is also a command (`fz title-persists`).
`fuzz: true` replays it mid-fuzz from random states: a failing `expect` becomes a shrinkable `outcome` failure.
Use `fuzz: true` only for checks that set an absolute state ("set title to X"), not toggles. A recorded flow that ends
in `expect` lines is a check in waiting: `fz flow-save`, then move it under `checks`.
`requires: ['two-widgets']` runs prerequisite flows first (recursively), so a check states only its own steps;
`milestone: 'review'` counts the milestone as reached when the check passes.

## Exploring flows semantically
1. Name the flow in user terms ("turn a list item into a table row") and teleport to a fixture that sets it up.
2. Take small UI steps with `--diff` and run `check` at milestones.
3. Probe where the mechanical fuzzer is weak: long text, rich-HTML paste, undo/redo around widgets,
   Escape/outside-click/Tab on every overlay, `fault offline` mid-edit then reload, `fault slow 1500` then type.
4. Compare intent against `editor-state --normalized`.
5. Save sequences worth repeating; they become commands (and fuzz actions with `--fuzz`):
   ```sh
   fz log
   fz flow-save add-unit --from 5 --to 8 --param 'unit= (kg)' --desc 'Append unit to Qty header'
   fz add-unit ' (lb)'
   ```

## Mechanical fuzzing
```sh
fz fuzz --steps 50 --seed 7                     # same seed => same log (.fz/runs/seed-7.log)
fz fuzz --steps 50 --seed 1 --runs 40 --workers 4 --strict
fz fuzz --steps 50 --seed 1 --runs 16 --viewport all          # every seed at every preset
fz fuzz --steps 30 --seed 1 --runs 16 --collab                # two users, one doc, shared tenant
```
Workers share one Chromium; each has its own context and tenant. Logs are identical at any worker count:
the harness waits out app timers per step (quiescence), `Date.now()` jumps per step (`clockStepMs`), and targets
are picked by rendezvous hashing. Checked after every step: no new errors, `editor-check`, `layout`, perf
budgets, and after Escape or an outside click that the overlay is gone and Tab moves focus. At the end (and every
`roundTripEvery` steps): undo-all → initial state, redo-all → head of history, heap growth, save settles, and
save → reload → equal (editor state **and** `fuzz.persist` fields, e.g. a title). Form fields get hostile input
(injection, bidi, numbers, 20k-char pastes). An XSS canary fails the run if any payload executes. `--strict` fails
actions that time out instead of skipping them. `--navigation follow` explores multi-page workflows instead of
returning to the doc.
`--collab`: each step one of two users acts on the same doc. At the end both settle and reload, and must see the same
document (`collab-converge`). A user who edited since their last load must keep their work, or be shown the
`fuzz.collab.conflict` target (`lost-update`). Use `collab.expect: 'converge'` for real-time apps (live states must match).
`fz config` prints every effective setting.
A failure is replayed `--confirm 2` times (stable vs FLAKY), written to `repro/<time>-seed<n>/`, shrunk with parallel
ddmin to the smallest log that still shows *the same bug* (same check/rule/diff path/issue, not just the same
category), and exits 1.

Coverage and depth:
```sh
fz fuzz --runs 16 --require milestone:review,invariant:totals-add-up>=5   # fail if green but never got there
fz fuzz --runs 8 --profile all --viewport all \
  --require '[viewport=mobile,profile=returning]milestone:confirmed+invariant:final-total@confirmed'
                                     # ...in ONE run of that configuration, rule checked ON that page
fz fuzz --runs 500 --budget 5m       # time box: as many jobs as fit
fz corpus [--prune]                  # prefixes, milestones they reach, stale ones, where they came from
fz fuzz --runs 32 --shard 2/4 --coverage-out .fz/cov-2.json               # CI matrix; then:
fz coverage .fz/cov-*.json --require milestone:confirmed                  # merged, judged as a whole
fz fuzz --guided 0.8                 # 80% of seeds start from a corpus prefix that reached something new
```
The corpus (`.fz/corpus/`, one per start page x navigation x profile) collects action prefixes that first reached a
new route, UI state (which controls and dialogs exist, not typed text), app state or milestone. It is frozen per run,
so a fixed seed is still deterministic against a given corpus; `--no-corpus` ignores it. A replayed prefix counts
toward `--steps` (at least a third stay exploration). Prefixes whose actions keep failing to run are stale and pruned;
a corpus written by an incompatible fz is ignored, not misread. In CI, restore it from main (see the workflow).
Profiles: `--profile <name>` (or `FZ_PROFILE`) for an agent session plays that role; config `profiles` say how to
set one up (`setup` flows) and login receives `{profile}`. `--browser firefox,webkit` (or `all`) adds engines; `--junit out.xml` for CI.

## Writing a repro
A failing `fz fuzz` writes one. To hand-write one from exploration:
1. Use `fz log` to keep the fewest lines that still show the bug (remove one, re-run, confirm).
2. Teleports first (`fz reset`, `fz seed`, `fz login`, `fz open-doc <id>`), then the actions, then an `fz expect`
   that states the correct outcome, so the repro fails on its own. Attach `fz screenshot`.

A repro dir holds the full and shrunk logs (`.sh`/`.json`), `invariant.txt` (with the bug key), screenshots,
state before/after and errors. `fz replay <dir>` re-runs it: `REPRODUCED` (exit 1), `DIFFERENT FAILURE` (a different
bug, exit 1), or `NOT REPRODUCED` (exit 0) once fixed. `--shots` adds a screenshot per step.
`fz export <dir> [--out e2e/x.spec.ts]` writes it as a `@playwright/test` spec: native locators and `expect` for the
UI steps, `fzFixture` (from `fz/playwright`) for teleports and fz's oracle as the final assertion, so the finding
becomes a permanent regression test in your existing suite. To run it on fz's bundled Chromium (no download):
```js
// playwright.config.mjs
import { bundledChromium } from 'fz/playwright';
export default defineConfig({ use: { launchOptions: { executablePath: await bundledChromium(), args: ['--disable-dev-shm-usage'] } } });
```

## Attaching to a PR
`repro/` is gitignored, so copy the PNG you need (or upload it in the GitHub UI):
````md
**Bug:** listbox "Block types" stays open after Escape (overlay-hygiene)
**Repro** (shrunk 44 → 2 steps, seed 9):
```sh
fz reset && fz seed && fz login && fz open-doc welcome
fz click 'button "Block type"'
fz press Escape
fz check   # expect: no open overlays
```
**Screenshot:** ![failure](docs/bugs/block-type-escape.png)
**Verify fix:** `fz replay repro/<dir>` → NOT REPRODUCED
````
(CI uploads `repro/` as an artifact on failure: link it.)

## Rules
- Real events only: click, hover, press, type, paste. The bridge is for reads, fixtures and validation.
- Can't target it by role+name? Add a `data-testid` in the app. Never use selectors.
- Expected noise goes in `allowlist`/`layout.allow` with a `reason`. Never silence a real error.
