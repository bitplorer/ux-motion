# Contributing

**First-time:** [START_HERE.md](START_HERE.md). **Map:** [docs/INDEX.md](docs/INDEX.md). **Agent contract:** [AGENTS.md](AGENTS.md).

## Setup

Python **≥ 3.14**. Layout: top-level `ux_motion/` (not `src/`).

```bash
pip install -e .
PYTHONPATH=. python -c "from ux_motion import scene, fade; print(scene('x').enter('#a', fade.enter()).plan()['id'])"
```

## Quality gate

```bash
PYTHONPATH=. python -m unittest discover -s tests -v
```

Without ux-dom, the tests that render through it skip. CI fails on any skip, so
run them too: `pip install -e ".[ux-dom]"`.

Runnable sample: `PYTHONPATH=. python examples/minimal.py`.

## Bumping ux-dom

The pin is the `ux-dom` extra in `pyproject.toml`, always a full commit SHA. When
ux-dom changes something ux-motion uses (a render hook signature, for example),
bump the pin in the same PR that adapts the code.

## Laws

See [AGENTS.md](AGENTS.md) and [docs/06-DESIGN-DECISIONS.md](docs/06-DESIGN-DECISIONS.md).

- Public imports from `ux_motion` only (`__all__` in `ux_motion/__init__.py`).
- IR v1 is additive. Never reuse keys. New major = new plan `v`.
- `MotionChannel` changes require reading [docs/14-CHANNEL-COMPOSITOR.md](docs/14-CHANNEL-COMPOSITOR.md).
- XOR with morph stays enforced. Do not teach Channel `transition.*`.
- This layer does not own product behavior or DOM construction.
- Soft 1–3 KEEP. Gestures are Channel Intent / Behavior `@action`.
  Leftover teaching: [OWNERSHIP.md](OWNERSHIP.md).

## Docs

| File | May contain | Must not contain |
|------|-------------|------------------|
| `README.md` | Gate | Full API laundry list as primary form |
| `START_HERE.md` | 5-minute first success | Exhaustive IR field list |
| `docs/00`–`14` | Numbered systematic set | Duplicate the gate |
| `docs/guides/` | How-to slot (points at numbered sources) | A second copy of 00–14 |
| `docs/reference/` | Reference slot (points at numbered sources) | A second copy of 00–14 |
| `docs/internals/` | Explanation + C4 | Step lists as primary form |
| `docs/examples/` | Example slot | Law |
| `docs/adr/` | ADR slot (points at 06 / 14 / 13) | Mixed how-to |
| `docs/INDEX.md` | Audience + Diátaxis routing | Empty new folder trees |

Keep the numbered docs. Assign mode in INDEX; do not un-number them.
Phase 2 folders are slots that **point at** 00–14, not replacements.

## Pull requests

- Feature branches. Never commit directly to `main`. Never force-push `main`.
- IR field additions need `docs/02-IR-SPEC.md` + tests in the same PR.
- Player JS and Python facade versions stay aligned (`1.3.0` as of this HEAD).
