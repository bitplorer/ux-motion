# Player Contract

Two players exist. They share one contract: **the schedule**.

## Reference player (Python) — source of truth

Module: `ux_motion._player`

| Function | Obligation |
|---|---|
| `interpret(plan, counts=None)` | Pure; deterministic; returns sorted `Event` list |
| `span_ms` | `max(event.t)` or 0 |
| `partition_wait` / `wait_clocks` | Soft 3: wait bags + `exit_end` / `stay_end` / `enter_t` |
| `explain` | Human-readable schedule text |
| `frames` | SVG strip for CI (no browser) |

Event sort key: `(t, 0 if start else 1, target, role)`.

Stagger without `counts` entry uses **N=3** for logical expansion. Tests that care about N must pass `counts`.

## Web player (JavaScript) — physical execution

File: `static/ux-motion-player.js`  
Global: `window.UxMotion`

```javascript
UxMotion.play(plan)           // Promise
UxMotion.applyOp(op)          // Promise
UxMotion.applyOps(ops)        // sequential Promise chain
UxMotion.cancel()             // hard stop + clear queue + release bind tapes
UxMotion.look(ops)            // before a paint: remember places for `move` and `leave`. Changes nothing
UxMotion.boot()               // play embedded application/ux-motion+json scripts
UxMotion.scrub(planId, p)     // Soft 1: seek a bound tape; progress 0..1
UxMotion.version              // "1.4.0"
```

### Must match reference player

For any plan **without** bind/scroll side effects:

- Order of animation **starts** for each (target, role) must match `interpret`.
- Order of **ends** must match.
- Absolute millisecond equality is **not** required under CPU contention.

### WAAPI path

- Keyframes from recipe `from` / `to` via transform + opacity + filter + offsetDistance.
- Soft 2: recipe `morph.d` adds CSS `d: path("…")` on the same animation
  (similar path strings). On finish (or if WAAPI rejects `d`), `setAttribute("d", to)`.
- `path.d` remains offset-path (`offsetPath` / `offsetRotate`).
- On finish: `cancel()`. An end that is not the element's own look (an exit that keeps its element, a path) is
  frozen with `commitStyles()` first. The next animation that ends at rest takes that style away again.
- Spring recipes: duration estimated from mass/stiffness/damping; easing softened.

### Share (FLIP)

1. `getBoundingClientRect(leave)` and `arrive`.
2. Invert delta (dx, dy, scale) onto arrive as `from`.
3. Animate arrive to identity.
4. Hide leave after finish.

### Move and leave

1. `MotionChannel` calls `look` before Channel's paint. It reads the places and changes nothing.
2. After the paint, `move` animates from the old place to the new one, only the elements in view. It does not scale.
3. `leave` puts a copy of each element that is gone at its old place. The copy is `inert` and `aria-hidden`, and it is
   built anew with only what an element looks like: tags, classes, styles, states such as `aria-checked`, pictures.
   So it has no `id`, `name`, link, `data-*` or handler, nothing typed, and no script, frame, media or shadow root.
   Custom elements in it are plain boxes. It goes after its time, by a timer, so in a hidden tab too.
4. It shows only what the page showed: nothing hidden, and nothing outside of a scroll box. It is over an open dialog
   only if the element was in that dialog.
5. Both need the plan to start with its answer. If it waits (`queue`, a later step of a `sequence`, a second plan in the
   same answer), nothing plays for them. A picture that may not be cached is loaded again for the copy.
6. A copy stands outside of its old parents: CSS that needs them (`.list > li`) does not reach it. Classes at the tag do.
   Parts of a table get no copy.

### Bind

- Sets `data-uxm-bind` on the host (`target`, else `documentElement`).
- `input==="scroll"`: arms paused WAAPI for the child tape; rAF-coalesced
  scroll loop measures progress (overflow host or viewport-crossing) and
  seeks `animation.currentTime`. Writes `data-uxm-progress`.
- `input==="progress"`: arms the same tape at 0; host seeks via `UxMotion.scrub`.
- `input==="drag"`: leftover one-shot child play (no pointer listeners).
- Frozen seek: `UxMotion.scrub(planId, progress)` and Python `scrub(plan, p)`.
- Soft LOCK: no gesture Soft. Hover/tap/press/pan/drag and Framer `while*`
  are Channel Intent / Behavior `@action`. Leftover: [../OWNERSHIP.md](../OWNERSHIP.md).

### Wait (Soft 3)

- Direct track/stagger children partition into `exits` / `stays` /
  `enters`. Other kinds are `nested` and start at `t0`.
- Missing `role` is enter. `layout` joins stays. Phase `stagger_ms` is
  ignored under wait.
- JS `partitionWait` is the same split used by `collectPhase` and
  `playPhase`. Order of starts/ends matches `interpret` / `wait_clocks`.

### Score / cue

- `phase==="hold"`: after child plays, store id in `scores` Map; emit `ux-motion:score-hold`.
- `cue`: delete score; emit `ux-motion:score-resolve`; play optional child.

### DOM events

| Event | detail |
|---|---|
| `ux-motion:start` | `{ id, complete }` |
| `ux-motion:complete` | `{ id, action }` |
| `ux-motion:interrupt` | `{ id }` |
| `ux-motion:score-hold` | `{ id }` |
| `ux-motion:score-resolve` | `{ id }` |

### Classic ops in the same player

`morph`, `remove`, `set_attr`, `set_text` are applied for `send.update` Results and mixed payloads. `set_attr` / `remove` apply to **all** `querySelectorAll` matches.

Every target is a CSS selector, except that `#` and an id without spaces takes the id as it is:
`#row:7`, `#a.b` and `#1x` find the elements with these ids. If there is none, CSS reads it:
`#cart.open` is then the element `cart` with the class `open`. A target that is not there, or is
no selector, is passed over and the other tracks play. HTML written by visitors must not carry ids.

In `set_attr`, `null` and `false` remove an attribute and `true` sets it empty. Where a word for "off" has a meaning, a boolean is written as the word: `true` / `false` on `aria-*`, `data-*`, `contenteditable`, `draggable`, `focusable`, `spellcheck`, `writingsuggestions`, `hx-boost`, `hx-history`, `hx-push-url`, `hx-replace-url` and `hx-validate`, `on` / `off` on `autocapitalize`, `autocomplete` and `autocorrect`, `yes` / `no` on `translate`. ux-dom and ux-channel do the same.

### Security

Only `html` (track `html=` and the `morph` op) is HTML. The player parses it in an inert `<template>` and, before insert, removes `script`, `iframe`, `frame`, `object`, `embed`, `base`, `meta`, `link`, `template`, SVG `animate` / `set`, every `on*` attribute, `srcdoc`, `javascript:` / `vbscript:` / `data:` URLs in `href` / `src` / `xlink:href` / `action` / `formaction` / `data`, and a `style` that names one of those schemes or `expression(`. Raster `data:image/png|gif|jpeg|webp|avif` is allowed in `src` and in a `style` `url()`; `svg+xml` and every other `data:` type stay blocked. A `name` on `form` / `img`, or an `id` on an `img` that also has a `name`, is dropped when it equals a `document` property (`createElement`, `body`, …): those are the only attributes `document` exposes by name, so they could shadow that property. An `id` on any other element is kept. The player reads and writes elements through the browser's prototypes, so the name of a form field cannot hide a property of its form from these rules. HTML with no element is set as text. `set_attr` drops an attribute the same rules refuse and skips a target whose tag is on that list. `set_text` is always `textContent`. Page libraries that run code from attributes (Alpine `x-init`, htmx `hx-on`, custom elements) are not covered. `<style>` elements pass through, so CSS injection (restyling, overlays, CSS-based exfiltration) is still possible, though not script. The player is a backstop, not a sanitizer: hosts must not put untrusted HTML in `html=`.

### Reduced motion

Re-read `matchMedia('(prefers-reduced-motion: reduce)')` on each play (not only at script load).

### View engine

If `plan.engine === "view"` and `document.startViewTransition` exists and motion is not reduced, wrap the run in a View Transition. On failure, fall back to presence.

## What is not contracted

- Exact spring settling time across browsers
- Paint performance
- Layout thrashing under pathological selectors
- Full HTML sanitizing of `html` (escape user content on the server; the player strips script only, see Security)
