"""Reference player — the decades contract.

The web player must produce the same start/end order for a given plan.
Time is discrete milliseconds. Nested groups are never flattened.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable, Mapping

from ux_motion._ir import (
    KIND_BIND,
    KIND_CUE,
    KIND_GROUP,
    KIND_LEAVE,
    KIND_MOVE,
    KIND_PHASE,
    KIND_SCORE,
    KIND_SHARE,
    KIND_STAGGER,
    KIND_TRACK,
    validate_plan,
)


@dataclass(frozen=True)
class Event:
    t: int
    event: str
    target: str
    role: str
    name: str = ""


@dataclass(frozen=True)
class ScrubFrame:
    """Logical tape position for a bind plan. Progress is clamped 0..1."""

    progress: float
    t: int
    span: int
    started: tuple[Event, ...]
    ended: tuple[Event, ...]
    active: tuple[Event, ...]


WAIT_BAGS = ("exits", "stays", "enters", "nested")
WAIT_CLOCKS = ("exit_end", "stay_end", "enter_t")


@dataclass(frozen=True)
class WaitBags:
    """Direct-sibling partition under wait. Nested nodes are not flattened."""

    exits: tuple[Mapping[str, Any], ...]
    stays: tuple[Mapping[str, Any], ...]
    enters: tuple[Mapping[str, Any], ...]
    nested: tuple[Mapping[str, Any], ...]


@dataclass(frozen=True)
class WaitClock:
    """Wait orchestration clocks. ``enter_t`` is when direct enters start."""

    bags: WaitBags
    t0: int
    exit_end: int
    stay_end: int
    enter_t: int
    end: int


def _emit_track(node: Mapping[str, Any], t0: int, events: list[Event], counts: Mapping[str, int]) -> int:
    kind = node["kind"]
    role = str(node.get("role") or "enter")
    recipe = node.get("recipe") or {}
    name = str(node.get("name") or recipe.get("name") or "")
    if kind == KIND_STAGGER:
        sel = str(node["selector"])
        n = int(counts.get(sel, 3))
        raw_gap = node.get("gap_ms")
        gap = 40 if raw_gap is None else int(raw_gap)
        end = t0
        for i in range(n):
            start = t0 + int(recipe.get("delay") or 0) + i * gap
            finish = start + int(recipe.get("duration") or 0)
            tgt = f"{sel}[{i}]"
            events.append(Event(start, "start", tgt, role, name))
            events.append(Event(finish, "end", tgt, role, name))
            end = max(end, finish)
        return end
    if kind == KIND_SHARE:
        # 0 is a real duration (instant). Default 320 only when unset.
        raw_duration = recipe.get("duration")
        duration = (320 if raw_duration is None else int(raw_duration)) + int(recipe.get("delay") or 0)
        leave = str(node["leave"])
        arrive = str(node["arrive"])
        sid = str(node["id"])
        events.append(Event(t0, "start", leave, "share-leave", sid))
        events.append(Event(t0, "start", arrive, "share-arrive", sid))
        events.append(Event(t0 + duration, "end", leave, "share-leave", sid))
        events.append(Event(t0 + duration, "end", arrive, "share-arrive", sid))
        return t0 + duration
    if kind in {KIND_MOVE, KIND_LEAVE}:
        role = kind
    tgt = str(node.get("target") or node.get("selector") or "")
    start = t0 + int(recipe.get("delay") or 0)
    finish = start + int(recipe.get("duration") or 0)
    events.append(Event(start, "start", tgt, role, name))
    events.append(Event(finish, "end", tgt, role, name))
    return finish


def _play_node(node: Mapping[str, Any], t0: int, events: list[Event], counts: Mapping[str, int]) -> int:
    kind = node.get("kind")
    if kind in {KIND_TRACK, KIND_STAGGER, KIND_SHARE, KIND_MOVE, KIND_LEAVE}:
        return _emit_track(node, t0, events, counts)
    if kind == KIND_GROUP:
        return _play_phase(
            {
                "kind": KIND_PHASE,
                "mode": node.get("mode") or "wait",
                "stagger_ms": 0,
                "children": node.get("tracks") or [],
            },
            t0,
            events,
            counts,
        )
    if kind == KIND_PHASE:
        return _play_phase(node, t0, events, counts)
    if kind in {KIND_BIND, KIND_SCORE, KIND_CUE}:
        child = node.get("child")
        if child is None:
            return t0
        # bind/score/cue wrap a child; schedule is the child's schedule from t0
        end = _play_node(child, t0, events, counts)
        label = str(node.get("id") or node.get("score") or node.get("target") or kind)
        events.append(Event(t0, "start", f"@{kind}:{label}", kind, label))
        events.append(Event(end, "end", f"@{kind}:{label}", kind, label))
        return end
    return t0


def partition_wait(children: Iterable[Mapping[str, Any]]) -> WaitBags:
    """Split wait siblings into frozen bags. Missing role is enter (IR default)."""
    exits: list[Mapping[str, Any]] = []
    stays: list[Mapping[str, Any]] = []
    enters: list[Mapping[str, Any]] = []
    nested: list[Mapping[str, Any]] = []
    for child in children:
        k = child.get("kind")
        if k in {KIND_TRACK, KIND_STAGGER}:
            role = child.get("role") or "enter"
            if role == "exit":
                exits.append(child)
            elif role == "enter":
                enters.append(child)
            else:
                stays.append(child)
        else:
            nested.append(child)
    return WaitBags(
        exits=tuple(exits),
        stays=tuple(stays),
        enters=tuple(enters),
        nested=tuple(nested),
    )


def _wait_run(
    kids: list[Mapping[str, Any]],
    t0: int,
    events: list[Event],
    counts: Mapping[str, int],
) -> WaitClock:
    bags = partition_wait(kids)
    exit_end = t0
    for child in bags.exits:
        exit_end = max(exit_end, _play_node(child, t0, events, counts))
    stay_end = exit_end
    for child in bags.stays:
        stay_end = max(stay_end, _play_node(child, exit_end, events, counts))
    nested_end = t0
    for child in bags.nested:
        nested_end = max(nested_end, _play_node(child, t0, events, counts))
    enter_t = stay_end if (bags.exits or bags.stays) else t0
    enter_end = enter_t
    for child in bags.enters:
        enter_end = max(enter_end, _play_node(child, enter_t, events, counts))
    return WaitClock(
        bags=bags,
        t0=t0,
        exit_end=exit_end,
        stay_end=stay_end,
        enter_t=enter_t,
        end=max(stay_end, nested_end, enter_end),
    )


def _play_wait(
    kids: list[Mapping[str, Any]],
    t0: int,
    events: list[Event],
    counts: Mapping[str, int],
) -> int:
    return _wait_run(kids, t0, events, counts).end


def _unwrap_schedule(node: Mapping[str, Any]) -> Mapping[str, Any]:
    kind = node.get("kind")
    if kind in {KIND_BIND, KIND_SCORE, KIND_CUE}:
        child = node.get("child")
        if child is not None:
            return _unwrap_schedule(child)
    return node


def _wait_siblings(node: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    root = _unwrap_schedule(node)
    kind = root.get("kind")
    if kind == KIND_GROUP:
        return list(root.get("tracks") or [])
    if kind == KIND_PHASE:
        return list(root.get("children") or [])
    return [root]


def wait_clocks(
    plan: Mapping[str, Any],
    *,
    t0: int = 0,
    counts: Mapping[str, int] | None = None,
) -> WaitClock:
    """Wait bags + clocks for a plan. ``enter_t`` matches interpret enter starts."""
    frozen = validate_plan(plan)
    return _wait_run(_wait_siblings(frozen["root"]), t0, [], counts or {})


def _play_phase(phase: Mapping[str, Any], t0: int, events: list[Event], counts: Mapping[str, int]) -> int:
    kids = list(phase.get("children") or [])
    mode = phase.get("mode") or "parallel"
    stagger_ms = int(phase.get("stagger_ms") or 0)
    if not kids:
        return t0
    if mode == "sequence":
        t = t0
        for i, child in enumerate(kids):
            start = t
            if i and stagger_ms:
                start = t + stagger_ms
            t = _play_node(child, start, events, counts)
        return t
    if mode == "wait":
        return _play_wait(kids, t0, events, counts)
    end = t0
    for i, child in enumerate(kids):
        start = t0 + i * stagger_ms
        end = max(end, _play_node(child, start, events, counts))
    return end


def interpret(
    plan: Mapping[str, Any],
    *,
    counts: Mapping[str, int] | None = None,
) -> list[Event]:
    """Deterministic start/end schedule. Sorted by (t, event, target)."""
    frozen = validate_plan(plan)
    events: list[Event] = []
    _play_node(frozen["root"], 0, events, counts or {})
    events.sort(key=lambda e: (e.t, 0 if e.event == "start" else 1, e.target, e.role))
    return events


def span_ms(plan: Mapping[str, Any], *, counts: Mapping[str, int] | None = None) -> int:
    ev = interpret(plan, counts=counts)
    return max((e.t for e in ev), default=0)


def scrub(
    plan: Mapping[str, Any],
    progress: float,
    *,
    counts: Mapping[str, int] | None = None,
) -> ScrubFrame:
    """Seek a plan's logical tape. ``progress`` is 0..1 (clamped).

    Soft 1 lock: ``bind`` input ``scroll`` is this tape, not wall-clock play.
    ``t = round(progress * span_ms)``. Same Event set as ``interpret``.
    """
    ev = interpret(plan, counts=counts)
    span = max((e.t for e in ev), default=0)
    raw = float(progress)
    p = 0.0 if raw < 0.0 else 1.0 if raw > 1.0 else raw
    t = int(round(p * span)) if span else 0
    started = tuple(e for e in ev if e.event == "start" and e.t <= t)
    ended = tuple(e for e in ev if e.event == "end" and e.t <= t)
    ended_keys = {(e.target, e.role, e.name) for e in ended}
    active = tuple(e for e in started if (e.target, e.role, e.name) not in ended_keys)
    return ScrubFrame(progress=p, t=t, span=span, started=started, ended=ended, active=active)


def explain(plan: Mapping[str, Any], *, counts: Mapping[str, int] | None = None) -> str:
    """Human schedule. Same order as the reference player."""
    frozen = validate_plan(plan)
    lines = [
        f"plan {frozen['id']}  mode={frozen['root'].get('mode', frozen['root'].get('kind', ''))}  "
        f"interrupt={frozen['interrupt']}  engine={frozen['engine']}"
    ]
    for e in interpret(frozen, counts=counts):
        extra = f"  {e.name}" if e.name else ""
        lines.append(f"{e.t:>6}ms  {e.event:<5}  {e.role:<12}  {e.target}{extra}")
    return "\n".join(lines)


def frames(
    plan: Mapping[str, Any],
    *,
    width: int = 640,
    height: int = 120,
    counts: Mapping[str, int] | None = None,
) -> str:
    """Headless SVG schedule strip for CI / docs. No browser required."""
    frozen = validate_plan(plan)
    ev = interpret(frozen, counts=counts)
    total = max((e.t for e in ev), default=1) or 1
    pad = 24
    row_h = 18
    targets = []
    seen = set()
    for e in ev:
        if e.target not in seen:
            seen.add(e.target)
            targets.append(e.target)
    h = max(height, pad * 2 + len(targets) * row_h)
    bars = []
    colors = {
        "exit": "#e85d4c",
        "enter": "#3ecf8e",
        "stay": "#6b8afd",
        "layout": "#6b8afd",
        "share-leave": "#f0a030",
        "share-arrive": "#f0a030",
        "bind": "#a78bfa",
        "score": "#38bdf8",
        "cue": "#38bdf8",
        "stagger": "#3ecf8e",
    }
    for e in ev:
        if e.event != "start":
            continue
        end = next(
            (x.t for x in ev if x.event == "end" and x.target == e.target and x.role == e.role and x.t >= e.t),
            e.t + 1,
        )
        yi = targets.index(e.target)
        x1 = pad + (e.t / total) * (width - pad * 2)
        x2 = pad + (end / total) * (width - pad * 2)
        y = pad + yi * row_h
        fill = colors.get(e.role, "#888")
        bars.append(
            f'<rect x="{x1:.1f}" y="{y}" width="{max(x2 - x1, 2):.1f}" height="12" rx="2" fill="{fill}" opacity="0.85"/>'
        )
        bars.append(
            f'<text x="{x1:.1f}" y="{y - 2}" font-size="9" fill="#aaa" font-family="ui-monospace,monospace">{_xml(e.target)}</text>'
        )
    labels = [
        f'<text x="8" y="14" font-size="11" fill="#ccc" font-family="ui-monospace,monospace">plan { _xml(frozen["id"]) } · {total}ms</text>'
    ]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{h}" viewBox="0 0 {width} {h}">'
        f'<rect width="100%" height="100%" fill="#0f1419"/>'
        + "".join(labels)
        + "".join(bars)
        + "</svg>"
    )


def _xml(s: str) -> str:
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )
