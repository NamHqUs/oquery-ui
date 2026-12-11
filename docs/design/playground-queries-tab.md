# Playground Queries tab: project-wide library and move

## Requirements

- The Queries tab shows a count badge, like the Entities tab.
- The Queries list spans every domain of the project (of the current mode), grouped by domain.
- Dragging an item onto another domain's group moves it there.
- Remove the "No saved playgrounds in this domain" message and the "SAVED QUERIES" label.

## Decisions

| Question | Decision |
| --- | --- |
| Badge | One combined count: saved playgrounds + saved queries across all domains. |
| Scope | All domains of the current mode, grouped by domain. The mode matches the domain selector. |
| Drop target | The domain group header and its list. |
| Drop behavior | Move: the source item is removed. |
| Name conflict | Playgrounds get a numbered suffix, such as `Sales (2)`. Query names are unique per project, so they never conflict. |

## Algorithm

1. **Load the library.** `fetchPlaygroundLibrary` calls, for each domain in parallel, `GET /playgrounds` and `GET /query-request`. Custom queries with `rawText` are kept. The result replaces the whole library map keyed by domain ID. A request ID guards the reducer, so a slow older response cannot overwrite a newer one.
2. **Reload triggers.** The library reloads when the Queries panel opens, when the domain list changes, when the current domain's saved playgrounds or queries change (save, delete, or fetch), and after a move.
3. **Badge.** The total is the sum of playgrounds and queries across all loaded domains.
4. **Move.** `moveLibraryItem` posts `POST /playgrounds/{id}/move` or `POST /query-request/{id}/move`. The server then changes the item's domain and the library reloads.
   - Playground: the server saves a copy under a new ID in the target domain, then deletes the source. Saving first means a failed delete leaves a duplicate, not a lost playground.
   - Query: the server changes `DomainId`. Built-in queries are rejected.
5. **Interaction rules.**
   - The open playground is not draggable, because its saved ID and domain are the ones the editor saves to.
   - Built-in queries are not draggable.
   - Items in the current domain open in place. Items in another domain switch to that domain's Queries panel. A query also opens through `?file=`.
   - Each domain header folds its group. Every group starts expanded, and folding is kept only while the panel is mounted. A folded group still accepts drops.

## API changes

| Method | Route | Result |
| --- | --- | --- |
| POST | `/playgrounds/{id}/move?projectId&domainId&targetDomainId` | 200 with the moved playground, 404 if missing |
| POST | `/query-request/{id}/move?projectId&targetDomainId` | 200 with the moved query, 404 if missing, 409 for built-ins |

## Added later

- **Rename in place.** Double-click an item to rename it. The open playground renames in memory and saves on Save. Other playgrounds are rewritten at once with their tabs. A query is rewritten from its stored definition, with only the name changed. A single click waits 250 ms before opening, so a double-click does not open the item first.
- **New query.** The "+" on a domain header opens a dialog for a name and an entity. The query is created with its entity as its text (`POST /query-request`), then opens in its tab.
- **Tab overflow.** The editor tab strip no longer scrolls. Tabs that do not fit move into a "..." menu. The active tab always stays visible. The fit is computed by `tabsThatFit` in `playground-tab-overflow.ts` and covered by its spec.

Still unverified in a browser: the overflow layout, and whether the server accepts `projections: []` on create.

## Known limitations

- Moving a playground or query does not check that its entity exists in the target domain. The item may not run there until its entity is available.
- The target domain ID is not checked against the project. The UI only offers existing domains.
- Moves are two steps for playgrounds (save, then delete). A crash between them leaves a duplicate.

## Testing feedback

Verified:

- `OQuery.UI` compiles with no warnings (`dotnet build src/OQuery.UI/OQuery.UI.csproj`).
- Frontend `vite build` succeeds.
- Frontend `vitest run`: `playground-selection.spec.tsx` and `api-services.spec.ts` have 10 failures. The same 10 fail on the original code (checked by stashing the frontend changes), so they are not caused by this change. Other failing specs are in the Monaco editor area and also appear to be pre-existing.

Not verified:

- **C# unit tests.** `src/OQuery.UI.Api.UnitTest/MoveTests.cs` (4 cases: copy and remove source, rename on conflict, same-domain no-op, missing source) did not run. A running `OQuery.UI.Api` process (PID 3568) locks its DLLs, so the test project's build could not copy them. Stop that process and run:
  `dotnet test src/OQuery.UI.Api.UnitTest --filter "FullyQualifiedName~MoveTests"`
- **Manual browser check.** Not done. Please check: badge count, grouped list, drop onto another domain, the disabled drag for the open playground, and the `Sales (2)` rename on conflict.
