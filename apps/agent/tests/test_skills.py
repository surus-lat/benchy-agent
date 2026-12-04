"""Las skills del agente: núcleo corto + referencias que existen y se abren.

Cada skill pesa en cada paso del turno desde que se carga, así que cuidamos dos cosas:
que ninguna referencia anunciada falte, y que el núcleo no vuelva a engordar sin que alguien lo decida.
"""
import re
import unittest
from pathlib import Path

SKILLS = Path(__file__).resolve().parent.parent / "skills"
SOUL = Path(__file__).resolve().parent.parent / "SOUL.md"

# Tope del núcleo (caracteres). Subirlo es una decisión: cada carácter viaja en cada paso del turno.
CORE_LIMIT = {
    "benchy-author-benchmark": 9_000,
    "benchy-cultural-benchmark-design": 5_500,
    "benchy-evaluation-criteria": 9_000,
    "benchy-report-findings": 7_000,
    "benchy-run-benchmark": 4_500,
}


class SkillsTest(unittest.TestCase):
    def test_every_core_skill_has_a_budget_and_stays_in_it(self):
        found = {p.parent.name for p in SKILLS.glob("*/SKILL.md")}
        self.assertEqual(found, set(CORE_LIMIT), "una skill nueva necesita su tope")
        for name, limit in CORE_LIMIT.items():
            size = len((SKILLS / name / "SKILL.md").read_text())
            self.assertLessEqual(size, limit, f"{name}: {size} > {limit}; mové detalle a references/")

    def test_every_announced_reference_exists_and_every_reference_is_announced(self):
        for skill in SKILLS.glob("*/SKILL.md"):
            text = skill.read_text()
            announced = set(re.findall(r"`references/([\w.-]+\.md)`", text))
            on_disk = {p.name for p in (skill.parent / "references").glob("*.md")} if (skill.parent / "references").is_dir() else set()
            self.assertEqual(announced, on_disk, skill.parent.name)

    def test_a_reference_says_when_to_read_it(self):
        for skill in SKILLS.glob("*/SKILL.md"):
            for line in skill.read_text().split("\n"):
                if line.startswith("- `references/"):
                    self.assertIn("read it when:", line)

    def test_the_soul_routes_to_every_skill(self):
        soul = SOUL.read_text()
        for name in CORE_LIMIT:
            self.assertIn(f"`{name}`", soul)

    def test_a_skill_that_sends_to_a_reference_does_not_point_at_a_section_that_moved(self):
        for ref in SKILLS.glob("*/references/*.md"):
            self.assertNotRegex(ref.read_text(), r"(item acceptance list|anti-pattern detectors) (above|below)", ref.name)


if __name__ == "__main__":
    unittest.main()
