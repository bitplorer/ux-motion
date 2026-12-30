"""The player finds a target by its exact id first, then as CSS. In a real browser.

Needs Chrome: ``CHROME_PATH``, or where it is usually installed.
"""

from __future__ import annotations

import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from typing import Any

from ux_motion import fade, scene

PLAYER = Path(__file__).resolve().parents[1] / "ux_motion" / "scripts" / "ux-motion-player.js"
PLACES = (
    "google-chrome",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
)
CHROME = os.environ.get("CHROME_PATH") or next(filter(None, map(shutil.which, PLACES)), None)
IDS = ["plain", "a.b", "a:b", "1x", "x@y.z", "k[0]", 'q"q', "b\\b"]
QUICK = fade.enter().with_duration(0)


def enter(*targets: str) -> dict:
    plan = scene("p")
    for target in targets:
        plan = plan.enter(target, QUICK)
    return plan.play()["ops"][0]


def tag(uid: str, css: str = "", text: str = "old") -> str:
    return f'<p id="{html.escape(uid)}" class="{css}">{text}</p>'


def seen_by_chrome(page: str) -> Any:
    """What the page wrote into its ``<pre>``, as JSON between SEEN and END."""
    # The last two: on macOS Chrome can wait for the keychain, or for its updater.
    flags = ["--headless", "--disable-gpu", "--no-first-run", "--virtual-time-budget=10000", "--use-mock-keychain", "--disable-component-update"]
    for last_try in (False, True):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            file = Path(folder, "page.html")
            file.write_text(page, encoding="utf-8")
            command = [CHROME, *flags, f"--user-data-dir={folder}/user", "--dump-dom", file.as_uri()]
            try:
                done = subprocess.run(command, capture_output=True, timeout=60, check=False)
                break
            except subprocess.TimeoutExpired:  # seen once on macOS in CI: the browser did not start
                if last_try:
                    raise
    found = re.search("SEEN(.*)END</pre>", done.stdout.decode("utf-8"), re.S)
    if not found:
        raise AssertionError((done.stdout + done.stderr).decode("utf-8", "replace")[-3000:])
    return json.loads(html.unescape(found[1]))


def run(cases: dict[str, tuple[str, list[dict]]]) -> dict[str, list[list]]:
    """Play the ops of each case on its own HTML: ``[id, role, title, text]`` of each element after it."""
    page = """<!doctype html><meta charset="utf-8"><main></main><pre></pre><script src="%s"></script><script>
      (async () => {
        const seen = {}, main = document.querySelector("main");
        for (const [name, [html, ops]] of Object.entries(%s)) {
          main.innerHTML = html;
          try { await UxMotion.applyOps(ops); } catch (error) { main.innerHTML = "<p>" + error; }
          seen[name] = [...main.querySelectorAll("p")].map((p) => [p.id, p.dataset.uxmRole || "", p.title, p.textContent]);
        }
        document.querySelector("pre").textContent = "SEEN" + JSON.stringify(seen) + "END";
      })();
    </script>""" % (PLAYER.as_uri(), json.dumps(cases).replace("<", "\\u003c"))
    return seen_by_chrome(page)


@unittest.skipUnless(CHROME, "no Chrome")
class TargetTests(unittest.TestCase):
    def test_an_id_is_taken_as_it_is(self) -> None:
        bystander = tag("a", "b")
        ops = {
            "enter": lambda t: enter(t),
            "stagger": lambda t: scene("p").stagger_in(t, QUICK).play()["ops"][0],
            "share": lambda t: scene("p").share("s", leave="#a", arrive=t, recipe=QUICK).play()["ops"][0],
            "set_attr": lambda t: {"op": "set_attr", "target": t, "attrs": {"title": "new"}},
            "set_text": lambda t: {"op": "set_text", "target": t, "text": "new"},
            "morph": lambda t: {"op": "morph", "target": t, "html": tag(t[1:], text="new")},
            "remove": lambda t: {"op": "remove", "target": t},
        }
        want = {
            "enter": ["enter", "", "old"],
            "stagger": ["enter", "", "old"],
            "share": ["share-arrive", "", "old"],
            "set_attr": ["", "new", "old"],
            "set_text": ["", "", "new"],
            "morph": ["", "", "new"],
        }
        seen = run({f"{op} {uid}": (bystander + tag(uid), [make("#" + uid)]) for op, make in ops.items() for uid in IDS})
        for name, after in seen.items():
            op, uid = name.split(" ", 1)
            with self.subTest(op=op, id=uid):
                self.assertEqual(after[1:], [[uid, *want[op]]] if op in want else [])
                if op != "share":
                    self.assertEqual(after[0], ["a", "", "", "old"])

    def test_other_selectors_stay_css(self) -> None:
        page = tag("cart", "open") + "<div id=list>" + tag("one", "tile") + tag("two", "tile") + "</div>" + tag("twice") + tag("twice")
        want = {
            "#cart.open": ["cart"],
            "#list > p": ["one", "two"],
            "#one,#two": ["one", "two"],
            ".tile": ["one", "two"],
            "#cart:first-child": ["cart"],
            "#twice": ["twice", "twice"],
            "#a\\.b": ["a.b"],
        }
        page += tag("a.b")
        seen = run({sel: (page, [{"op": "set_attr", "target": sel, "attrs": {"title": "new"}}]) for sel in want})
        self.assertEqual({sel: [p[0] for p in after if p[2] == "new"] for sel, after in seen.items()}, want)

    def test_the_exact_id_comes_before_css(self) -> None:
        seen = run({"both": (tag("cart", "open") + tag("cart.open"), [enter("#cart.open")])})
        self.assertEqual([p[1] for p in seen["both"]], ["", "enter"])

    def test_a_target_that_is_no_selector_stops_nothing(self) -> None:
        wrong = ["#1y", "p[", "#", "::", "#[x"]
        seen = run({sel: (tag("one") + tag("two"), [enter("#one", sel, "#two"), {"op": "remove", "target": sel}, enter("#one")]) for sel in wrong})
        self.assertEqual(seen, {sel: [["one", "enter", "", "old"], ["two", "enter", "", "old"]] for sel in wrong})


if __name__ == "__main__":
    unittest.main()