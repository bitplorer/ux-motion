# ux-motion — RISKS

## Ranked risks
<!-- mapped: 738c9ba | paths: ux_motion/**, static/*.js, tests/**, docs/**, pyproject.toml, .github/workflows/ci.yml -->
| # | Sev | Risk | Evidence |
|---|---|---|---|
| 1 | High | **HTML injection sink.** Player assigns server `html` via `innerHTML` (`<img onerror>` etc. execute); Python passes string `html` through unescaped. Escaping is delegated to host by policy. Any untrusted text concatenated into `html=` is XSS. | ux_motion/scripts/ux-motion-player.js:472, :475; ux_motion/_render.py:66-67; ux_motion/_freeze.py:34-35; docs/14-CHANNEL-COMPOSITOR.md:42 |
| 2 | High | **Arbitrary attribute write.** `set_attr` op sets any attr name incl. `on*`/`href`/`style`; `remove` removes all matches of any selector. Safe only if Results are trusted. | ux_motion/scripts/ux-motion-player.js:833-845 |
| 3 | High | **Queue/playing stall.** `playPlan` chains `.then` with no rejection handler: a throw inside `runPlan` (e.g. injectHtml/DOM error) leaves `playing` populated and `drain()` never runs, so every later `interrupt:"queue"` plan waits forever. `cancelAll` empties `queued` without resolving those promises. | ux_motion/scripts/ux-motion-player.js:795-805, :779-784, :746-750, :81 |
| 4 | High | **Python/JS schedule divergence for spring.** Contract: reference player is the schedule contract. Python `interpret` uses `recipe.duration`; JS uses `springDuration()` (e.g. snappy ≈333 ms vs authored 280 ms), and reduced `simplify` caps at 80 ms in JS only — end order of parallel siblings can differ. No test compares. | ux_motion/_contract.py:32; ux_motion/_player.py:104-105; ux_motion/scripts/ux-motion-player.js:105-106, :391-400, :408-413; ux_motion/_recipes.py:28-34 |
| 5 | Med | **`transition.cancel` ignores `id`.** Python and docs offer per-plan cancel; player cancels everything (all tapes, queue, running). | ux_motion/_ops.py:43-44; ux_motion/_api.py:421-422; ux_motion/scripts/ux-motion-player.js:816-819; docs/08-WIRE-PROTOCOL.md:37-43 |
| 6 | Med | **Client-only score state.** Multi-hop hold lives in a per-tab JS `Map` with no TTL; a full page load between hops loses it and `cue` silently just plays its child; holds never cued leak. | ux_motion/scripts/ux-motion-player.js:11, :710, :719-728 |
| 7 | Med | **CSS string injection.** `path.d` / `morph.d` concatenated into `path("…")` without escaping `"`; Python validates only `isinstance(str)`. Scope limited to the single style property, but malformed input silently drops animation. | ux_motion/scripts/ux-motion-player.js:40, :259, :419; ux_motion/_ir.py:133-147 |
| 8 | Med | **Channel hook drops motion silently.** If `UxMotion` is absent or another listener sets `preventApply` (so `afterApply` never fires), peeled `transition.*` ops are discarded with no log. | ux_motion/scripts/ux-motion-channel.js:22-36 |
| 9 | Med | **Untested JS behavior** (see section below): interrupts, score/cue, FLIP, view transitions, boot, channel hook runtime. | tests/player_harness.js:401-406 |
| 10 | Med | **Tests require Node, fail (not skip) without it**; undocumented in testing docs. | tests/test_player_edges.py:56-58; docs/09-TESTING.md:5-17 |
| 11 | Low | **Double freeze/validate on send path** (`send.play` freezes, `_ops.play` freezes again); string html runs `render_markup` → `stamp_nonce` twice — nonce double-stamping depends on ux-dom idempotency (unverified). | ux_motion/_adapter.py:36-37; ux_motion/_ops.py:39; ux_motion/_freeze.py:34-35; ux_motion/_render.py:40-42 |
| 12 | Low | **`region(tag=…)` unescaped; `stamp` splits on first `>`** (breaks on `>` inside an attribute value or a leading comment/doctype). | ux_motion/_presence.py:15-21, :24-29 |
| 13 | Low | **Reliance on ux-dom private methods** (`_iter_html_attrs`, `_render`, `_walk_render_tokens`); a ux-dom refactor breaks `div(scene)` without an API change. Pin mitigates. | ux_motion/_dom.py:40-52; pyproject.toml:33 |
| 14 | Low | **Embedded plan parse errors swallowed** in boot. | ux_motion/scripts/ux-motion-player.js:868-871 |
| 15 | Low | **`interrupt:"ignore"` useless for default scenes**: default id is random uuid per Scene, so same-id match never happens. | ux_motion/_api.py:179; ux_motion/scripts/ux-motion-player.js:776 |

## Per-process in-memory state
<!-- mapped: 738c9ba | paths: ux_motion/*.py, ux_motion/scripts/*.js -->
Server-side the library is essentially stateless (plans are values; score holds are client-side), so multi-worker deployments are safe **unless** hosts use the mutable globals below as state.
| State | Scope | Multi-worker / multi-process impact | Cite |
|---|---|---|---|
| `Tokens.duration/easing/distance/spring` class dicts | process-global, mutable | Host overrides (doc suggests `Tokens.override`, which does not exist) must be repeated in every worker; and family defaults (`slide`, `scale`, `rise`) are baked at import, so later overrides only partially apply | ux_motion/_tokens.py:9-43; ux_motion/_recipes.py:186-189 |
| `Presence` set | per-instance, but documented "for … multi-hop scores" | A module-level `Presence` in a host would diverge per worker; no persistence | ux_motion/_presence.py:32-51 |
| `HOFS`, `PATTERNS` dicts | module-level registries, mutable | Runtime registration in one worker invisible to others | ux_motion/_hof.py:373-382; ux_motion/_patterns.py:128-136 |
| `Motion.*` class patched at import | process-global | Harmless (deterministic), but import-order dependent | ux_motion/__init__.py:180-187 |
| `send`, `hop`, `tokens` singletons | module-level | Stateless; safe | ux_motion/_adapter.py:53; ux_motion/_hof.py:305; ux_motion/_tokens.py:71 |
| `Scene._tag_face`/`_tag_gen` cache | per-Scene instance | Safe across workers; cache keyed only on node count | ux_motion/_api.py:333-341 |
| JS `running`, `playing`, `queued`, `scores`, `shares`, `tapes` | per browser tab (module closure) | Lost on full navigation; `scores` hold across hops only within one document | ux_motion/scripts/ux-motion-player.js:8-13 |

## Untested areas
<!-- mapped: 738c9ba | paths: tests/**, ux_motion/**, docs/internals/features.toml -->
- JS player is executed only via the Node harness for two probes: `duration` (play + scrub timings) and `morph` (injectHtml focus) (tests/player_harness.js:401-406). Everything else in JS is checked by substring grep (tests/test_soft1_scrub.py:94-122, tests/test_soft2_path_morph.py:154-176, tests/test_soft3_wait.py:223-242, tests/test_packaging.py:40-47).
- No JS test for: interrupt replace/queue/ignore (ux_motion/scripts/ux-motion-player.js:774-806), `transition.cancel` (:816), score/cue events (:704-729), FLIP measurement (:536-562), `engine:"view"` (:761-770), `reduce_tree` swap at runtime (:755-757), `bootEmbedded` (:862-873), `remove`/`set_attr`/`seq`/`set_text` ops (:821-850), scroll listener lifecycle (:362-383).
- Channel hook JS never executed in tests (only string checks) (tests/test_packaging.py:40-47).
- Python: `_presence` has zero tests (docs/internals/features.toml:180); no tests for `shared_page`, `multi_hop_leave/arrive`, `list_stagger`, `toast` pattern, `send.cancel`/`cancel_ops`, `iter_markup`, `Motion.served_files`/`MotionChannel.served_files` with ux-dom present.
- No Python↔JS schedule parity test (ordering contract, ux_motion/_contract.py:32) beyond durations.

## Dead / redundant code
<!-- mapped: 738c9ba | paths: ux_motion/**, ux_motion/scripts/*.js -->
- `plan_has_trees` — defined, no caller in repo (ux_motion/_freeze.py:91-92).
- JS `shares` Map — declared, never read/written (ux_motion/scripts/ux-motion-player.js:12).
- `_as_markup` is an identity function (ux_motion/_api.py:33-37).
- `_freeze_html` has two identical branches; its str branch is unreachable from `_freeze_node` (ux_motion/_freeze.py:19-24, :32-35).
- Schema `interrupt` enum uses `list(CONTRACT["modes"]) and [...]` — left operand is dead, always yields the literal list (ux_motion/_schema.py:22).
- `snap()` is `none(ms=0)` (ux_motion/_recipes.py:196-197); `_play_wait` is a thin wrapper (ux_motion/_player.py:198-204).
- `Motion.document_body`/`artifacts`, `MotionChannel.document_body`/`artifacts` return `()` (plugin protocol stubs) (ux_motion/_api.py:474-495; ux_motion/_channel.py:38-59).
- Player comment says scores hold `{ nodes, resolve }` but stores `{ held, at }` (ux_motion/scripts/ux-motion-player.js:11 vs :710).

## TODO / FIXME
<!-- mapped: 738c9ba | paths: ux_motion/**, static/**, tests/**, scripts/**, examples/** -->
- None: `git grep -i "TODO|FIXME|XXX|HACK"` over ux_motion, static, tests, scripts, examples returns no hits.

## OS-portability hazards
<!-- mapped: 738c9ba | paths: AGENTS.md, docs/09-TESTING.md, .github/workflows/ci.yml, scripts/codemap.py, tests/** -->
- Documented test command `PYTHONPATH=. python -m unittest …` is POSIX-shell syntax; fails in PowerShell/cmd (AGENTS.md:55; docs/09-TESTING.md:8). CI is Linux-only (.github/workflows/ci.yml:11).
- No `.gitattributes`; on Windows with `core.autocrlf=true` files check out CRLF. `codemap.py` hashes its own bytes into `index.json` (scripts/codemap.py:240), so `--check` likely reports drift on a CRLF checkout (unverified, inferred).
- Node must be on PATH for `tests/test_player_edges.py` (tests/test_player_edges.py:56-58); subprocess 20s timeout (:64).
- Python code itself is portable: explicit `encoding="utf-8"` on file reads (tests/test_packaging.py:21-22), no paths/env in runtime package.

## Doc / code drift
<!-- mapped: 738c9ba | paths: docs/**, AGENTS.md, ux_motion/** -->
| Doc claim | Code reality | Cite |
|---|---|---|
| `transition.cancel` takes optional plan `id` | player ignores `id`, cancels all | docs/08-WIRE-PROTOCOL.md:37-43 vs ux_motion/scripts/ux-motion-player.js:816-819 |
| "Override via `Tokens.override`" | no such method | ux_motion/_tokens.py:9; docs/guides/SNIPPETS.md:267 |
| Multi-hop: "nodes held in scores Map" | only `{held, at}` stored; nothing held | docs/01-ARCHITECTURE.md:156 vs ux_motion/scripts/ux-motion-player.js:710 |
| Engine `spring`: "Schedule order does not change" | Python schedule ignores spring physics duration; JS uses it | docs/01-ARCHITECTURE.md:204-212 vs ux_motion/_player.py:104-105, ux_motion/scripts/ux-motion-player.js:105-106 |
| Testing doc: no browser needed / lists Python-only guarantees | Node is required; player edge tests exist but are undocumented | docs/09-TESTING.md:11-38 vs tests/test_player_edges.py:1-7 |
| "import-linter layers" (common assumption) | layers are `[tool.codemap.layers]` enforced by vendored codemap.py, not import-linter | pyproject.toml:81-133 |
| Presence docstring "for tests and multi-hop scores" | no tests; multi-hop uses client JS `scores` instead | ux_motion/_presence.py:33; docs/internals/features.toml:180 |
| Consumer pin | ux-compose pins ux-motion `bbe7d73`, 15 commits behind 738c9ba | ux-compose/pyproject.toml:27 |
