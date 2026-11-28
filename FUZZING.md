# FUZZING.md: agent guide

`fz` is a CLI over a persistent browser. Every command takes about 100–200ms and prints a few
terse lines. Add `--json` for `{ok, command, data, errors, screenshot?}`. Exit code 0 means ok and 1 means failure.
Run `fz --help` (or `fz --help --json`) for every command, with arguments and an example.

Setup: start the app (`npm run demo`), then use `node bin/fz.js …` (or `npm link` once and use `fz`).
The daemon starts on the first command. `fz stop` ends it.

## The loop: inspect → act → errors → check

```sh
fz login && fz reset && fz seed && fz open-doc welcome   # teleport to a known state (no UI)
fz inspect                       # what can I touch?
fz click e18                     # act through a ref from the last inspect
fz errors                        # anything break? ("none" = clean)
fz check                         # errors + editor schema check + open overlays
```

`inspect` output, one element per line:
```
[toolbar "Formatting"]           <- container header (dialog, listbox, toolbar, editor...)
e17 button "Block type"
e26 button "Add row" [disabled]
f1e14 textbox "Title" ="Welcome" [active]   <- value, focus
e66 checkbox "Task item checkbox for A task"
e90 generic :"raw div" [clickable] ?unreachable   <- no role/name/testid: add a data-testid
```
- Refs (`e12`) last until the next `inspect`. After any action that changes the page, re-inspect before using refs.
- `inspect --all` adds non-interactive nodes (paragraphs, cells, headings) for editor work.
- Any action reports `! N new page errors` the moment something breaks. Follow up with `fz errors`.

### Targets
A target is a ref, or a stable semantic form that also works in scripts and flows:
`button "Bold"` · `button "Bold" #2` (2nd match) · `paragraph #5` (nameless: nth of that role) ·
`tid=save` (data-testid) · `f1:button "OK"` (inside iframe 1).
The action log always stores the semantic form, never refs. CSS and XPath are not accepted, by design.

### Acting
```sh
fz type 'textbox "Title"' 'Q3 plan'   # click the target, then real key events
fz type 'more text'                   # into whatever has focus
fz press Mod+B ArrowLeft*3 Enter      # Mod = Ctrl/Cmd; *n repeats
fz select word-left 2                 # Shift+keys; also left/right/up/down/home/end/all
fz paste '<b>x</b>' --html            # real Mod+V from the clipboard
fz hover 'button "Help"'; fz click-outside
fz screenshot                         # prints a path; or add --screenshot to any command
```
Missing targets fail fast with near misses: `no element matches cell "Qty"; cells on page: ...`.
Disabled targets say so instead of timing out.

### Editor bridge (read-only during exploration)
`fz editor-state [--normalized]` · `fz editor-check` · `fz editor-load fixtures/x.json` (setup only).
Never use the bridge to *make* the change you are testing. Drive the UI and use the bridge to read and verify.

## Exploring flows semantically
1. Name the flow in user terms ("convert a list item into a table row") and teleport to a fixture that sets it up.
2. Inspect, then do the smallest UI step toward it. Re-inspect, check `errors` after each step, and run `check` at milestones.
3. Probe the edges the mechanical fuzzer is weak at: very long text, paste of rich HTML/tables, rapid
   undo/redo around widget actions, Escape and outside clicks on every overlay, Tab out of every overlay,
   reload mid-save (`fz goto` the same URL).
4. Compare intent against state. After an action, `editor-state --normalized` should show what a user expects.
5. Save useful sequences so you (and the fuzzer) can reuse them:
   ```sh
   fz log                                                  # numbered history
   fz flow-save add-unit --from 5 --to 8 --param 'unit= (kg)' --desc 'Append unit to Qty header'
   fz add-unit ' (lb)'                                     # now a command, listed in --help
   ```
   Add `--fuzz` (for flows without params) to put the flow in the mechanical fuzzer's action pool.
   Hand-written macros live under `macros` in `fuzz.config.ts`. Flows are JSON in `fuzz/flows/`.

## Mechanical fuzzing
```sh
fz fuzz --steps 50 --seed 7            # same seed => same action log (.fz/runs/seed-7.log)
fz fuzz --steps 50 --seed 1 --runs 20  # sweep seeds 1..20, stop at first failure
```
Checked after every step: no new errors and `editor-check`. After Escape or an outside click with an overlay open: the overlay is gone and Tab moves focus.
At the end, and every `roundTripEvery` steps: undo-all returns to the initial state, redo-all returns to the head of history,
and save → reload → equal (normalized). On failure it writes `repro/<time>-seed<n>/`, shrinks it, and exits 1.

## Writing a repro
A failing `fz fuzz` writes one for you. To hand-write one from an exploration:
1. `fz log` and keep the minimal lines that still show the bug (remove lines and re-run them to confirm).
2. Start the script with teleports (`fz reset`, `fz seed`, `fz login`, `fz open-doc <id>`), then the
   actions, then the observation (`fz check`, `fz errors`, or `fz editor-state --normalized`).
3. State expected vs actual in one line each. Attach `fz screenshot` output.

A repro dir holds: `invariant.txt`, `actions.sh` / `actions.json` (full log), `shrunk.sh` / `shrunk.json`,
`failure.png`, `shrunk-failure.png`, `state-before.json`, `state-after.json`, `errors.json`, `meta.json`.
`fz replay <dir>` re-runs the shrunk log (`--full` for all of it). It prints `REPRODUCED` and exits 1, or
`NOT REPRODUCED` and exits 0 once the bug is fixed. Use it to confirm a fix.

## Attaching to a PR
Paste this, filled in, into the PR description or a comment. Commit the PNG, or upload it via the GitHub UI;
`repro/` is gitignored, so copy just what you need:
````md
**Bug:** listbox "Block types" stays open after Escape (overlay-hygiene)
**Repro** (shrunk 31 → 2 steps, seed 9):
```sh
fz reset && fz seed && fz login && fz open-doc welcome
fz click 'button "Block type"'
fz press Escape
fz check   # expect: no open overlays
```
**Screenshot:** ![failure](docs/bugs/block-type-escape.png)
**Verify fix:** `fz replay repro/<dir>` → NOT REPRODUCED
````
CI uploads `repro/` as an artifact when the fuzz job fails. Link the artifact rather than re-running.

## Rules
- Real events only: click, hover, press, type, paste. The bridge is for reads, fixtures and validation.
- If something can't be targeted by role+name, add a `data-testid` in the app and note it. Don't reach for selectors.
- Expected noise goes in `allowlist` in `fuzz.config.ts`, with a `reason`. Never silence a real error.
