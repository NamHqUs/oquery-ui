# OQuery UI documentation

This folder is the central source of truth for the repository. Start here,
find the row that matches your question, and open that file. When two files
disagree, the file named as canonical wins.

## Find the right file

| Question | Open this | Status |
|---|---|---|
| Why does this product exist, and what is the design? | [product/product-definitions.md](./product/product-definitions.md) | spec |
| What should the homepage say and show? | [product/homepage-spec.md](./product/homepage-spec.md) and its [content documents](./product/homepage/) | spec |
| Where is the homepage built? | `src/OQuery.UI.Frontend/src/components/home/` | code |
| How do I run the demo? | [../README.md](../README.md) | canonical |
| How does the frontend work, page by page? | [frontend/api-by-page.md](./frontend/api-by-page.md) | canonical |
| How is the Docs page built, and why is each topic its own page? | [design/documentation-redesign.md](./design/documentation-redesign.md) | design |
| What are the rules for the frontend project? | [projects/OQuery.UI.Frontend.md](./projects/OQuery.UI.Frontend.md) | canonical |
| What are the rules for the backend projects? | [projects/](./projects/) (one file per project, see below) | canonical |
| How does the OQuery engine work? | [oquery/README.md](./oquery/README.md) (index of core docs) | canonical |
| How do I write OQuery text? | [oquery/OQUERY-SYNTAX.md](../oquery/OQUERY-SYNTAX.md) | canonical |
| Which open bugs and improvements exist? | [reports/bugs-and-improvements.md](./reports/bugs-and-improvements.md) | report |
| What did the latest system review find? | [reports/documentation-audit.md](./reports/documentation-audit.md) | report |

## Folder map

| Folder | Contents |
|---|---|
| `product/` | Product definition and homepage content specification. Source for homepage copy. |
| `projects/` | One guidance file per project: scope, conventions, and what to read before changing code. |
| `frontend/` | API calls per page and the Studio user guide. |
| `oquery/` | Index of the OQuery core documents. The documents themselves live in the `oquery` submodule. |
| `reports/` | Dated reports, bug lists, and the audit. Not design sources. |

## Project guidance files

| Project | File |
|---|---|
| `src/OQuery.UI.Abstracts` | [projects/OQuery.UI.Abstracts.md](./projects/OQuery.UI.Abstracts.md) |
| `src/OQuery.UI.Storage.Files` | [projects/OQuery.UI.Storage.Files.md](./projects/OQuery.UI.Storage.Files.md) |
| `src/OQuery.UI` | [projects/OQuery.UI.md](./projects/OQuery.UI.md) |
| `src/OQuery.UI.Api` | [projects/OQuery.UI.Api.md](./projects/OQuery.UI.Api.md) |
| `src/OQuery.UI.Frontend` | [projects/OQuery.UI.Frontend.md](./projects/OQuery.UI.Frontend.md) |
| `src/OQuery.UI.AI` | [projects/OQuery.UI.AI.md](./projects/OQuery.UI.AI.md) |
| `src/OQuery.UI.Desktop` | [project: desktop guide](../src/OQuery.UI.Desktop/INSTALL-GUIDE.md) |
| `oquery/` (core engine) | [../oquery/AGENT.md](../oquery/AGENT.md) |

The Copilot instruction map in `.github/copilot-instructions.md` uses the same
mapping.

## Status labels

| Label | Meaning |
|---|---|
| canonical | Owns the topic. Other documents must agree with it. |
| spec | Intended behavior or copy. Code should follow it; verify before quoting it as fact. |
| guide | Learning material. Links to canonical files for details. |
| reference | Detailed contract that must match the code. |
| report | Point-in-time findings. Not a design source. |

## Naming rules

- Brand: **OQuery**. Use `OQuery` consistently in product and technical text.
- Project guidance files do not use the word "agent" in their names.
- Keep one topic in one canonical file. Link to it instead of copying it.
