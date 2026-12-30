"""``move`` and ``leave``: what a paint moves or takes away. In a real browser, with the events of ux-channel.

Needs Chrome, as ``test_player_targets``. All cases run in one page, because a browser is slow to start.
"""

from __future__ import annotations

import json
import unittest
from typing import Any

from tests.test_player_targets import CHROME, PLAYER, seen_by_chrome
from ux_motion import PlanError, fade, interpret, rise, scene

ROW = "display:block;height:20px"
HELPERS = """
  window.matchMedia = () => ({ matches: false }); // a CI machine can have motion turned off
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const $ = (sel) => document.querySelector(sel), main = $("main");
  const y = (id) => Math.round(document.getElementById(id).getBoundingClientRect().top);
  const ghosts = () => [...document.querySelectorAll("html > div[inert]")];
  const list = (...ids) => `<ul id="list" style="margin:0;padding:0">${ids.map((id) => `<li id="${id}" style="ROW">${id}</li>`).join("")}</ul>`;
  // Time is set by hand: a headless page has no steady frames.
  const at = async (ms) => { await sleep(0); document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ms; }); };
  const finish = async () => { await sleep(0); document.getAnimations().forEach((a) => a.finish()); await sleep(0); };
  // What ux-channel does with an answer: the paint is a new element in the place of the old one.
  const answer = (ops, paint) => {
    const result = { ops: [...ops] };
    document.dispatchEvent(new CustomEvent("channel:beforeApply", { detail: { result } }));
    paint();
    document.dispatchEvent(new CustomEvent("channel:afterApply", { detail: result }));
    return at(0);
  };
""".replace("ROW", ROW)

MOVE = scene("s").move("#list > li")
LEAVE = scene("s").leave("#list > li, #panel", fade.exit(ms=120))

# name: (script, the scenes it calls plan[0], plan[1] ..., what it returns)
CASES: dict[str, tuple[str, list[Any], Any]] = {
    "a row glides from its old place": (
        """main.innerHTML = list("a", "b", "c");
        await answer(plan[0], () => $("#list").outerHTML = list("c", "a", "b"));
        const start = ["a", "b", "c"].map(y);
        await finish();
        return [start, ["a", "b", "c"].map(y), $("#a").getAttribute("style")]""",
        [MOVE],
        [[0, 20, 40], [20, 40, 0], ROW],
    ),
    "a second answer goes on from where the row is": (
        """main.innerHTML = list("a", "b", "c", "d");
        await answer(plan[0], () => $("#list").outerHTML = list("b", "c", "d", "a"));
        await at(40);
        const before = y("a");
        await answer(plan[1], () => $("#list").outerHTML = list("a", "b", "c", "d"));
        return [0 < before && before < 60, before === y("a")]""",
        [MOVE, MOVE],
        [True, True],
    ),
    "a kept element, twice": (
        """main.innerHTML = list("a", "b", "c", "d");
        await answer(plan[0], () => $("#list").append($("#a")));
        const seen = [y("a")];
        await at(40);
        const before = y("a");
        await answer(plan[1], () => $("#list").prepend($("#a")));
        seen.push(before === y("a"));
        await finish();
        return [...seen, y("a")]""",
        [MOVE, MOVE],
        [0, True, 0],
    ),
    "four quick answers with kept rows": (
        """main.innerHTML = list("a", "b", "c", "d");
        const seen = [];
        for (const i of [0, 1, 2, 3]) {
          const before = y("a");
          await answer(plan[i], () => i % 2 ? $("#list").prepend($("#a")) : $("#list").append($("#a")));
          seen.push(before === y("a"), document.getAnimations().filter((a) => a.effect.target.id === "a").length);
          await at(30);
        }
        return seen""",
        [MOVE, MOVE, MOVE, MOVE],
        [True, 1, True, 1, True, 1, True, 1],
    ),
    "what comes back at once is not under its old copy": (
        """main.innerHTML = list("a", "b", "c");
        await answer(plan[0], () => $("#list").outerHTML = list("c"));
        await answer(plan[1], () => $("#list").outerHTML = list("a", "c"));
        return ghosts().map((box) => box.textContent)""",
        [LEAVE, MOVE],
        ["b"],
    ),
    "of 500 rows only those in view are animated": (
        """const ids = Array.from({ length: 500 }, (_, i) => "r" + i);
        main.innerHTML = list(...ids);
        await answer(plan[0], () => $("#list").outerHTML = list(...ids.reverse()));
        const n = document.getAnimations().length;
        return n > 0 && n <= 2 * (innerHeight / 20 + 1)""",
        [MOVE],
        True,
    ),
    "a copy stays for its time only": (
        """main.innerHTML = list("a", "b");
        await answer(plan[0], () => $("#list").outerHTML = list("b"));
        const box = ghosts()[0], r = box.firstElementChild.getBoundingClientRect();
        const first = [ghosts().length, box.textContent, r.top, r.height, y("b"), document.elementFromPoint(5, 5).id];
        await sleep(400); // the animation is still paused, as in a hidden tab
        return [first, ghosts().length]""",
        [LEAVE],
        [[1, "a", 0, 20, 0, "b"], 0],
    ),
    "the copy is dead": (
        """window.made = 0;
        customElements.define("x-tag", class extends HTMLElement { constructor() { super(); window.made++; } });
        customElements.define("x-button", class extends HTMLButtonElement { constructor() { super(); window.made++; } }, { extends: "button" });
        main.innerHTML = `<dialog open id="panel" data-channel-id="panel"><form id="f" action="/pay" name="n">
          <input name="secret" value="typed" autofocus><input type="checkbox" name="c" checked><textarea name="t">text</textarea>
          <select name="s"><option value="1">One</option><option value="2" selected>Two</option></select>
          <button data-channel-cap="cap" data-ux-action="go" onclick="made=99" value="v" tabindex="0">Go</button>
          <a href="/x">link</a><x-tag class="k">inside</x-tag><button is="x-button" @click="go">b</button><span></span><script>window.ran = 1<\\/script><iframe></iframe><p contenteditable>typed</p></form></dialog>`;
        const field = $("#panel input"); $("#panel span").attachShadow({ mode: "open", clonable: true }).innerHTML = "<input name=typed>"; field.value = "typed later"; $("#panel textarea").value = "more"; field.focus();
        const made = window.made;
        await answer(plan[0], () => $("#panel").remove());
        const box = ghosts()[0];
        const names = [...new Set([...box.querySelectorAll("*")].flatMap((el) => el.getAttributeNames()))].sort();
        box.querySelector("button").focus();
        return { names, html: box.innerHTML.match(/typed|cap|more|text<|pay|go|script|iframe|x-tag/g), shadow: [...box.querySelectorAll("*")].some((el) => el.shadowRoot), kept: box.textContent.includes("inside"),
          values: [...box.querySelectorAll("input,textarea,select")].map((el) => el.type === "checkbox" ? el.checked : el.value),
          made: window.made - made, focus: document.activeElement.tagName, hidden: box.getAttribute("aria-hidden"),
          ids: document.querySelectorAll("[id=panel],[id=f]").length }""",
        [LEAVE],
        {
            "names": ["class", "open", "style", "type"], "html": None, "shadow": False, "kept": True, "values": ["", False, "", ""],
            "made": 0, "focus": "BODY", "hidden": "true", "ids": 0,
        },
    ),
    "over a dialog that stays open": (
        """main.innerHTML = `<dialog id="d">${list("a", "b")}</dialog>`; $("#d").showModal();
        await answer(plan[0], () => $("#list").outerHTML = list("b"));
        const seen = [ghosts()[0].matches(":popover-open"), $("#d").matches(":modal")];
        main.innerHTML = list("a", "b") + `<dialog id="d">Over the list</dialog>`; $("#d").showModal(); UxMotion.cancel();
        await answer(plan[1], () => $("#a").remove());
        return [...seen, ghosts()[0].matches(":popover-open")]""",
        [LEAVE, LEAVE],
        [True, True, False],
    ),
    "one from a dialog and one from under it": (
        """main.innerHTML = list("a", "b") + `<dialog id="d"><p id="panel">in it</p></dialog>`; $("#d").showModal();
        await answer(plan[0], () => { $("#a").remove(); $("#panel").remove(); });
        return ghosts().map((box) => [box.textContent, box.matches(":popover-open")])""",
        [LEAVE],
        [["a", False], ["in it", True]],
    ),
    "a name of two parts, made by code": (
        """main.innerHTML = `<div id="panel"><svg></svg>text</div>`; window.runs = 0;
        const script = document.createElementNS("http://www.w3.org/2000/svg", "x:script");
        script.textContent = "window.runs++"; $("#panel svg").append(script);
        await answer(plan[0], () => $("#panel").remove());
        return [window.runs, ghosts()[0].querySelectorAll("svg *").length]""",
        [LEAVE],
        [1, 0],
    ),
    "names that are not plain, in markup": (
        """window.runs = 0;
        const tag = (name) => `<${name} src="data:text/html,x">window.runs++</${name}>`;
        main.innerHTML = `<div id="panel">${tag("x:script")}${tag("x:iframe")}${tag("x-y")}<svg>${tag("x:script")}<linearGradient/></svg></div>`;
        await answer(plan[0], () => $("#panel").remove());
        return [window.runs, [...ghosts()[0].querySelectorAll("*")].map((el) => el.localName)]""",
        [LEAVE],
        [0, ["div", "div", "div", "div", "svg", "div", "linearGradient"]],
    ),
    "a plan that starts late shows nothing that is long gone": (
        """main.innerHTML = list("a", "b") + "<p id=new></p>";
        UxMotion.applyOps(plan[0]);
        await answer(plan[1], () => $("#list").outerHTML = list("b"));
        await finish(); await sleep(50);
        const late = ghosts().length;
        main.innerHTML = list("a", "b") + "<p id=new></p>";
        await answer(plan[2], () => $("#list").outerHTML = list("b"));
        await finish(); await sleep(50);
        return [late, ghosts().length]""",
        [
            scene("other").enter("#new", rise.enter()),
            scene("s").interrupt("queue").leave("#list > li", fade.exit()),
            scene("t").sequence().enter("#new", rise.enter()).leave("#list > li", fade.exit()),
        ],
        [0, 0],
    ),
    "a copy shows nothing that the page did not": (
        """const seen = [];
        const leave = async (i, html) => {
          UxMotion.cancel(); main.innerHTML = html;
          await answer(plan[i], () => document.querySelectorAll("#list > li").forEach((el) => el.remove()));
          seen.push(ghosts().map((box) => [...box.children].map((el) => el.textContent + el.style.clipPath)).flat());
        };
        await leave(0, `<div style="visibility:hidden">${list("a")}</div>`);
        await leave(1, `<div style="opacity:0">${list("a")}</div>`);
        await leave(2, `<div style="height:30px;overflow:auto">${list("a", "b", "c")}</div>`);
        await leave(3, `<style>[data-x] b { display: none }</style><ul id=list data-x><li id=a>text<b>secret</b></li></ul>`);
        return seen""",
        [LEAVE, LEAVE, LEAVE, LEAVE],
        [[], [], ["a", "binset(0px 0px 10px)"], ["text"]],
    ),
    "no copy of what is still there, was out of view or is part of a table": (
        """const none = [];
        main.innerHTML = list("a", "b") + "<div id=other></div>";
        await answer(plan[0], () => $("#other").append($("#a"))); none.push(ghosts().length);
        main.innerHTML = list("a", "b");
        await answer(plan[1], () => $("#a").id = "c"); none.push(ghosts().length);
        main.innerHTML = `<div style="height:3000px"></div>` + list("a");
        await answer(plan[2], () => $("#a").remove()); none.push(ghosts().length);
        main.innerHTML = "<table><tbody id=list><tr id=a><td>a</table>";
        await answer(plan[3], () => $("#a").remove()); none.push(ghosts().length);
        return none""",
        [LEAVE, LEAVE, LEAVE, scene("s").leave("#a", fade.exit())],
        [0, 0, 0, 0],
    ),
    "a panel and a row in it leave as one copy": (
        """main.innerHTML = `<div id="panel">${list("a")}</div>`;
        await answer(plan[0], () => $("#panel").remove());
        return ghosts()[0].children.length""",
        [LEAVE],
        1,
    ),
    "cancel takes the copies away": (
        """main.innerHTML = list("a", "b");
        await answer(plan[0], () => $("#list").outerHTML = list("b"));
        const n = ghosts().length; UxMotion.cancel(); return [n, ghosts().length]""",
        [LEAVE],
        [1, 0],
    ),
    "a list of ops with its paint in it": (
        """main.innerHTML = list("a", "b");
        UxMotion.applyOps([{ op: "remove", target: "#a" }, ...plan[0]]);
        await sleep(0); return ghosts().length""",
        [LEAVE],
        1,
    ),
    "an enter leaves no style, also after an exit that keeps its element": (
        """main.innerHTML = `<p id="a" style="color: red">a</p>`;
        const seen = [];
        for (const i of [0, 1, 0]) {
          const played = UxMotion.applyOps(plan[i]); await finish(); await played;
          seen.push($("#a").style.cssText.includes("opacity"), $("#a").style.transform, getComputedStyle($("#a")).opacity);
        }
        return [seen[0], seen[1], seen[5], ...seen.slice(6)]""",
        [scene("in").enter("#a", rise.enter()), scene("out").exit("#a", rise.exit(), after="keep")],
        [False, "", "0", False, "", "1"],
    ),
    "a visitor who wants no motion gets none": (
        """window.matchMedia = () => ({ matches: true });
        main.innerHTML = list("a", "b", "c") + "<p id=new></p>";
        const paint = () => $("#list").outerHTML = list("c", "b"), played = [];
        const real = Element.prototype.animate;
        Element.prototype.animate = function (frames, timing) { played.push(this.id, timing.duration); return real.apply(this, arguments); };
        await answer(plan[0], paint);
        Element.prototype.animate = real;
        return [ghosts().length, y("c"), y("b"), played]""",
        [scene("s").move("#list > li").leave("#list > li", fade.exit()).enter("#new", rise.enter())],
        [0, 0, 20, ["new", 0]],
    ),
}


def run() -> dict[str, Any]:
    scripts = ",".join(
        f"[{json.dumps(name)}, async (plan) => {{ {script} }}, {json.dumps([s.play()['ops'] for s in scenes])}]"
        for name, (script, scenes, _) in CASES.items()
    )
    page = f"""<!doctype html><meta charset="utf-8"><body style="margin:0"><main></main><pre hidden></pre>
    <script src="{PLAYER.as_uri()}"></script><script src="{PLAYER.with_name("ux-motion-channel.js").as_uri()}"></script>
    <script>(async () => {{ {HELPERS}
      const seen = {{}};
      for (const [name, script, plan] of [{scripts}]) {{
        try {{ seen[name] = await script(plan); }} catch (error) {{ seen[name] = "error " + error.stack; }}
        UxMotion.cancel(); main.innerHTML = "";
      }}
      $("pre").textContent = "SEEN" + JSON.stringify(seen) + "END";
    }})();</script>"""
    return seen_by_chrome(page)


class PlanTests(unittest.TestCase):
    def test_they_start_with_the_paint_and_hold_nothing_up(self) -> None:
        plan = scene("s").enter("#new", rise.enter(ms=100)).move("#list > li").leave("#list > li", fade.exit(ms=120)).plan()
        starts = {event.role: event.t for event in interpret(plan) if event.event == "start"}
        self.assertEqual(starts, {"enter": 0, "move": 0, "leave": 0})

    def test_a_selector_is_needed(self) -> None:
        for wrong in (scene("s").move(""), scene("s").leave(" ", fade.exit())):
            with self.assertRaises(PlanError):
                wrong.plan()

    def test_without_motion_only_the_paint_is_left(self) -> None:
        ops = scene("s").move("li").update()["ops"]
        self.assertEqual([op["op"] for op in ops], ["noop"])


@unittest.skipUnless(CHROME, "no Chrome")
class PageTests(unittest.TestCase):
    def test_each_case(self) -> None:
        seen = run()
        for name, (_, _, want) in CASES.items():
            with self.subTest(name):
                self.assertEqual(seen[name], want)


if __name__ == "__main__":
    unittest.main()
