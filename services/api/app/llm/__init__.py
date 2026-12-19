"""Optional, closed-vocabulary routing. No raw user text or exact values leave the API."""

import json
import os
import time
from collections import Counter, OrderedDict

import httpx
from pydantic import BaseModel, ConfigDict

PROVIDERS = {
    "groq": "https://api.groq.com/openai/v1/chat/completions",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    "openrouter": "https://openrouter.ai/api/v1/chat/completions",
}
metrics = Counter()
cache = OrderedDict()
buckets = {}


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    choice: str


def available(provider):
    now = time.monotonic()
    tokens, last = buckets.get(provider, (3, now))
    tokens = min(3, tokens + (now - last) / 10)
    if tokens < 1:
        return False
    buckets[provider] = (tokens - 1, now)
    return True


async def choose(task, lang, labels, context, budget):
    key = json.dumps([task, lang, labels, context], sort_keys=True)
    if key in cache:
        metrics["cache_hit"] += 1
        return cache[key], 0
    calls = 0
    chain = os.getenv(task.upper() + "_CHAIN", "groq,gemini,openrouter")
    for provider in chain.split(","):
        token = os.getenv(provider.upper() + "_API_KEY")
        model = os.getenv(provider.upper() + "_MODEL")
        if not token or not model or provider not in PROVIDERS:
            continue
        for _ in range(2):
            if calls >= budget or not available(provider):
                break
            calls += 1
            metrics[provider + "_calls"] += 1
            try:
                async with httpx.AsyncClient(timeout=5) as client:
                    response = await client.post(
                        PROVIDERS[provider],
                        headers={"Authorization": "Bearer " + token},
                        json={
                            "model": model,
                            "temperature": 0,
                            "max_tokens": 80,
                            "messages": [
                                {
                                    "role": "system",
                                    "content": 'Select the most relevant supplied option for this task. Never determine eligibility. Return only JSON {"choice":"option id"}.',
                                },
                                {"role": "user", "content": key},
                            ],
                        },
                    )
                if response.status_code == 429:
                    metrics[provider + "_429"] += 1
                    break
                response.raise_for_status()
                result = Choice.model_validate_json(
                    response.json()["choices"][0]["message"]["content"]
                ).choice
                if result not in labels:
                    continue
                cache[key] = result
                if len(cache) > 512:
                    cache.popitem(last=False)
                return result, calls
            except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
                metrics[provider + "_error"] += 1
    metrics["fallback"] += 1
    return None, calls
