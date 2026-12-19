import json
import logging
import re
from dataclasses import dataclass
from typing import TypeVar

import httpx
from pydantic import BaseModel

from app.config import settings

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)


@dataclass
class ProviderEndpoint:
    name: str
    base_url: str
    api_key: str
    model: str
    extra_headers: dict[str, str]


def discover_free_providers() -> list[ProviderEndpoint]:
    """Discover all server-configured free AI endpoints without exposing keys to users."""
    candidates: list[ProviderEndpoint] = []

    if settings.custom_api_key and settings.custom_base_url and settings.custom_model:
        candidates.append(
            ProviderEndpoint(
                name=settings.ai_provider or "custom-free-ai",
                base_url=settings.custom_base_url.rstrip("/"),
                api_key=settings.custom_api_key,
                model=settings.custom_model,
                extra_headers={},
            )
        )

    if settings.groq_api_key:
        candidates.append(
            ProviderEndpoint(
                name="groq",
                base_url="https://api.groq.com/openai/v1",
                api_key=settings.groq_api_key,
                model=settings.groq_model,
                extra_headers={},
            )
        )

    if settings.openrouter_api_key:
        candidates.append(
            ProviderEndpoint(
                name="openrouter",
                base_url="https://openrouter.ai/api/v1",
                api_key=settings.openrouter_api_key,
                model=settings.openrouter_model,
                extra_headers={
                    "HTTP-Referer": "https://notefinder.vercel.app",
                    "X-Title": "NoteFinder",
                },
            )
        )

    if settings.gemini_api_key:
        candidates.append(
            ProviderEndpoint(
                name="gemini",
                base_url="https://generativelanguage.googleapis.com/v1beta/openai",
                api_key=settings.gemini_api_key,
                model=settings.gemini_model,
                extra_headers={},
            )
        )

    if settings.hf_token:
        candidates.append(
            ProviderEndpoint(
                name="huggingface",
                base_url="https://router.huggingface.co/v1",
                api_key=settings.hf_token,
                model=settings.hf_model,
                extra_headers={},
            )
        )

    preferred = settings.ai_provider
    if preferred:
        candidates.sort(key=lambda c: 0 if c.name == preferred else 1)

    return candidates


def _strip_json_fences(text: str) -> str:
    cleaned = text.strip()
    m = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, re.DOTALL | re.IGNORECASE)
    if m:
        return m.group(1).strip()
    return cleaned


class FreeAIClient:
    """Stateless OpenAI-compatible REST client supporting any free AI provider with fallback."""

    def __init__(self, endpoints: list[ProviderEndpoint] | None = None):
        self.endpoints = endpoints if endpoints is not None else discover_free_providers()
        self.active_provider = self.endpoints[0].name if self.endpoints else "built-in"
        self.active_model = self.endpoints[0].model if self.endpoints else "bm25-lexical-v1"

    @property
    def has_cloud_ai(self) -> bool:
        return len(self.endpoints) > 0

    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_schema: type[T],
        temperature: float = 0.1,
    ) -> T | None:
        """Call configured free AI providers in order; return None if unavailable/rate-limited."""
        if not self.endpoints:
            return None

        schema_json = json.dumps(response_schema.model_json_schema(), indent=2)
        augmented_system = (
            f"{system_prompt}\n\n"
            f"Return ONLY valid JSON (no markdown fences) matching this JSON Schema:\n{schema_json}"
        )

        async with httpx.AsyncClient(timeout=28.0) as client:
            for ep in self.endpoints:
                url = f"{ep.base_url}/chat/completions"
                headers = {
                    "Authorization": f"Bearer {ep.api_key}",
                    "Content-Type": "application/json",
                    **ep.extra_headers,
                }
                payload = {
                    "model": ep.model,
                    "messages": [
                        {"role": "system", "content": augmented_system},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                    "response_format": {"type": "json_object"},
                }

                try:
                    resp = await client.post(url, headers=headers, json=payload)
                    if resp.status_code == 400 and "response_format" in resp.text:
                        payload.pop("response_format", None)
                        resp = await client.post(url, headers=headers, json=payload)
                    resp.raise_for_status()
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"] or ""
                    parsed = response_schema.model_validate_json(_strip_json_fences(content))
                    self.active_provider = ep.name
                    self.active_model = ep.model
                    return parsed
                except Exception as exc:
                    logger.warning("Free AI provider '%s' failed (%s); trying fallback.", ep.name, exc)
                    continue

        return None
