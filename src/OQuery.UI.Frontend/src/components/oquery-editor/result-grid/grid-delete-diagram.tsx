import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { store } from "../../../store/store";
import DiagramView, { type DiagramRelationship, type DiagramTable } from "../../domains/entity-diagram/diagram-view";
import Icon from "../../shared/icon/icon";
import { el } from "./grid-dom";

// The cascade's entities as diagram cards, and the deleted-record count each card shows.
export type CascadeDiagram = {
  tables: DiagramTable[];
  relationships: DiagramRelationship[];
  badges: Record<string, number>;
};

// The "Deleted only" view: the cards of entities with records to delete, and the relations between those cards.
export function deletedOnly(diagram: CascadeDiagram): CascadeDiagram {
  const kept = new Set(diagram.tables.filter((table) => (diagram.badges[table.name] ?? 0) > 0).map((table) => table.name));
  return {
    tables: diagram.tables.filter((table) => kept.has(table.name)),
    relationships: diagram.relationships.filter((relation) => kept.has(relation.sourceTable) && kept.has(relation.targetTable)),
    badges: diagram.badges,
  };
}

// The Domain Diagram, read-only: cards do not open the database explorer. Mounted once per mode and kept with the cascade.
// The "Deleted only" toggle sits beside the diagram's reset button; `onToggle` receives the button so the caller can find its canvas.
export function mountCascadeDiagram(diagram: CascadeDiagram, toggle: { deletedOnly: boolean; onToggle: (anchor: HTMLElement) => void }): HTMLElement {
  const host = el("div", "query-oquery-inline-delete-diagram");
  createRoot(host).render(
    <Provider store={store}>
      <DiagramView
        {...diagram}
        readOnly
        compactCards
        navigationActions={(
          <button
            type="button"
            className={`diagram-layout-button${toggle.deletedOnly ? " active" : ""}`}
            aria-label="Focus on nodes with deleted records"
            aria-pressed={toggle.deletedOnly}
            title={toggle.deletedOnly ? "Show all nodes" : "Focus on nodes with deleted records"}
            onClick={(event) => toggle.onToggle(event.currentTarget)}
          >
            <Icon name="focus" size={14} />
          </button>
        )}
      />
    </Provider>,
  );
  return host;
}
