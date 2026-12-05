# ux-motion — API

## Public exports (`__all__`)
<!-- mapped: 738c9ba | paths: ux_motion/__init__.py, ux_motion/_*.py -->
87 names (ux_motion/__init__.py:90-178). Grouped by defining module:
| Group | Names | Source |
|---|---|---|
| Versions/contract | `API_VERSION`, `IR_VERSION`, `PLAYER_VERSION`, `__version__`, `CONTRACT`, `schema` | ux_motion/_version.py:11-20, ux_motion/_contract.py:5, ux_motion/_schema.py:10 |
| IR | `PlanError`, `validate_plan`, `compile_plan` | ux_motion/_ir.py:46, :339, ux_motion/_compile.py:15 |
| Builders | `Scene`, `scene`, `track`, `stagger`, `share`, `bind`, `score`, `cue`, `group`, `parallel`, `sequence`, `wait`, `Motion` | ux_motion/_api.py:40-172, :175, :425, :429 |
| Recipes | `Recipe`, `fade`, `slide`, `scale`, `rise`, `blur`, `none`, `snap`, `along`, `morph_d`, `springy` | ux_motion/_recipes.py:10-252 |
| Tokens | `Tokens`, `tokens` | ux_motion/_tokens.py:8, :71 |
| Ops/send | `send`, `play`, `cancel`, `rewind`, `rewind_plan`, `as_update`, `to_result`, `OP_PLAY`, `OP_CANCEL`, `OP_REWIND` | ux_motion/_adapter.py:53, ux_motion/_ops.py:25-125 |
| Wire/serialize | `dumps`, `loads`, `freeze_plan`, `render_markup`, `as_html` | ux_motion/_wire.py:33-45, ux_motion/_freeze.py:46, ux_motion/_render.py:52, ux_motion/_markup.py:13 |
| Reference player | `Event`, `ScrubFrame`, `WaitBags`, `WaitClock`, `WAIT_BAGS`, `WAIT_CLOCKS`, `interpret`, `span_ms`, `scrub`, `explain`, `frames`, `partition_wait`, `wait_clocks` | ux_motion/_player.py:25-374 |
| Patterns | `PATTERNS`, `page`, `modal`, `toast`, `list_stagger`, `shared_page`, `multi_hop_leave`, `multi_hop_arrive` | ux_motion/_patterns.py:13-136 |
| HOFs | `HOFS`, `appear`, `leave`, `swap`, `sheet`, `notice`, `staggered`, `hop`, `hop_leave`, `hop_arrive`, `motion`, `css_target` | ux_motion/_hof.py:24-382 |
| Presence | `Presence`, `region`, `stamp` | ux_motion/_presence.py:9-51 |
| Channel | `MotionChannel` | ux_motion/_channel.py:18 |
Non-exported but reachable: `ux_motion._hof.apply_family` (used by family `__call__`, ux_motion/_recipes.py:178-182), `_freeze.iter_markup`/`plan_has_trees`, `_wire.encode_plan_script`, `_dom.motion_tag`.
Class patches at import: `Motion.appear/leave/swap/sheet/notice/staggered/hop/motion` (ux_motion/__init__.py:180-187).

## Config / env vars
<!-- mapped: 738c9ba | paths: ux_motion/**, pyproject.toml -->
- No environment variables read anywhere in `ux_motion/` (no `os.environ`/`getenv`; only scripts/codemap.py imports `os`, scripts/codemap.py:31).
- `Motion(src=None, serve="package_mount")`: `package_mount` → `/ux-pkg/ux-motion/static/ux-motion-player.js` + `served_files`; any other → `/static/ux-motion-player.js`, no served file (ux_motion/_api.py:440, :461-492).
- `MotionChannel(src=None, serve="package_mount")`: same shape for `ux-motion-channel.js` (ux_motion/_channel.py:23-56).
- Plan-level knobs: `interrupt` replace|queue|ignore, `reduced` skip|simplify|honor|swap, `engine` presence|view|spring, `complete` action name (ux_motion/_ir.py:39-41, :349-380; ux_motion/_api.py:194-208).
- `Tokens` class-level dicts (duration/easing/distance/spring) are the design-system config; mutable globals (ux_motion/_tokens.py:11-43).
- Client: `prefers-reduced-motion` media query (ux_motion/scripts/ux-motion-player.js:15-17); `data-play="false"` opts an embedded plan out of boot (ux_motion/scripts/ux-motion-player.js:867).

## Wire protocol
<!-- mapped: 738c9ba | paths: ux_motion/_ops.py, ux_motion/_adapter.py, ux_motion/_wire.py, ux_motion/scripts/*.js -->
| Op | Fields | Emitter | Player handling |
|---|---|---|---|
| `transition.play` | `plan`, `meta?` (`meta.update` when also_update) | ux_motion/_ops.py:38-40, ux_motion/_adapter.py:29-41 | playPlan (ux_motion/scripts/ux-motion-player.js:814) |
| `transition.rewind` | `plan` (pre-inverted, id `…__rewind`) | ux_motion/_ops.py:103-113 | playPlan (ux_motion/scripts/ux-motion-player.js:815) |
| `transition.cancel` | `id?` | ux_motion/_ops.py:43-44 | cancelAll — `id` ignored except in event detail (ux_motion/scripts/ux-motion-player.js:816-819) |
| `morph` | `target`, `html`, `morph:"idiomorph"` | ux_motion/_ops.py:176 | injectHtml (ux_motion/scripts/ux-motion-player.js:828-831) |
| `remove` | `target` | ux_motion/_ops.py:162, :178 | removeChild all matches (ux_motion/scripts/ux-motion-player.js:833-837) |
| `set_attr` | `target`, `attrs` | ux_motion/_ops.py:160-182 | setAttribute each (ux_motion/scripts/ux-motion-player.js:839-845) |
| `noop` | `meta:{as:"update",empty:true}` | ux_motion/_ops.py:184 | falls through (ux_motion/scripts/ux-motion-player.js:851) |
| `seq`, `set_text` | — (accepted, never emitted by Python) | — | ux_motion/scripts/ux-motion-player.js:821-827, :846-850 |
Result envelope: `{ok, ops[], meta?:{action}}` (ux_motion/_ops.py:116-125). HTML carrier: `<script type="application/ux-motion+json" data-ux-motion="plan">` JSON with `<` → `<` (ux_motion/_wire.py:23-30).
Browser events emitted: `ux-motion:start`, `ux-motion:complete`, `ux-motion:interrupt`, `ux-motion:score-hold`, `ux-motion:score-resolve` (ux_motion/scripts/ux-motion-player.js:711-724, :792-801, :818).

## ux-channel integration (`_channel.py`)
<!-- mapped: 738c9ba | paths: ux_motion/_channel.py, ux_motion/scripts/ux-motion-channel.js -->
- Registers **no** routes, channel ops, or Python hooks; does not import `ux_channel` (ux_motion/_channel.py:11). It is a ux-dom Document contribution (`plugin_kind="contribution"`, `name="ux_motion.channel"`) that injects a `<script>` and serves the JS file (ux_motion/_channel.py:21-56).
- JS contract with Channel client: listens to DOM events `channel:beforeApply` (detail `{result, preventApply, source}`) and `channel:afterApply` (detail = result) (ux_motion/scripts/ux-motion-channel.js:12-37; emitter ux-channel/python/src/ux_channel/static/ux-channel.js:1115, :1182, :1281).
- Mutates `result.ops` (strips `transition.*`) and stashes on `result._uxMotion` (ux_motion/scripts/ux-motion-channel.js:22-23).

## Internal call graph
<!-- mapped: 738c9ba | paths: ux_motion/*.py, pyproject.toml -->
| From | Calls | Cite |
|---|---|---|
| `Scene.plan` | `_phase`, `compile_plan` | ux_motion/_api.py:371-407 |
| `Scene.play/update/rewind` | `send.*` | ux_motion/_api.py:412-419 |
| `Scene.__render__` | lazy `_freeze.freeze_plan`, `_wire.encode_plan_script` | ux_motion/_api.py:357-360 |
| `Scene.tag` | lazy `_dom.motion_tag` | ux_motion/_api.py:336 |
| `Send.*` | `freeze_plan`, `_ops.play/as_update/rewind/cancel/to_result` | ux_motion/_adapter.py:16-50 |
| `_ops.play/rewind_plan/as_update` | `freeze_plan`, `validate_plan` | ux_motion/_ops.py:39, :104-108, :149 |
| `freeze_plan` | `render_markup`, `validate_plan` | ux_motion/_freeze.py:16, :62 |
| `_player.*` | `validate_plan` | ux_motion/_player.py:233, :266, :303, :322 |
| `_hof.*` | `scene`, `track`, `wait`, `cue`, recipes, `tokens` | ux_motion/_hof.py:18-21 |
| family `__call__` | lazy `_hof.apply_family` (cycle broken lazily) | ux_motion/_recipes.py:178-182 |
| `_patterns.*` | `_api.scene`, `wait`, recipes, tokens | ux_motion/_patterns.py:7-10 |
| `_schema` | `CONTRACT` | ux_motion/_schema.py:7 |
Declared allowed edges: pyproject.toml:107-133.

## External usage: dependencies and pins
<!-- mapped: 738c9ba | paths: pyproject.toml, ux_motion/*.py -->
| Dep | Pin | Cite |
|---|---|---|
| ux-dom (optional extra) | git `23dcbe1f6a40865b6e6b48e99decccdf1efe2ed4` | pyproject.toml:33 |
| ux-channel | **not declared** (runtime-only via DOM events) | pyproject.toml:29-33 |
| Node | test-time only, not declared | tests/test_player_edges.py:56-58 |

ux_dom symbols imported (all lazy, guarded):
| Symbol | Cite |
|---|---|
| `ux_dom.dom.script` | ux_motion/_api.py:469, ux_motion/_channel.py:33, ux_motion/_dom.py:20 |
| `ux_dom.dom.Component` | ux_motion/_dom.py:20 |
| `ux_dom.plugins.safe_static.SafeStaticFile` | ux_motion/_api.py:481, ux_motion/_channel.py:45 |
| `ux_dom.plugins.csp.resolve_nonce`, `stamp_nonce`, `stamp_tree` | ux_motion/_render.py:31 |
| Private ux-dom surface relied on: `script._iter_html_attrs`, `_render`, `_walk_render_tokens` overrides | ux_motion/_dom.py:40-52 |
ux_channel symbols imported: none (ux_motion/_channel.py:11).

## External usage: sibling repos importing ux_motion
<!-- mapped: 738c9ba | paths: (sibling origin/main) ux-channel 97e5e7b, ux-behavior 20907fb, ux-valio a2f6fab, ux-compose 3c4befa -->
`git grep "ux_motion" origin/main -- src python/src ux_valio`:
| Repo | Hits |
|---|---|
| ux-channel | none |
| ux-behavior | no import; but couples to the wire shape by string: `kind.startswith("transition.")` then walks `op["plan"]` html targets for the XOR check — ux-behavior/src/ux_behavior/wire/compose.py:97-98 (law at :3, cited by docs/14-CHANNEL-COMPOSITOR.md:67-68) |
| ux-valio | none |
| ux-compose | pins `ux-motion@bbe7d73` (ux-compose/pyproject.toml:27; 15 commits behind 738c9ba) |
| ux-compose | `from ux_motion import scene, fade, rise, slide` — ux-compose/src/ux_compose/__init__.py:40 |
| ux-compose | `import ux_motion` (probe) — ux-compose/src/ux_compose/app.py:95 |
| ux-compose | `from ux_motion import scene, rise, fade, slide, tokens` — ux-compose/src/ux_compose/author.py:14 |
| ux-compose | `from ux_motion import scene, fade, rise, slide` — ux-compose/src/ux_compose/components/overlay.py:104 |
| ux-compose | `from ux_motion import Motion, MotionChannel` — ux-compose/src/ux_compose/wire/boot.py:203 |
| ux-compose | capability probes by name — ux-compose/src/ux_compose/doctor.py:699, :711, :728, :768; ux-compose/src/ux_compose/dx/probe.py:19, :54, :77, :92 |
All consumer imports use public names only (no `ux_motion._*`), consistent with AGENTS.md:38.
