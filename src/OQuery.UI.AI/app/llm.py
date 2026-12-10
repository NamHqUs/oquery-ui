from langchain_core.language_models import BaseChatModel

from app.settings import Settings


def build_chat_model(settings: Settings) -> BaseChatModel:
    if settings.provider == "ollama":
        from langchain_ollama import ChatOllama

        return ChatOllama(model=settings.model, base_url=settings.base_url, temperature=settings.temperature)

    from langchain_openai import ChatOpenAI

    return ChatOpenAI(
        model=settings.model,
        base_url=settings.base_url or None,
        api_key=settings.api_key,
        temperature=settings.temperature,
    )
