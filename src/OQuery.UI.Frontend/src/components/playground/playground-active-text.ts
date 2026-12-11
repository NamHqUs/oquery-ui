// The Playground publishes the OQuery text of its active tab here, so the Files menu can save it as a query.
// It is cleared when the Playground unmounts or shows SQL, so a stale text is never saved.
export type ActivePlaygroundText = { projectId: string; domainId: string; text: string };

let activeText: ActivePlaygroundText | null = null;

export function publishActivePlaygroundText(value: ActivePlaygroundText | null) {
  activeText = value;
}

export function activePlaygroundText(): ActivePlaygroundText | null {
  return activeText;
}
