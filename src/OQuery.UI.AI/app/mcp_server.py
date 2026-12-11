"""Removable MCP server exposing the OQuery metadata and validation tools over stdio.

Run with `python -m app.mcp_server` (started by McpToolbox when AI_MCP_ENABLED=true).
"""

import json
from pathlib import Path

from mcp.server.fastmcp import FastMCP

from app.oquery_tools import entities_from_domain, run_validator
from app.settings import load_settings

mcp = FastMCP("oquery-tools")
_settings = load_settings()


def _read_domain(domain_path: str) -> dict:
    return json.loads(Path(domain_path).read_text(encoding="utf-8"))


@mcp.tool()
def list_entities(domain_path: str) -> str:
    """List entities, fields, and navigation names of an OQuery domain JSON file."""
    return json.dumps(entities_from_domain(_read_domain(domain_path)))


@mcp.tool()
async def validate_oquery(domain_path: str, text: str) -> str:
    """Validate an OQuery statement against a domain JSON file. Returns {valid, error, sql}."""
    result = await run_validator(_settings.dotnet_command, _settings.validator_dll, Path(domain_path), text)
    return json.dumps(result)


if __name__ == "__main__":
    mcp.run(transport="stdio")
