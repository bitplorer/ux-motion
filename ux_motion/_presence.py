"""Presence helpers — stamp stable ids the player can hold across morphs."""

from __future__ import annotations

import re
from html import escape
from typing import Iterable

# Up to the end of the first tag name, past text and what a browser reads as a
# comment. An unclosed comment runs to the end, so no part is read twice.
_TAG_NAME = re.compile(
    r"(?:<!--(?:-?>|.*?(?:--!?>|\Z))|<[!?/][^>]*|[^<]|<(?![a-zA-Z]))*+<[a-zA-Z][^\s/>]*",
    re.DOTALL,
)


def stamp(html: str, uid: str) -> str:
    """Inject data-uxm-id onto the first open tag."""
    start = _TAG_NAME.match(html)
    if start is None:
        return html
    i = start.end()
    return f'{html[:i]} data-uxm-id="{escape(uid, quote=True)}"{html[i:]}'


def region(uid: str, body: str = "", *, cls: str = "", tag: str = "div") -> str:
    """A presence host with a stable id. ``body`` is HTML and is not escaped: never pass a visitor's text."""
    safe_id = escape(uid, quote=True)
    safe_cls = escape(cls, quote=True) if cls else ""
    class_attr = f' class="{safe_cls}"' if safe_cls else ""
    return f'<{tag} data-uxm-id="{safe_id}"{class_attr}>{body}</{tag}>'


class Presence:
    """Server-side presence map for tests and multi-hop scores."""

    def __init__(self) -> None:
        self._present: set[str] = set()

    def mark(self, uid: str) -> None:
        self._present.add(uid)

    def drop(self, uid: str) -> None:
        self._present.discard(uid)

    def is_present(self, uid: str) -> bool:
        return uid in self._present

    def clear(self) -> None:
        self._present.clear()

    def all(self) -> Iterable[str]:
        return sorted(self._present)
