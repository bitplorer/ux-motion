# ux-motion — OVERVIEW

## Purpose
<!-- mapped: 738c9ba | paths: pyproject.toml, AGENTS.md, ux_motion/__init__.py -->
- Server-authored presence/transition plans as JSON data (IR v1); browser player executes them (pyproject.toml:8, AGENTS.md:24).
- Owns plans only; must not own product behavior or DOM construction (AGENTS.md:24). Channel never learns `transition.*`; `MotionChannel` peels them (AGENTS.md:27).
- Package `ux-motion` 1.3.0, import `ux_motion`, no CLI (pyproject.toml:6-7, ux_motion/_version.py:11).

## Stack
<!-- mapped: 738c9ba | paths: pyproject.toml, ux_motion/**/*.py, ux_motion/scripts/*.js, static/*.js -->
| Item | Value | Cite |
|---|---|---|
| Python | >=3.14 | pyproject.toml:11 |
| Runtime deps | none | pyproject.toml:29 |
| Optional peer | `ux-dom` pinned `23dcbe1f…` (extra `[ux-dom]`) | pyproject.toml:33 |
| Build | setuptools>=61, package-data `py.typed`, `scripts/*.js` | pyproject.toml:2, :45 |
| Browser player | vanilla ES5 IIFE, WAAPI, optional Idiomorph / View Transitions | ux_motion/scripts/ux-motion-player.js:5, :484, :761 |
| Channel hook | vanilla JS, listens `channel:beforeApply/afterApply` | ux_motion/scripts/ux-motion-channel.js:12, :26 |
| Tests | stdlib `unittest`; Node (no packages) for player harness | AGENTS.md:55, tests/test_player_edges.py:56 |
| Code map / layer gate | vendored stdlib `scripts/codemap.py` v2.0.0, `[tool.codemap]` | scripts/codemap.py:39, pyproject.toml:47-133 |

## Entry points
<!-- mapped: 738c9ba | paths: ux_motion/__init__.py, ux_motion/_api.py, ux_motion/_channel.py, ux_motion/scripts/*.js -->
| Entry | Kind | Cite |
|---|---|---|
| `ux_motion.__all__` (87 names) | Python facade | ux_motion/__init__.py:90-178 |
| `scene()` / `Scene` | fluent builder | ux_motion/_api.py:175, :425 |
| `send.play/update/rewind/cancel` | Result emitter | ux_motion/_adapter.py:26-53 |
| `Motion()` | ux-dom Document contribution, serves player at `/ux-pkg/ux-motion/static/ux-motion-player.js` | ux_motion/_api.py:429-495 |
| `MotionChannel()` | ux-dom Document contribution, serves channel hook | ux_motion/_channel.py:18-59 |
| `window.UxMotion` {play, applyOps, applyOp, cancel, boot, scrub, version} | JS global | ux_motion/scripts/ux-motion-player.js:875-883 |
| Auto-boot of `<script type="application/ux-motion+json">` on DOMContentLoaded | JS | ux_motion/scripts/ux-motion-player.js:862-891 |
| `examples/*.py` (minimal, path_morph, scroll_scrub, wait_complete) | samples | docs/09-TESTING.md:14-16 |

## Build / test / lint commands
<!-- mapped: 738c9ba | paths: .github/workflows/ci.yml, AGENTS.md, pyproject.toml, scripts/codemap.py -->
No Makefile in repo. CI is one job on ubuntu, py3.14 (.github/workflows/ci.yml:9-16).
| Step | Command | Cite |
|---|---|---|
| Install | `pip install -e ".[ux-dom]"` | .github/workflows/ci.yml:20 |
| Unit tests | `PYTHONPATH=. python -m unittest discover -s tests -v` | .github/workflows/ci.yml:22, AGENTS.md:55 |
| Code-map freshness + layer rules | `python scripts/codemap.py --check` | .github/workflows/ci.yml:24, scripts/codemap.py:8 |
| Regenerate map | `python scripts/codemap.py` / `--write-changed` | scripts/codemap.py:6-7 |
| Lint | none configured; `tests/test_no_unused_imports.py` is the only lint-like gate (AST unused-import check) | tests/test_no_unused_imports.py:1, :42 |
| Layers | not import-linter: `[tool.codemap.layers]` + `layer_rules` enforced by codemap.py | pyproject.toml:81-133, scripts/codemap.py:1028-1044 |

## Modules
<!-- mapped: 738c9ba | paths: ux_motion/**, static/*.js -->
| Module | One line | Cite |
|---|---|---|
| `__init__` | re-exports `__all__`; monkeypatches HOFs onto `Motion` | ux_motion/__init__.py:27-187 |
| `_version` | `__version__`/`API_VERSION`/`PLAYER_VERSION`="1.3.0", `IR_VERSION`="1" | ux_motion/_version.py:11-20 |
| `_contract` | frozen `CONTRACT` dict: laws, kinds, enums, player exports | ux_motion/_contract.py:5-58 |
| `_ir` | IR v1 node kinds, enums, `validate_plan`/`validate_recipe`, `PlanError` | ux_motion/_ir.py:13-384 |
| `_schema` | JSON Schema draft-07 of plan IR | ux_motion/_schema.py:10-102 |
| `_compile` | `compile_plan` = validate (BUILD) or freeze | ux_motion/_compile.py:15-18 |
| `_render` | `render_markup`: CSP nonce stamp + `__render__`/`__html__`/str | ux_motion/_render.py:52-89 |
| `_markup` | `as_html` alias of `render_markup` | ux_motion/_markup.py:13 |
| `_freeze` | SERIALIZE: render every `html` field, validate; `iter_markup` | ux_motion/_freeze.py:46-92 |
| `_api` | `Scene` builder, functional `track/stagger/share/bind/score/cue/group/parallel/sequence/wait`, `Motion` plugin | ux_motion/_api.py:40-495 |
| `_recipes` | `Recipe(dict)`, families fade/slide/scale/rise/blur, none/snap/along/morph_d/springy | ux_motion/_recipes.py:10-252 |
| `_tokens` | `Tokens` duration/easing/distance/spring presets | ux_motion/_tokens.py:8-71 |
| `_ops` | plan → `transition.play/cancel/rewind` ops, `as_update` classic projection, `to_result` | ux_motion/_ops.py:25-185 |
| `_adapter` | `send` singleton (play/update/rewind/cancel → Result) | ux_motion/_adapter.py:26-53 |
| `_wire` | `dumps`/`loads`, `encode_plan_script` (`<` escaped) | ux_motion/_wire.py:16-45 |
| `_player` | Python reference schedule: `interpret`, `scrub`, `wait_clocks`, `explain`, `frames` (SVG) | ux_motion/_player.py:111-383 |
| `_patterns` | selector-based choreographies → frozen plans (`PATTERNS`) | ux_motion/_patterns.py:13-136 |
| `_hof` | tree-based drop-in HOFs → live `Scene` (`HOFS`) | ux_motion/_hof.py:122-382 |
| `_presence` | `stamp`/`region` data-uxm-id helpers, in-memory `Presence` set | ux_motion/_presence.py:9-51 |
| `_dom` | `motion_tag`: ux-dom Component face for `Scene` | ux_motion/_dom.py:18-62 |
| `_channel` | `MotionChannel` contribution (no ux_channel import) | ux_motion/_channel.py:18-59 |
| `scripts/ux-motion-player.js` | browser player (byte-identical copy in `static/`) | ux_motion/scripts/ux-motion-player.js:1-892, tests/test_packaging.py:19-23 |
| `scripts/ux-motion-channel.js` | Channel compositor hook (copy in `static/`) | ux_motion/scripts/ux-motion-channel.js:7-38 |

## Laws
<!-- mapped: 738c9ba | paths: AGENTS.md, ux_motion/_contract.py, docs/adr/README.md, pyproject.toml -->
- Layer ownership hard cut (dom/channel/behavior/motion/compose) (AGENTS.md:19-25). XOR: `morph(T)` XOR `scene.enter(T, html=…)` (AGENTS.md:28).
- Do not: teach Channel `transition.*`; add React/CSS framework; reuse IR keys; import private `ux_motion._*` from product code; add a sixth product; promise pixel-identical physics — schedule order is the contract (AGENTS.md:35-40).
- IR law: `IR_VERSION`="1", additive only; breaking receivers needs new `v`; unknown fields ignored (AGENTS.md:44-50, ux_motion/_contract.py:15-17).
- 21 frozen laws in `CONTRACT["laws"]`, e.g. duration cap 120s, reference player is schedule contract, nested groups not flattened (ux_motion/_contract.py:13-35). Changing `_contract.py` = breaking release (ux_motion/_contract.py:1).
- Allowed-import graph per module (pyproject.toml:107-133), mirrors docs/01-ARCHITECTURE.md:69-97.
- ADRs: `docs/adr/` is a pointer to 06-DESIGN-DECISIONS, 14-CHANNEL-COMPOSITOR (binding council decision), 13-VERSIONING (docs/adr/README.md:6-10, docs/14-CHANNEL-COMPOSITOR.md:4).
- Numbered docs 00–14 must stay; README is a gate (AGENTS.md:60-61).

## ARCHITECTURE
<!-- mapped: 738c9ba | paths: ux_motion/**, static/*.js, docs/01-ARCHITECTURE.md -->
```
 PYTHON (server)                                              BROWSER
 ───────────────                                              ───────
 product handler
   │ scene("id").exit(..).enter(.., html=tree)   ux_motion/_api.py:243-264
   │ / HOFs appear/swap/…  ux_motion/_hof.py:122  / patterns ux_motion/_patterns.py:13
   ▼
 Scene.plan()  ──► compile_plan ──► validate_plan   (BUILD: html may be a tree)
   ux_motion/_api.py:371      ux_motion/_compile.py:15    ux_motion/_ir.py:339
   │
   ▼  SERIALIZE (wire boundary only)
 freeze_plan ──► render_markup(tree)  [ux-dom stamp_tree nonce + __render__]
   ux_motion/_freeze.py:46    ux_motion/_render.py:52
   │  → IR v1 dict, html fields are strings
   ├─► send.play/update/rewind/cancel  ux_motion/_adapter.py:29-50
   │      └─ _ops.play/as_update/rewind/cancel → to_result  ux_motion/_ops.py:38-125
   │         Result {ok, ops:[{op:"transition.play", plan}], meta}
   ├─► dumps / loads (JSON)            ux_motion/_wire.py:33-45
   └─► Scene.__render__ / motion_tag   ux_motion/_api.py:351, ux_motion/_dom.py:18
          <script type="application/ux-motion+json">{plan}</script>  ux_motion/_wire.py:16-30
   │
   │  reference schedule (no DOM): interpret / scrub / wait_clocks  ux_motion/_player.py:260,278,226
   ▼
 ══════════════ WIRE (JSON Result via ux-channel or embedded <script>) ══════════════
   ▼
 ux-motion-channel.js  channel:beforeApply → peel transition.* to result._uxMotion
   (ux_motion/scripts/ux-motion-channel.js:12-24)   Channel applies authority ops (idiomorph)
                        channel:afterApply → UxMotion.applyOps(stash)  (ux_motion/scripts/ux-motion-channel.js:26-37)
   ▼
 ux-motion-player.js  applyOps → applyOp → playPlan (interrupt replace/queue/ignore)
   (ux_motion/scripts/ux-motion-player.js:854,812,774) → runPlan (reduce_tree swap / view transition) :752
   → playNode: track/stagger/share(FLIP)/group/phase/bind(tape)/score/cue  :604-729
   → WAAPI el.animate + injectHtml (Idiomorph or innerHTML)  :402, :469
   → events ux-motion:start / complete / interrupt / score-hold / score-resolve
   bootEmbedded parses <script type=application/ux-motion+json>  :862
```
- Two phases: BUILD keeps trees, SERIALIZE renders once at wire (docs/01-ARCHITECTURE.md:99-113, ux_motion/_render.py:1-18).
- Two clocks: logical ms schedule (Python `interpret`) is the contract; WAAPI physical clock must match start/end order (docs/01-ARCHITECTURE.md:176-185).
- ux-dom is a soft peer: every import is lazy inside a try/except (ux_motion/_api.py:468-483, ux_motion/_channel.py:32-46, ux_motion/_render.py:30-33, ux_motion/_dom.py:19-25).
