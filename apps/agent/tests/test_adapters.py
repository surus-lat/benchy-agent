import unittest

from benchy.errors import BenchyError
from benchy_adapters import _without_refused_temperature, refuses_temperature


def refusal(text):
    return BenchyError("runtime", "provider_error", f"400: {text}")


class Fake:
    def __init__(self, replies, temperature=0):
        self.replies, self.temperature, self.sent = list(replies), temperature, []

    async def _ask(self, messages):
        self.sent.append(self.temperature)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


class RefusedTemperatureTest(unittest.IsolatedAsyncioTestCase):
    def test_the_three_refusals_bedrock_sends_are_recognised(self):
        for text in (
            "The model returned the following errors: `temperature` is deprecated for this model.",
            "Unsupported value: 'temperature' does not support 0 with this model.",
            "Invalid value: 0. This model accepts 'temperature' only with the value 1.",
        ):
            self.assertTrue(refuses_temperature(refusal(text)), text)

    def test_other_errors_are_not_mistaken_for_it(self):
        self.assertFalse(refuses_temperature(refusal("Throttling: too many requests")))
        self.assertFalse(refuses_temperature(BenchyError("runtime", "provider_error", "the model hit its token limit")))
        self.assertFalse(refuses_temperature(BenchyError("runtime", "adapter_error", "400: temperature is deprecated")))

    async def test_a_refusal_is_retried_once_without_temperature_and_remembered(self):
        fake = Fake([refusal("`temperature` is deprecated for this model."), "uno", "dos"])
        _without_refused_temperature(fake)
        self.assertEqual(await fake._ask([]), "uno")
        self.assertEqual(await fake._ask([]), "dos")
        self.assertEqual(fake.sent, [0, None, None])

    async def test_another_error_goes_up_untouched(self):
        fake = Fake([refusal("Throttling")])
        _without_refused_temperature(fake)
        with self.assertRaises(BenchyError):
            await fake._ask([])
        self.assertEqual(fake.sent, [0])

    async def test_a_refusal_without_a_temperature_to_drop_is_not_retried(self):
        fake = Fake([refusal("`temperature` is deprecated for this model.")], temperature=None)
        _without_refused_temperature(fake)
        with self.assertRaises(BenchyError):
            await fake._ask([])
        self.assertEqual(fake.sent, [None])


if __name__ == "__main__":
    unittest.main()
