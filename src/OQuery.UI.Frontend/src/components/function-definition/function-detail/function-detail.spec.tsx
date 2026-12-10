// @vitest-environment jsdom
import { act } from "react";
import { Provider } from "react-redux";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import FunctionDetail from "./function-detail";
import { emptyFunction } from "../types";
import { store } from "../../../store/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(selectedName: string, canEdit: boolean) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <Provider store={store}>
        <FunctionDetail
          draft={{ ...emptyFunction([]), name: selectedName }}
          selectedName={selectedName}
          canEdit={canEdit}
          message=""
          onDraftChange={() => undefined}
          onDeleteFunction={() => undefined}
          onNewFunction={() => undefined}
          onCancelNew={() => undefined}
          onApply={() => undefined}
          deleteDisabled={false}
          newFunctionDisabled={false}
          applyDisabled={false}
          isSaving={false}
        />
      </Provider>,
    );
  });
  return container;
}

test("places the custom function Delete button with its icon before New", () => {
  const element = render("CustomFunction", true);
  const buttons = [...element.querySelectorAll<HTMLButtonElement>(".function-detail-header .function-detail-actions > button")];

  expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Delete", "New"]);
  expect(buttons[0].querySelector("svg")).not.toBeNull();
});

test("does not show Delete for a built-in function", () => {
  const element = render("Count", false);
  const buttons = [...element.querySelectorAll<HTMLButtonElement>(".function-detail-header .function-detail-actions > button")];

  expect(buttons.map((button) => button.textContent?.trim())).toEqual(["New"]);
});
