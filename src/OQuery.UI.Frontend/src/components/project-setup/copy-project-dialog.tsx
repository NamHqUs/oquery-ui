import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../shared/icon/icon";
import { copyProject } from "../../services/project-service";
import { saveDirtyPages } from "../main-layout/page-save-registry";
import { projectPlaygroundPath, rememberProject } from "./project-open";
import "./projects.css";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

type Props = {
  sourceProjectId: string;
  onClose: () => void;
};

// Save As asks for a name and description, saves unsaved edits of the open project, then stores a copy under the new name.
// The copy keeps the source's domains, playgrounds, saved queries and connection, and the Playground opens on it.
export default function CopyProjectDialog({ sourceProjectId, onClose }: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Project name is required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      // Unsaved edits go to the source project first, so the copy contains what the user sees.
      if (!(await saveDirtyPages())) {
        setError("Saving the open project failed. Fix the error and try again.");
        return;
      }
      const copied = await copyProject(sourceProjectId, { name: trimmed, description: description.trim() });
      rememberProject(copied.id);
      navigate(projectPlaygroundPath(copied));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  // Closing is blocked while a save or copy runs, so the user cannot leave a half-finished copy behind.
  const close = () => {
    if (!busy) onClose();
  };

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div className="project-create-backdrop" onClick={close}>
      <form
        className="connection-form project-create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-copy-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <header className="project-create-head">
          <div>
            <h2 id="project-copy-title">Save As</h2>
            <p>Save a copy of this project under a new name.</p>
          </div>
          <button className="button secondary projects-icon-button" type="button" onClick={close} disabled={busy} aria-label="Close" title="Close">
            <Icon name="close" size={14} />
          </button>
        </header>

        <label>
          <span>Project name</span>
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} aria-required="true" disabled={busy} autoFocus />
        </label>
        <label>
          <span>Description</span>
          <input type="text" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional" disabled={busy} />
        </label>

        {error && <p className="connection-message connection-message-inline error" role="alert"><Icon name="close" size={14} />{error}</p>}

        <div className="projects-page-actions">
          <button className="button secondary" type="button" onClick={close} disabled={busy}>Cancel</button>
          <button className="connection-submit" type="submit" disabled={busy}>
            <Icon name="save" size={14} /> {busy ? "Saving…" : "Save As"}
          </button>
        </div>
      </form>
    </div>
  );
}
