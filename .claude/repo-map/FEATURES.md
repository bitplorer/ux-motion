# ux-motion — FEATURES

## Feature → files → tests
<!-- mapped: 738c9ba | paths: ux_motion/**, tests/**, docs/internals/features.toml -->
Curated registry exists at docs/internals/features.toml (validated by scripts/codemap.py); table below is re-derived from source.

| Feature | Files | Tests |
|---|---|---|
| Plan IR v1 validation (kinds, enums, 120s cap) | ux_motion/_ir.py:13-384, ux_motion/_contract.py:5-58, ux_motion/_schema.py:10-102 | tests/test_core.py:43, :138, :184, :188 |
| Fluent Scene + functional nodes | ux_motion/_api.py:40-422, ux_motion/_compile.py:15 | tests/test_core.py:59-90, tests/test_soft3_wait.py:199 |
| Recipes & tokens (fade/slide/scale/rise/blur, along, morph_d, springy) | ux_motion/_recipes.py:10-252, ux_motion/_tokens.py:8-71 | tests/test_core.py:91-107, tests/test_soft2_path_morph.py:31-135 |
| Drop-in HOFs (appear/leave/swap/sheet/notice/staggered/hop/motion, `rise(tree)`) | ux_motion/_hof.py:24-382, ux_motion/_recipes.py:178-182 | tests/test_hof.py:37-156 |
| Patterns (page/modal/toast/list/shared_page/multi_hop_*) | ux_motion/_patterns.py:13-136 | tests/test_core.py:116 (page/modal only), tests/test_player_edges.py:246-252 (page) |
| Serialize (BUILD vs SERIALIZE, CSP nonce, `as_html`) | ux_motion/_render.py:25-98, ux_motion/_freeze.py:19-92, ux_motion/_markup.py:13 | tests/test_render_model.py:28-122, tests/test_core.py:161 |
| Result ops (play/update/rewind/cancel, `to_result`) | ux_motion/_ops.py:25-185, ux_motion/_adapter.py:26-53 | tests/test_core.py:108, :143, tests/test_soft2_path_morph.py:116 |
| Wire JSON + `<script>` carrier | ux_motion/_wire.py:16-45 | tests/test_core.py:148, tests/test_render_model.py:50-69 |
| Reference schedule (interpret, span_ms, explain, frames) | ux_motion/_player.py:72-383 | tests/test_core.py:59, :132, :153, :194-198 |
| Soft 1 scroll scrub tape | ux_motion/_player.py:278-298, ux_motion/scripts/ux-motion-player.js:152-389, :674-702 | tests/test_soft1_scrub.py:26-122 (JS: source-grep only), tests/test_player_edges.py:228 (tape gap via Node) |
| Soft 2 SVG path `morph.d` | ux_motion/_recipes.py:41-45, :221-239, ux_motion/_ir.py:136-148, ux_motion/scripts/ux-motion-player.js:35-49 | tests/test_soft2_path_morph.py:31-176 |
| Soft 3 wait bags/clocks | ux_motion/_player.py:142-234, ux_motion/scripts/ux-motion-player.js:135-150, :641-661 | tests/test_soft3_wait.py:36-242 |
| share (FLIP) | ux_motion/_api.py:87-103, ux_motion/_ir.py:235-254, ux_motion/scripts/ux-motion-player.js:536-562 | tests/test_core.py:66, tests/test_player_edges.py:94-169 |
| score/cue multi-hop | ux_motion/_api.py:132-142, ux_motion/_ir.py:281-306, ux_motion/scripts/ux-motion-player.js:704-729 | tests/test_core.py:82, tests/test_hof.py:105 (Python only; no JS test) |
| Reduced motion (`simplify`/`skip`/`swap` reduce_tree) | ux_motion/_api.py:210-214, ux_motion/scripts/ux-motion-player.js:100-110, :755-757 | tests/test_core.py:122, tests/test_player_edges.py:260-291 |
| Interrupt policies replace/queue/ignore | ux_motion/scripts/ux-motion-player.js:774-806 | none |
| Browser player packaging/versions | ux_motion/scripts/*.js, static/*.js, ux_motion/_api.py:429-495 | tests/test_packaging.py:19-30, tests/test_render_model.py:122 |
| injectHtml (Idiomorph / focus keep) | ux_motion/scripts/ux-motion-player.js:469-529 | tests/test_player_edges.py:185-192 (Node) |
| Channel compositor hook | ux_motion/_channel.py:18-59, ux_motion/scripts/ux-motion-channel.js:7-38 | tests/test_core.py:52, tests/test_packaging.py:40 (string checks only), tests/resilience/test_ownership_isolation.py:94 |
| ux-dom Component face (`div(scene)`) | ux_motion/_dom.py:18-62, ux_motion/_api.py:326-349 | tests/test_render_model.py:99-108 (skip without ux-dom) |
| Presence helpers (`stamp`/`region`/`Presence`) | ux_motion/_presence.py:9-51 | none (docs/internals/features.toml:180 `tests = []`) |
| Ownership guards (no gestures, no Cap host, no CLI) | — | tests/resilience/test_ownership_isolation.py:61-163 |
| Hygiene (no unused imports) | — | tests/test_no_unused_imports.py:42 |

## Workflow: author → play over a Channel Result
<!-- mapped: 738c9ba | paths: ux_motion/_api.py, ux_motion/_adapter.py, ux_motion/_freeze.py, ux_motion/_ops.py, ux_motion/scripts/*.js -->
`scene(id)` (ux_motion/_api.py:425) → `.exit/.enter(target, recipe, html=tree)` → `track()` node (ux_motion/_api.py:40-66) → `.play()` (ux_motion/_api.py:412) → `Scene.plan()` builds phase root, wraps bind/score, `compile_plan` → `validate_plan` (ux_motion/_api.py:371-407, ux_motion/_ir.py:339) → `send.play` (ux_motion/_adapter.py:29) → `freeze_plan` renders html (ux_motion/_freeze.py:46, ux_motion/_render.py:52) → `_ops.play` (freezes again) → `{op:"transition.play", plan}` (ux_motion/_ops.py:38-40) → `to_result` (ux_motion/_ops.py:116) → host returns Result → channel.js `beforeApply` peels ops (ux_motion/scripts/ux-motion-channel.js:12-24) → Channel morph → `afterApply` → `UxMotion.applyOps` (ux_motion/scripts/ux-motion-channel.js:26-37) → `playPlan` (ux_motion/scripts/ux-motion-player.js:774) → `runPlan` → `playNode` (ux_motion/scripts/ux-motion-player.js:752, :604) → `ux-motion:complete` event with `plan.complete` action (ux_motion/scripts/ux-motion-player.js:797-801).

## Workflow: embedded plan in HTML (no Channel)
<!-- mapped: 738c9ba | paths: ux_motion/_api.py, ux_motion/_dom.py, ux_motion/_wire.py, ux_motion/scripts/ux-motion-player.js -->
`document.use(Motion())` injects `<script src=PLAYER_URL defer>` + `SafeStaticFile` from package (ux_motion/_api.py:467-492) → `div(scene)` → `Scene.__iter__` yields `motion_tag` face (ux_motion/_api.py:343-349, ux_motion/_dom.py:54-62) → at serialize `MotionScript._render` → `freeze_plan` + `encode_plan_script` (ux_motion/_dom.py:34-49, ux_motion/_wire.py:16-30) → browser `bootEmbedded` parses every `script[type=application/ux-motion+json]` unless `data-play="false"` (ux_motion/scripts/ux-motion-player.js:862-873).

## Workflow: rewind
<!-- mapped: 738c9ba | paths: ux_motion/_ops.py -->
`send.rewind(plan)` (ux_motion/_adapter.py:46) → `rewind_plan`: freeze, id+`__rewind`, `_invert_node` reverses children/tracks, swaps roles enter↔exit, inverts from/to and `morph.d`, swaps share leave/arrive (ux_motion/_ops.py:47-108) → `{op:"transition.rewind"}` → player treats like play (ux_motion/scripts/ux-motion-player.js:815).

## Workflow: classic update (no-JS / legacy)
<!-- mapped: 738c9ba | paths: ux_motion/_ops.py, ux_motion/_adapter.py -->
`send.update(plan)` (ux_motion/_adapter.py:43) → `as_update` walks leaf tracks (ux_motion/_ops.py:128-145) → enter+html→`morph` idiomorph; exit/remove→`remove`; enter no html→`set_attr data-uxm-present=1`; hide→`set_attr hidden`; share→two `set_attr`; empty→`noop` (ux_motion/_ops.py:147-185). `also_update=True` embeds these in `ops[0].meta.update` (ux_motion/_adapter.py:38-40).

## Workflow: scroll-bound tape (Soft 1)
<!-- mapped: 738c9ba | paths: ux_motion/_api.py, ux_motion/_player.py, ux_motion/scripts/ux-motion-player.js -->
`scene.bind_to("scroll", "#host")` (ux_motion/_api.py:289-299) → root wrapped in `bind` (ux_motion/_api.py:376-386) → player `playBind`: releaseTape, `collectTape` computes items+span, `armTape` creates paused WAAPI anims (ux_motion/scripts/ux-motion-player.js:674-699, :152, :285) → `attachScrollLoop` rAF-throttled scroll listener → `measureScrollProgress` → `applyTape` seeks `currentTime`, exit `after` at p>=1 (ux_motion/scripts/ux-motion-player.js:362-383, :112, :319-341). Host may call `UxMotion.scrub(planId, p)` (ux_motion/scripts/ux-motion-player.js:385). Python mirror: `scrub(plan, p)` → `ScrubFrame` (ux_motion/_player.py:278-298).

## Workflow: multi-hop score/cue
<!-- mapped: 738c9ba | paths: ux_motion/_hof.py, ux_motion/_patterns.py, ux_motion/scripts/ux-motion-player.js -->
Result A: `hop_leave(id, target)` → `as_score(id, phase="hold")` + exit after=keep (ux_motion/_hof.py:271-282) → player plays child then `scores.set(id,{held,at})`, emits `ux-motion:score-hold` (ux_motion/scripts/ux-motion-player.js:704-714). Result B: `hop_arrive(id, target)` → `wait(cue(id), track(enter))` (ux_motion/_hof.py:285-297) → `playCue` deletes score, emits `ux-motion:score-resolve`, plays child (ux_motion/scripts/ux-motion-player.js:719-728). Selector-only twin: `multi_hop_leave/arrive` (ux_motion/_patterns.py:99-125).
