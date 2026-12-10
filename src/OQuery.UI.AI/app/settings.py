from dataclasses import dataclass
import os


@dataclass(frozen=True)
class Settings:
    provider: str
    model: str
    base_url: str
    api_key: str
    temperature: float
    cors_origins: tuple[str, ...]


DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11435"


def load_settings(env: dict[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env
    provider = source.get("AI_LLM_PROVIDER", "ollama").strip().lower()
    if provider not in {"ollama", "openai"}:
        raise ValueError(f"AI_LLM_PROVIDER must be 'ollama' or 'openai', got '{provider}'.")

    api_key = source.get("AI_LLM_API_KEY", "").strip()
    if provider == "openai" and not api_key:
        raise ValueError("AI_LLM_API_KEY is required when AI_LLM_PROVIDER is 'openai'.")

    origins = source.get("AI_CORS_ORIGINS", "http://localhost:5173")
    return Settings(
        provider=provider,
        model=source.get("AI_LLM_MODEL", "llama3.1").strip(),
        base_url=source.get("AI_LLM_BASE_URL", DEFAULT_OLLAMA_BASE_URL).strip(),
        api_key=api_key,
        temperature=float(source.get("AI_LLM_TEMPERATURE", "0.1")),
        cors_origins=tuple(origin.strip() for origin in origins.split(",") if origin.strip()),
    )
