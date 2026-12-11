"""Tool backends for the assistant graph. DirectToolbox runs in-process; McpToolbox calls the stdio MCP server."""

import json
import sys
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Protocol

from app.oquery_tools import entities_from_domain, run_validator, temporary_domain_file
from app.settings import Settings

AI_ROOT = Path(__file__).resolve().parents[1]


class Toolbox(Protocol):
    async def list_entities(self, domain: dict) -> list[dict]: ...

    async def validate(self, domain: dict, text: str) -> dict: ...


class DirectToolbox:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def list_entities(self, domain: dict) -> list[dict]:
        return entities_from_domain(domain)

    async def validate(self, domain: dict, text: str) -> dict:
        with temporary_domain_file(domain) as path:
            return await run_validator(self._settings.dotnet_command, self._settings.validator_dll, path, text)


class McpToolbox:
    """Keeps one stdio session to `app.mcp_server` open for the life of the service."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._stack = AsyncExitStack()
        self._session = None

    async def start(self) -> None:
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        parameters = StdioServerParameters(command=sys.executable, args=["-m", "app.mcp_server"], cwd=str(AI_ROOT))
        read, write = await self._stack.enter_async_context(stdio_client(parameters))
        self._session = await self._stack.enter_async_context(ClientSession(read, write))
        await self._session.initialize()

    async def aclose(self) -> None:
        await self._stack.aclose()

    async def _call(self, name: str, arguments: dict) -> object:
        if self._session is None:
            raise RuntimeError("MCP toolbox is not started.")
        result = await self._session.call_tool(name, arguments)
        if result.isError:
            raise RuntimeError(f"MCP tool {name} failed: {result.content[0].text if result.content else ''}")
        return json.loads(result.content[0].text)

    async def list_entities(self, domain: dict) -> list[dict]:
        with temporary_domain_file(domain) as path:
            return await self._call("list_entities", {"domain_path": str(path)})

    async def validate(self, domain: dict, text: str) -> dict:
        with temporary_domain_file(domain) as path:
            return await self._call("validate_oquery", {"domain_path": str(path), "text": text})
