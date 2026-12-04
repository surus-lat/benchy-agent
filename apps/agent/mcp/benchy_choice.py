"""Multiple choice is scored by letter.

The exam keeps `expected.answer` as the exact text of the correct option (that is what
the editor writes and what the researcher reads). The engine compares the model's
`answer` with that text, but a model asked a multiple-choice question answers with the
letter ("b"), so every such row scored 0 however right the model was. An evaluation now
runs on a copy of the exam where the key is the letter, and asks the model for only
that. The exam itself is never rewritten.
"""

from __future__ import annotations

import json
import unicodedata
from pathlib import Path

INSTRUCTION = (
    " When the input has `options`, it is a multiple-choice question: put only the letter"
    " of the correct option (a, b, c or d) in `answer`, with no other text."
)


def route_fields(ir: dict) -> set[str]:
    """The input fields a dimension routes to its own metric (`options` in a mixed exam)."""
    return {
        entry["field"]
        for dimension in (ir.get("scoring") or {}).get("dimensions") or []
        for entry in dimension.get("route") or []
    }


def _fold(text: object) -> str:
    folded = unicodedata.normalize("NFKD", str(text)).strip().casefold()
    return "".join(ch for ch in folded if not unicodedata.combining(ch))


def key_of(options: object, answer: object) -> str | None:
    """The letter of the option whose text is the answer; None if none (or several) match."""
    if not isinstance(options, dict):
        return None
    hits = [str(k) for k, v in options.items() if _fold(v) == _fold(answer)]
    return hits[0] if len(hits) == 1 else None


def letter_rows(lines: list[str], fields: set[str]) -> list[str]:
    """The exam rows with the correct answer of each multiple-choice row as its letter."""
    out = []
    for line in lines:
        if not line.strip():
            out.append(line)
            continue
        try:
            row = json.loads(line)
        except ValueError:
            out.append(line)
            continue
        inputs, expected = row.get("input"), row.get("expected")
        if isinstance(inputs, dict) and isinstance(expected, dict) and "answer" in expected:
            for field in fields:
                letter = key_of(inputs.get(field), expected["answer"])
                if letter:
                    row["expected"] = {**expected, "answer": letter}
                    line = json.dumps(row, ensure_ascii=False)
                    break
        out.append(line)
    return out


def letter_snapshot(path: Path, ir: dict) -> None:
    """Rewrite the run's private copy of the exam in place. No-op without routed rows."""
    fields = route_fields(ir)
    if not fields:
        return
    lines = path.read_text(encoding="utf-8").split("\n")
    path.write_text("\n".join(letter_rows(lines, fields)), encoding="utf-8")


def with_instruction(adapter, ir: dict) -> None:
    if route_fields(ir) and INSTRUCTION not in adapter.prompt:
        adapter.prompt += INSTRUCTION
