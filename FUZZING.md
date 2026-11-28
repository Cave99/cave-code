# FUZZING.md: agent guide

`fz` is a CLI over a persistent browser. Each command takes about 100–200ms and prints a few terse lines.
Add `--json` for `{ok, command, data, errors, screenshot?}`. Exit code 0 means ok and 1 means failure.
`fz --help` lists every command; `fz <cmd> --help` gives options and an example.

Setup: start the app (`npm run demo`), then `node bin/fz.js …` (or `npm link` once and use `fz`).
The daemon starts on the first command. `fz stop` closes your session; `fz stop --all` ends the daemon.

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

## The loop: inspect → act → errors → check
```sh
fz login && fz reset && fz seed && fz open-doc welcome   # teleport to a known state (no UI)
fz inspect                       # what can I touch?
fz click e18 --diff              # act; print only what appeared/disappeared/changed
fz errors                        # anything break? ("none" = clean)
fz check                         # errors + editor schema + layout + perf budgets + open overlays
```
`inspect` output, one element per line:
```
[toolbar "Formatting"]           <- container (dialog, listbox, toolbar, editor...)
e17 button "Block type" [expanded]
e26 button "Add row" [disabled]
f1e14 textbox "Title" ="Welcome" [active]   <- value, focus
e90 generic :"raw div" [clickable] ?unreachable   <- no role/name/testid: add a data-testid
```
`--diff` output (on any action, or `inspect --diff`): `+` appeared, `-` gone, `~` changed, then `(N unchanged)`.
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
fz press Mod+B ArrowLeft*3 Enter      # Mod = Ctrl/Cmd; *n repeats
fz select word-left 2                 # also left/right/up/down/home/end/all
fz paste '<b>x</b>' --html            # real Mod+V from the clipboard
fz hover 'button "Help"'; fz click-outside
fz fault offline 3                    # next 3 actions: API offline (also http500 [n], slow <ms> [steps], clear)
```
Faults only hit `fuzz.faultUrls`. Requests broken on purpose are not reported as errors, but the app's
reaction is (unhandled rejections, a false "Saved", lost edits).

### Bridge, layout, perf
- `fz editor-state [--normalized]` · `fz editor-check` · `fz editor-load fixtures/x.json` (setup only).
  Never use the bridge to make the change you're testing. Drive the UI and read with the bridge.
- `fz layout`: horizontal overflow, zero-size or occluded controls, broken images, clipped labels, WCAG contrast.
  No screenshot needed. Use `fz screenshot` only when a human or a vision model must judge looks.
- `fz perf`: last action ms, long tasks since the last call, CLS, retained heap (MB after GC).
- `fz viewport mobile` (presets in config, or `390x844`) · `fz layout --viewports` checks every preset in one call.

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
save → reload → equal. `--strict` also fails actions that time out (a covered or unstable target) instead of skipping them.
`--collab`: each step one of two users acts on the same doc. At the end both settle and reload, and must see the same
document (`collab-converge`). A user who edited since their last load must keep their work, or be shown the
`fuzz.collab.conflict` target (`lost-update`). Use `collab.expect: 'converge'` for real-time apps (live states must match).
`fz config` prints every effective setting.
A failure writes `repro/<time>-seed<n>/`, shrinks it with parallel ddmin, and exits 1.

## Writing a repro
A failing `fz fuzz` writes one. To hand-write one from exploration:
1. Use `fz log` to keep the fewest lines that still show the bug (remove one, re-run, confirm).
2. Start with teleports (`fz reset`, `fz seed`, `fz login`, `fz open-doc <id>`), then the actions, then the
   observation (`fz check`, `fz errors`, `fz editor-state --normalized`).
3. Write expected vs actual, one line each, and attach `fz screenshot`.

A repro dir holds `invariant.txt`, `actions.sh`/`.json`, `shrunk.sh`/`.json`, `failure.png`, `shrunk-failure.png`,
`state-before.json`, `state-after.json`, `errors.json` and `meta.json`. `fz replay <dir>` re-runs the shrunk
log (`--full` for everything). It prints `REPRODUCED` and exits 1, or `NOT REPRODUCED` and exits 0 once fixed.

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
When CI's fuzz job fails it uploads `repro/` as an artifact. Link to that rather than re-running.

## Rules
- Real events only: click, hover, press, type, paste. The bridge is for reads, fixtures and validation.
- If something can't be targeted by role+name, add a `data-testid` in the app and note it. Never use selectors.
- Expected noise goes in `allowlist` (or `layout.allow`) in `fuzz.config.ts` with a `reason`. Never silence a real error.
