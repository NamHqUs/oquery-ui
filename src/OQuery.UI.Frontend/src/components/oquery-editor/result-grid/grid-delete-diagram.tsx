import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { store } from "../../../store/store";
import DiagramView, { type DiagramRelationship, type DiagramTable } from "../../domains/entity-diagram/diagram-view";
import { el } from "./grid-dom";

// The cascade's entities as diagram cards, and the deleted-record count each card shows.
export type CascadeDiagram = {
  tables: DiagramTable[];
  relationships: DiagramRelationship[];
  badges: Record<string, number>;
};

// The Domain Diagram, read-only: cards do not open the database explorer. Mounted once per cascade and kept with it.
export function mountCascadeDiagram(diagram: CascadeDiagram): HTMLElement {
  const host = el("div", "query-oquery-inline-delete-diagram");
  createRoot(host).render(
    <Provider store={store}>
      <DiagramView {...diagram} readOnly compactCards />
    </Provider>,
  );
  return host;
}
