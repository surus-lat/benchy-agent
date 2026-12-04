import unittest

from benchy_analysis import brief

FULL = {
    "ok": True,
    "ranking": ["m1"],
    "models": [{"model": "m1", "score": 0.5}],
    "questions": [
        {"index": 0, "num": "01", "question": "¿" + "x" * 300 + "?", "expert_answer": "a: larga", "group": "G", "papers": [], "mean": 0.5,
         "models": {"m1": {"score": 0.5, "status": "ok", "answer": "z" * 600, "missed": [{"criterion": "c", "justification": "j"}], "error": None}}},
        {"index": 1, "num": "02", "question": "¿Otra?", "expert_answer": "b", "group": "G", "papers": [], "mean": None, "models": {}},
    ],
}


class BriefTest(unittest.TestCase):
    def test_the_overview_has_one_short_line_per_question_and_no_answers(self):
        out = brief(FULL)
        self.assertEqual(out["ranking"], ["m1"])
        self.assertEqual([q["num"] for q in out["questions"]], ["01", "02"])
        self.assertLessEqual(len(out["questions"][0]["question"]), 141)
        self.assertEqual(out["questions"][0]["scores"], {"m1": 0.5})
        for q in out["questions"]:
            self.assertNotIn("expert_answer", q)
            self.assertNotIn("models", q)
        self.assertLess(len(str(out)), len(str(FULL)))

    def test_one_question_comes_whole(self):
        out = brief(FULL, 0)
        self.assertEqual(out["question"]["models"]["m1"]["answer"], "z" * 600)
        self.assertEqual(out["question"]["models"]["m1"]["missed"][0]["criterion"], "c")

    def test_a_question_out_of_range_says_which_are_valid(self):
        for bad in (2, -1):
            out = brief(FULL, bad)
            self.assertFalse(out["ok"])
            self.assertIn("0..1", out["error"]["message"])

    def test_an_error_passes_through(self):
        err = {"ok": False, "error": {"code": "X"}}
        self.assertEqual(brief(err), err)


if __name__ == "__main__":
    unittest.main()
