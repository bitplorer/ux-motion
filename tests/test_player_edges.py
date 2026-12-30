"""Duration 0 and injectHtml focus. Live checks from item3 motion M1/M2.

The web player is executed with Node (no extra packages) through
``tests/player_harness.js``. Python ``span_ms`` is the schedule reference:
an explicit duration of 0 is a zero span, and a missing duration keeps the
existing default (240 on a track recipe, 320 when a share omits its recipe).
"""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from ux_motion import fade, interpret, page, scene, span_ms, tokens, validate_plan
from ux_motion._player import _emit_track

ROOT = Path(__file__).resolve().parents[1]
PLAYER = ROOT / "ux_motion" / "scripts" / "ux-motion-player.js"
HARNESS = ROOT / "tests" / "player_harness.js"


def _plan(node: dict, plan_id: str) -> dict:
    return {
        "v": "1",
        "kind": "plan",
        "id": plan_id,
        "interrupt": "replace",
        "reduced": "honor",
        "engine": "presence",
        "root": {
            "kind": "phase",
            "mode": "wait",
            "stagger_ms": 0,
            "children": [node],
        },
    }


def _zero_track():
    return scene("t").enter("#a", fade.enter().with_duration(0)).play()["ops"][0]["plan"]


def _zero_share():
    return scene("s").share(
        "hero",
        leave="#leave",
        arrive="#arrive",
        recipe=fade.enter().with_duration(0),
    ).play()["ops"][0]["plan"]


def _node_player(probe: dict) -> dict:
    node = shutil.which("node")
    if not node:
        raise AssertionError("node is required to execute ux-motion-player.js")
    proc = subprocess.run(
        [node, str(HARNESS), str(PLAYER)],
        input=json.dumps(probe),
        text=True,
        capture_output=True,
        timeout=20,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(proc.stderr or proc.stdout)
    return json.loads(proc.stdout)


def _player_words() -> dict:
    source = PLAYER.read_text(encoding="utf-8")
    return json.loads(source.split("var BOOLEAN_WORDS = ", 1)[1].split(";", 1)[0])


class DurationZeroTests(unittest.TestCase):
    def test_track_span_keeps_explicit_zero(self) -> None:
        self.assertEqual(span_ms(_zero_track()), 0)

    def test_unset_duration_keeps_track_and_share_defaults(self) -> None:
        track = validate_plan(
            _plan(
                {
                    "kind": "track",
                    "target": "#a",
                    "role": "enter",
                    "recipe": {"name": "custom"},
                },
                "unset-track",
            )
        )
        self.assertEqual(track["root"]["children"][0]["recipe"]["duration"], 240)
        self.assertEqual(span_ms(track), 240)
        share = scene("unset-share").share("hero", leave="#leave", arrive="#arrive").plan()
        self.assertEqual(share["root"]["children"][0]["recipe"]["duration"], 320)
        self.assertEqual(span_ms(share), 320)

    def test_share_without_recipe_span_uses_player_default(self) -> None:
        # Author omitted the recipe. span_ms revalidates and stores duration
        # 320 on the plan; the player fallback is the other copy of that 320.
        plan = scene("bare").share("hero", leave="#leave", arrive="#arrive").plan()
        self.assertEqual(span_ms(plan), 320)
        events: list = []
        end = _emit_track(
            {
                "kind": "share",
                "id": "hero",
                "leave": "#leave",
                "arrive": "#arrive",
                "recipe": {"name": "share"},
            },
            0,
            events,
            {},
        )
        self.assertEqual(end, 320)
        self.assertEqual([e.t for e in events if e.event == "end"], [320, 320])

    def test_share_span_keeps_explicit_zero(self) -> None:
        self.assertEqual(span_ms(_zero_share()), 0)

    def test_player_unset_duration_defaults(self) -> None:
        got = _node_player(
            {
                "probe": "duration",
                "plans": {
                    "track": {
                        "sel": "#a",
                        "plan": _plan(
                            {
                                "kind": "track",
                                "target": "#a",
                                "role": "enter",
                                "recipe": {"name": "custom", "from": {"opacity": 0}, "to": {"opacity": 1}},
                            },
                            "js-unset-track",
                        ),
                    },
                    "share": {
                        "sel": "#arrive",
                        "plan": _plan(
                            {"kind": "share", "id": "hero", "leave": "#leave", "arrive": "#arrive"},
                            "js-unset-share",
                        ),
                    },
                },
            }
        )
        self.assertEqual(got["track"], [240])
        self.assertEqual(got["share"], [320])

    def test_player_share_recipe_without_duration_uses_320(self) -> None:
        # A recipe object is present, so the no-recipe literal is not used.
        # The 320 beside that read is what Element.animate must see.
        plan = _plan(
            {
                "kind": "share",
                "id": "hero",
                "leave": "#leave",
                "arrive": "#arrive",
                "recipe": {"name": "share"},
            },
            "js-share-no-duration",
        )
        got = _node_player(
            {
                "probe": "duration",
                "plans": {"share": {"sel": "#arrive", "plan": plan}},
            }
        )
        self.assertEqual(got["share"], [320])

    def test_player_track_and_share_animate_explicit_zero(self) -> None:
        got = _node_player(
            {
                "probe": "duration",
                "plans": {
                    "track": {"sel": "#a", "plan": _zero_track()},
                    "share": {"sel": "#arrive", "plan": _zero_share()},
                },
            }
        )
        self.assertEqual(got["track"], [0])
        self.assertEqual(got["share"], [0])
        self.assertEqual(got["track"], got["share"])


class InjectHtmlTests(unittest.TestCase):
    def test_idiomorph_throw_keeps_focused_input(self) -> None:
        got = _node_player({"probe": "morph"})["focused"]
        self.assertTrue(got["same_node"], got)
        self.assertTrue(got["focus_kept"], got)
        self.assertEqual(got["input_value"], "typed")
        self._assert_idiomorph_logged(got)

    def test_unfocused_idiomorph_throw_still_replaces_and_surfaces(self) -> None:
        got = _node_player({"probe": "morph"})["unfocused"]
        self.assertFalse(got["same_node"], got)
        self._assert_idiomorph_logged(got)

    def _assert_idiomorph_logged(self, got: dict) -> None:
        self.assertEqual(len(got["errors_surfaced"]), 1, got)
        logged = got["errors_surfaced"][0]
        self.assertTrue(logged.startswith("[ux-motion] injectHtml"), logged)
        self.assertIn("idiomorph failed", logged)
        self.assertIsNone(got["thrown"])


class ScriptPayloadTests(unittest.TestCase):
    """Wire HTML and set_attr values never run script."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.got = _node_player({"probe": "xss"})

    def test_no_handler_runs_and_none_lands_in_the_dom(self) -> None:
        self.assertEqual(self.got["ran"], [])
        self.assertEqual(self.got["live"], [])

    def test_morph_html_keeps_safe_markup_only(self) -> None:
        nodes = self.got["x"]
        self.assertNotIn("script", [n["tag"] for n in nodes])
        img = next(n for n in nodes if n["tag"] == "img")
        self.assertEqual(img["attrs"], {"src": "x.png"})
        self.assertEqual([n["attrs"] for n in nodes if n["tag"] == "a"], [{}, {}])
        p = next(n for n in nodes if n["tag"] == "p")
        self.assertEqual(p["attrs"], {"class": "ok", "style": "color: red"})

    def test_set_attr_refuses_handlers_and_script_urls(self) -> None:
        self.assertEqual(self.got["a"], {"id": "a", "data-uxm-present": "1"})

    def test_img_name_that_shadows_document_is_dropped_but_div_id_kept(self) -> None:
        attrs = [n["attrs"] for n in self.got["y"]]
        self.assertFalse(any(a.get("name") == "createElement" for a in attrs), attrs)
        # Only form/img names (and an img id beside a name) reach document.
        self.assertIn({"id": "title"}, attrs)

    def test_raster_data_images_pass_and_other_data_urls_stay_blocked(self) -> None:
        by_tag = {}
        for n in self.got["y"]:
            by_tag.setdefault(n["tag"], []).append(n["attrs"])
        self.assertEqual(by_tag["img"], [{"src": "data:image/png;base64,iVBORw0KGgo="}, {}])
        self.assertEqual(by_tag["p"], [{"style": "background:url(data:image/jpeg;base64,AAAA)"}])
        self.assertEqual(by_tag["i"], [{}])
        self.assertEqual(by_tag["a"], [{}])

    def test_set_attr_skips_script_capable_targets(self) -> None:
        self.assertEqual(self.got["anim"], {"id": "anim"})


class FormFieldNameTests(unittest.TestCase):
    """The name of a form field never decides what the player sees of the form."""

    def test_a_form_is_filtered_and_updated_whatever_its_fields_are_called(self) -> None:
        names = [
            "attributes", "children", "firstElementChild", "hasAttribute", "id", "innerHTML", "parentNode",
            "querySelectorAll", "remove", "removeAttribute", "removeChild", "setAttribute", "tagName",
        ]
        forms = [[], *([name] for name in names), names]
        for fields, got in zip(forms, _node_player({"probe": "form", "forms": forms}), strict=True):
            with self.subTest(fields=fields):
                form, *inside = got["form"]
                self.assertEqual({**form["attrs"], "data-uxm-incoming": "1"}, form["attrs"])
                self.assertEqual({k: form["attrs"].get(k) for k in ("class", "title", "onclick")},
                                 {"class": "new", "title": "t", "onclick": None})
                self.assertEqual([n["tag"] for n in inside], ["input"] * len(fields) + ["img"])
                self.assertEqual(inside[-1]["attrs"], {"src": "x.png"})
                self.assertEqual(got["left"], 0)


class BooleanAttrTests(unittest.TestCase):
    """``set_attr`` with True, False and None gives what ux-dom and ux-channel give."""

    def _patched(self, before: dict, attrs: dict) -> dict:
        got = _node_player({"probe": "set_attr", "before": before, "attrs": attrs})
        self.assertEqual(got.pop("id"), "b")
        return got

    def test_false_and_none_take_the_attribute_off(self) -> None:
        before = dict.fromkeys(["disabled", "hidden", "href"], "x")
        for value in (False, None):
            self.assertEqual(self._patched(before, dict.fromkeys(before, value)), {})

    def test_true_sets_it_empty_and_other_values_are_text(self) -> None:
        got = self._patched({}, {"disabled": True, "constructor": True, "tabindex": 0, "title": "false"})
        self.assertEqual(got, {"disabled": "", "constructor": "", "tabindex": "0", "title": "false"})

    def test_none_takes_off_an_attribute_with_words(self) -> None:
        before = {"aria-expanded": "true", "translate": "no"}
        self.assertEqual(self._patched(before, dict.fromkeys(before)), {})

    def test_the_script_filter_stays_in_front(self) -> None:
        for value in (True, False, None):
            got = self._patched({"onclick": "x"}, {"onclick": value, "srcdoc": value})
            self.assertEqual(got, {"onclick": "x"})

    def test_the_words_of_true_and_false(self) -> None:
        words = {**_player_words(), "aria-expanded": ["true", "false"], "data-open": ["true", "false"]}
        for index, value in enumerate((True, False)):
            want = {name: pair[index] for name, pair in words.items()}
            self.assertEqual(self._patched({}, dict.fromkeys(words, value)), want)

    @unittest.skipUnless(importlib.util.find_spec("ux_dom"), "ux-dom not installed")
    def test_the_table_is_the_one_of_ux_dom(self) -> None:
        from ux_dom.dom.src.utils.dom_util import _TRUE_FALSE_WORDS

        self.assertEqual(_player_words(), {name: list(pair) for name, pair in _TRUE_FALSE_WORDS.items()})


class GapZeroTests(unittest.TestCase):
    def test_default_stagger_gap_stays_40(self) -> None:
        plan = scene("g").stagger_in(".item", fade.enter(ms=10)).plan()
        starts = [e.t for e in interpret(plan, counts={".item": 3}) if e.event == "start"]
        self.assertEqual(starts, [0, 40, 80])

    def test_explicit_stagger_gap_zero(self) -> None:
        plan = scene("g").stagger_in(".item", fade.enter(ms=10), gap_ms=0).plan()
        self.assertEqual(plan["root"]["children"][0]["gap_ms"], 0)
        starts = [e.t for e in interpret(plan, counts={".item": 3}) if e.event == "start"]
        self.assertEqual(starts, [0, 0, 0])

    def test_player_stagger_gap_zero(self) -> None:
        plan = scene("g").stagger_in(".item", fade.enter(ms=10), gap_ms=0).plan()
        plan["reduced"] = "honor"
        got = _node_player(
            {
                "probe": "duration",
                "plans": {"stagger": {"sel": ".item", "plan": plan, "delays": True}},
            }
        )
        self.assertEqual(got["staggerDelays"], [0, 0, 0])

    def test_player_tape_gap_zero(self) -> None:
        plan = (
            scene("tape")
            .bind_to("progress", "#a")
            .stagger_in(".item", fade.enter(ms=100), gap_ms=0)
            .plan()
        )
        plan["reduced"] = "honor"
        got = _node_player(
            {
                "probe": "duration",
                "plans": {"tape": {"sel": ".item", "plan": plan, "scrub": 0.5}},
            }
        )
        self.assertEqual(got["tapeTimes"], [50, 50, 50])


class PageZeroTests(unittest.TestCase):
    def test_page_defaults_keep_token_durations(self) -> None:
        plan = page(leave="#old", arrive="#new")
        durations = {child["role"]: child["recipe"]["duration"] for child in plan["root"]["children"]}
        self.assertEqual(durations["exit"], tokens.ms("exit"))
        self.assertEqual(durations["enter"], tokens.ms("enter"))

    def test_page_explicit_zero_durations(self) -> None:
        plan = page(leave="#old", arrive="#new", exit_ms=0, enter_ms=0)
        durations = {child["role"]: child["recipe"]["duration"] for child in plan["root"]["children"]}
        self.assertEqual(durations["exit"], 0)
        self.assertEqual(durations["enter"], 0)
        self.assertEqual(span_ms(plan), 0)


class SimplifyDurationTests(unittest.TestCase):
    def _play(self, plan: dict, sel: str = "#a") -> dict:
        return _node_player(
            {
                "probe": "duration",
                "reducedMotion": True,
                "plans": {"track": {"sel": sel, "plan": plan}},
            }
        )

    def test_simplify_caps_a_long_duration(self) -> None:
        plan = scene("cap").reduced("simplify").enter("#a", fade.enter().with_duration(200)).plan()
        self.assertEqual(self._play(plan)["track"], [80])

    def test_simplify_explicit_zero_stays_zero(self) -> None:
        plan = scene("zero").reduced("simplify").enter("#a", fade.enter().with_duration(0)).plan()
        self.assertEqual(self._play(plan)["track"], [0])

    def test_simplify_omitted_duration_uses_default(self) -> None:
        plan = _plan(
            {
                "kind": "track",
                "target": "#a",
                "role": "enter",
                "recipe": {"name": "custom", "from": {"opacity": 0}, "to": {"opacity": 1}},
            },
            "simplify-unset",
        )
        plan["reduced"] = "simplify"
        self.assertEqual(self._play(plan)["track"], [80])

    def test_simplify_tape_omitted_duration_uses_default(self) -> None:
        plan = _plan(
            {
                "kind": "bind",
                "input": "progress",
                "target": "#a",
                "child": {
                    "kind": "track",
                    "target": "#a",
                    "role": "enter",
                    "recipe": {"name": "custom"},
                },
            },
            "simplify-tape",
        )
        plan["reduced"] = "simplify"
        self.assertEqual(self._play(plan)["track"], [80])
