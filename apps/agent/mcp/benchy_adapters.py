from benchy import providers
from benchy.errors import BenchyError
from llm_client import ProviderProfile

# What Bedrock says when a model fixes its own sampling: Claude Opus/Sonnet/Haiku 4.7+
# ("`temperature` is deprecated for this model"), the GPT-5.6/6.x family ("Unsupported
# value: 'temperature' does not support 0"), Ergo ("accepts 'temperature' only with the
# value 1"). A benchmark pins temperature 0 for reproducibility; a model that refuses it
# is asked without, which is the only way to run it.
_NO_TEMPERATURE = ("deprecated", "unsupported", "does not support", "only with the value", "not supported")


def for_system(ir, *args, **kwargs):
    adapter = providers.for_system(ir, *args, **kwargs)
    _route(adapter, ir["ai-system"])
    return adapter


def for_grader(ir, *args, **kwargs):
    adapter = providers.for_grader(ir, *args, **kwargs)
    _route(adapter, ir["scoring"]["grader"])
    return adapter


def _route(adapter, system):
    if system["provider"] == "bedrock" and system["model"].startswith("global.openai."):
        adapter.profile = ProviderProfile.OPENAI
    _without_refused_temperature(adapter)


def refuses_temperature(exc: BenchyError) -> bool:
    text = str(exc.message).lower()
    return exc.code == "provider_error" and "temperature" in text and any(m in text for m in _NO_TEMPERATURE)


def _without_refused_temperature(adapter):
    """A 400 that names `temperature` is answered once without it, and the adapter
    remembers: the next rows go straight without. Any other error is untouched."""
    ask = adapter._ask

    async def _ask(messages):
        try:
            return await ask(messages)
        except BenchyError as exc:
            if adapter.temperature is None or not refuses_temperature(exc):
                raise
            adapter.temperature = None
            return await ask(messages)

    adapter._ask = _ask
