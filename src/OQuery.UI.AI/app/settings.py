from dataclasses import dataclass
from pathlib import Path
import os

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_VALIDATOR_DLL = REPO_ROOT / "tools" / "oquery-training" / "bin" / "Release" / "net10.0" / "OQuery.Training.dll"
DEFAULT_EXAMPLES_PATH = REPO_ROOT / "tools" / "oquery-training" / "data" / "training-adventureworks.jsonl"
DEFAULT_DATA_STORAGE_PATH = REPO_ROOT / "oquery" / "data-storage"


@dataclass(frozen=True)
class Settings:
    provider: str
    model: str
    base_url: str
    api_key: str
    temperature: float
    cors_origins: tuple[str, ...]
    repair_attempts: int = 4
    narrow_top_k: int = 6
    embed_model: str = "nomic-embed-text"
    example_count: int = 3
    mcp_enabled: bool = False
    dotnet_command: str = "dotnet"
    validator_dll: str = str(DEFAULT_VALIDATOR_DLL)
    examples_path: str = str(DEFAULT_EXAMPLES_PATH)
    data_storage_path: str = str(DEFAULT_DATA_STORAGE_PATH)


DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11435"
DEFAULT_OLLAMA_MODEL = "qwen2.5-coder:14b"


def _flag(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


def load_settings(env: dict[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env
    provider = source.get("AI_LLM_PROVIDER", "ollama").strip().lower()
    if provider not in {"ollama", "openai"}:
        raise ValueError(f"AI_LLM_PROVIDER must be 'ollama' or 'openai', got '{provider}'.")

    api_key = source.get("AI_LLM_API_KEY", "").strip()
    if provider == "openai" and not api_key:
        raise ValueError("AI_LLM_API_KEY is required when AI_LLM_PROVIDER is 'openai'.")

    origins = source.get("AI_CORS_ORIGINS", "http://localhost:4173")
    return Settings(
        provider=provider,
        model=source.get("AI_LLM_MODEL", DEFAULT_OLLAMA_MODEL).strip(),
        base_url=source.get("AI_LLM_BASE_URL", DEFAULT_OLLAMA_BASE_URL).strip(),
        api_key=api_key,
        temperature=float(source.get("AI_LLM_TEMPERATURE", "0.1")),
        cors_origins=tuple(origin.strip() for origin in origins.split(",") if origin.strip()),
        repair_attempts=int(source.get("AI_REPAIR_ATTEMPTS", "4")),
        narrow_top_k=int(source.get("AI_NARROW_TOP_K", "6")),
        embed_model=source.get("AI_EMBED_MODEL", "nomic-embed-text").strip(),
        example_count=int(source.get("AI_EXAMPLE_COUNT", "3")),
        mcp_enabled=_flag(source.get("AI_MCP_ENABLED", "false")),
        dotnet_command=source.get("AI_DOTNET_COMMAND", "dotnet").strip(),
        validator_dll=source.get("AI_VALIDATOR_DLL", str(DEFAULT_VALIDATOR_DLL)).strip(),
        examples_path=source.get("AI_EXAMPLES_PATH", str(DEFAULT_EXAMPLES_PATH)).strip(),
        data_storage_path=source.get("AI_DATA_STORAGE_PATH", str(DEFAULT_DATA_STORAGE_PATH)).strip(),
    )
