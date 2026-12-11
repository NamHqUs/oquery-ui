import { useState } from "react";
import "./name-prompt.css";

type NamePromptProps = {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
};

// A small dialog that asks for a name. Enter confirms with a non-empty name; Escape or a click outside cancels.
export default function NamePrompt({ title, label, initial, confirmLabel, onConfirm, onCancel }: NamePromptProps) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  return <div className="name-prompt-backdrop" onClick={onCancel}>
    <form
      className="name-prompt-dialog"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}
      onSubmit={(event) => { event.preventDefault(); if (trimmed) onConfirm(trimmed); }}
    >
      <h2>{title}</h2>
      <label>{label}<input autoFocus value={name} onChange={(event) => setName(event.target.value)} /></label>
      <div className="name-prompt-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="button" disabled={!trimmed}>{confirmLabel}</button>
      </div>
    </form>
  </div>;
}
