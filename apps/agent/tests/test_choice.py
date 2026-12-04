import json
import tempfile
import unittest
from pathlib import Path

from benchy_choice import INSTRUCTION, key_of, letter_rows, letter_snapshot, route_fields, with_instruction

IR = {"scoring": {"dimensions": [{"path": ["answer"], "metric": "rubric", "route": [{"field": "options", "metric": "casefold_strip"}]}]}}
OPEN = {"scoring": {"dimensions": [{"path": ["answer"], "metric": "rubric"}]}}
OPTIONS = {"a": "Un mallín", "b": "Una estepa", "c": "Un bosque", "d": "Una turbera"}


def row(question, answer, options=None):
    inputs = {"question": question} | ({"options": options} if options else {})
    return json.dumps({"input": inputs, "expected": {"answer": answer}}, ensure_ascii=False)


class LetterTest(unittest.TestCase):
    def test_the_option_text_becomes_its_letter(self):
        self.assertEqual(key_of(OPTIONS, "Una estepa"), "b")
        self.assertEqual(key_of(OPTIONS, "  UNA ESTEPA "), "b")
        self.assertEqual(key_of({"a": "Árbol", "b": "Roca"}, "arbol"), "a")

    def test_no_letter_when_nothing_or_several_options_match(self):
        self.assertIsNone(key_of(OPTIONS, "Otra cosa"))
        self.assertIsNone(key_of({"a": "Igual", "b": "igual"}, "Igual"))
        self.assertIsNone(key_of(None, "x"))

    def test_only_multiple_choice_rows_change(self):
        lines = [row("¿Abierta?", "Texto largo"), row("¿Cuál?", "Una estepa", OPTIONS), ""]
        out = letter_rows(lines, {"options"})
        self.assertEqual(json.loads(out[0])["expected"]["answer"], "Texto largo")
        self.assertEqual(json.loads(out[1])["expected"]["answer"], "b")
        self.assertEqual(out[2], "")

    def test_a_row_whose_key_matches_no_option_is_left_as_is(self):
        out = letter_rows([row("¿Cuál?", "Ninguna", OPTIONS)], {"options"})
        self.assertEqual(json.loads(out[0])["expected"]["answer"], "Ninguna")

    def test_the_run_copy_changes_and_an_open_exam_is_untouched(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "exam.jsonl"
            text = row("¿Cuál?", "Una estepa", OPTIONS) + "\n" + row("¿Abierta?", "Texto") + "\n"
            path.write_text(text, encoding="utf-8")
            letter_snapshot(path, OPEN)
            self.assertEqual(path.read_text(encoding="utf-8"), text)
            letter_snapshot(path, IR)
            first, second = path.read_text(encoding="utf-8").split("\n")[:2]
            self.assertEqual(json.loads(first)["expected"]["answer"], "b")
            self.assertEqual(json.loads(second)["expected"]["answer"], "Texto")
            self.assertTrue(path.read_text(encoding="utf-8").endswith("\n"))

    def test_the_model_is_told_to_answer_with_the_letter_only_in_a_routed_exam(self):
        class Fake:
            prompt = "Answer with a JSON object."

        a, b = Fake(), Fake()
        with_instruction(a, IR)
        with_instruction(a, IR)
        with_instruction(b, OPEN)
        self.assertEqual(a.prompt.count(INSTRUCTION), 1)
        self.assertEqual(b.prompt, "Answer with a JSON object.")
        self.assertEqual(route_fields(IR), {"options"})
        self.assertEqual(route_fields(OPEN), set())


if __name__ == "__main__":
    unittest.main()
