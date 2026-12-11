"""Hybrid entity retrieval: lexical narrowing plus embedding top-N, with a lexical-only fallback."""

import hashlib
import logging
import math
import re

import httpx

from app.oquery_tools import narrow_entities

logger = logging.getLogger(__name__)

EMBED_PICK_COUNT = 3
_CAMEL_BOUNDARY = re.compile(r"(?<=[a-z])(?=[A-Z])")


def entity_document(entity: dict) -> str:
    """Text embedded for an entity: split name, field names, and navigation names."""
    fields = ", ".join(_CAMEL_BOUNDARY.sub(" ", name) for name in entity["fields"])
    relations = ", ".join(_CAMEL_BOUNDARY.sub(" ", r.split(" -> ")[0]) for r in entity["relations"])
    return f"{_CAMEL_BOUNDARY.sub(' ', entity['name'])}. Fields: {fields}. Relations: {relations}."


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


class EntityEmbedder:
    """Embeds entity documents once per domain (cached by content hash) through the Ollama embed API."""

    def __init__(self, base_url: str, model: str, timeout: float = 30.0) -> None:
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._timeout = timeout
        self._cache: dict[str, tuple[list[str], list[list[float]]]] = {}

    async def _embed(self, texts: list[str]) -> list[list[float]] | None:
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(
                    f"{self._base_url}/api/embed", json={"model": self._model, "input": texts}
                )
                response.raise_for_status()
                vectors = response.json()["embeddings"]
        except (httpx.HTTPError, KeyError, ValueError) as error:
            logger.warning("Embedding retrieval unavailable, using lexical narrowing only: %s", error)
            return None
        return vectors if len(vectors) == len(texts) else None

    async def top_entities(self, question: str, entities: list[dict], count: int) -> list[str] | None:
        """Names of the entities most similar to the question, or None when embeddings are unavailable."""
        documents = [entity_document(entity) for entity in entities]
        key = hashlib.sha256("\n".join(documents).encode("utf-8")).hexdigest()
        if key not in self._cache:
            vectors = await self._embed(documents)
            if vectors is None:
                return None
            self._cache[key] = ([entity["name"] for entity in entities], vectors)
        names, entity_vectors = self._cache[key]

        question_vectors = await self._embed([question])
        if question_vectors is None:
            return None
        query = question_vectors[0]
        ranked = sorted(range(len(names)), key=lambda i: -_cosine(query, entity_vectors[i]))
        return [names[i] for i in ranked[:count]]


async def retrieve_entities(
    question: str, entities: list[dict], top_k: int, embedder: EntityEmbedder | None
) -> list[dict]:
    """Lexical selection plus the embedding top 3 that the lexical pass did not pick."""
    selected = narrow_entities(question, entities, top_k)
    if embedder is None:
        return selected

    picked = await embedder.top_entities(question, entities, EMBED_PICK_COUNT)
    if not picked:
        return selected

    chosen = {entity["name"] for entity in selected}
    by_name = {entity["name"]: entity for entity in entities}
    for name in picked:
        if name not in chosen:
            selected.extend(narrow_entities(question, [by_name[name]], 1))
            chosen.add(name)
    return selected
