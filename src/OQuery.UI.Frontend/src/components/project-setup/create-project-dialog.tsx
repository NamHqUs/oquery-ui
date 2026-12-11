import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../shared/icon/icon";
import "../data-sources/database-connection/database-connection.css";
import { getConnectionOptions, type ConnectionProfile } from "../../services/database-connection-service";
import { createProjectFromDatabase, projectNameFromConnection, testDatabaseConnection } from "../../services/project-service";
import { playgroundPath } from "../playground/playground-memory";
import ConnectionStringInput from "../data-sources/database-connection/connection-string-input";
import "./projects.css";

// The server creates exactly one sub-domain for a new project; it has this fixed ID.
const MAIN_DOMAIN_ID = "main";

type Feedback = { tone: "success" | "error"; message: string };

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

// A configured connection is named DBMS-DatabaseName. It needs a DBMS, which the user picks when the name does not match one.
function profileProjectName(provider: string, profile: ConnectionProfile) {
  return provider ? `${provider}-${profile.database || "Database"}` : "";
}

type Props = {
  profiles: ConnectionProfile[] | null;
  initialProfile: ConnectionProfile | null;
  onClose: () => void;
};

// Popup for creating a project. A configured connection is used on the server, so its secret never reaches the browser.
// The project name is generated until the user edits it. A successful create opens the Playground on the new Main domain.
export default function CreateProjectDialog({ profiles, initialProfile, onClose }: Props) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<ConnectionProfile | null>(initialProfile);
  const [providers, setProviders] = useState<string[]>([]);
  const [dbms, setDbms] = useState(initialProfile ? initialProfile.provider ?? "" : "");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [connectionString, setConnectionString] = useState("");
  const [busy, setBusy] = useState<"test" | "create" | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [providersLoading, setProvidersLoading] = useState(true);

  const startedWithProfile = initialProfile !== null;

  useEffect(() => {
    let active = true;
    getConnectionOptions()
      .then(({ providers: available }) => {
        if (!active) return;
        setProviders(available);
        // A profile keeps the DBMS it matched, or waits for the user to choose one.
        if (!startedWithProfile) setDbms((current) => current || available[0] || "");
      })
      .catch((error: unknown) => {
        if (active) setOptionsError(messageOf(error));
      })
      .finally(() => {
        if (active) setProvidersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [startedWithProfile]);

  const generatedName = selected
    ? profileProjectName(dbms, selected)
    : connectionString.trim() ? projectNameFromConnection(dbms, connectionString) : "";
  const projectName = nameEdited ? name : generatedName;

  const chooseSource = (value: string) => {
    const profile = profiles?.find((item) => item.name === value) ?? null;
    setSelected(profile);
    setFeedback(null);
    setDbms(profile ? profile.provider ?? "" : providers[0] ?? "");
  };

  const testConnection = async () => {
    if (!dbms || !connectionString.trim()) {
      setFeedback({ tone: "error", message: "Select a DBMS and enter a connection string before testing." });
      return;
    }
    setBusy("test");
    setFeedback(null);
    try {
      await testDatabaseConnection(dbms, connectionString);
      setFeedback({ tone: "success", message: `Connected to ${dbms} successfully.` });
    } catch (error) {
      setFeedback({ tone: "error", message: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!projectName.trim()) {
      setFeedback({ tone: "error", message: "Enter a project name." });
      return;
    }
    if (!dbms) {
      setFeedback({ tone: "error", message: "Select a DBMS." });
      return;
    }
    if (!selected && !connectionString.trim()) {
      setFeedback({ tone: "error", message: "Enter a connection string before creating the project." });
      return;
    }
    setBusy("create");
    setFeedback(null);
    try {
      const created = await createProjectFromDatabase({
        name: projectName.trim(),
        description: description.trim(),
        provider: dbms,
        connectionString: selected ? "" : connectionString,
        connectionProfile: selected?.name,
      });
      navigate(playgroundPath(created.id, "oquery", MAIN_DOMAIN_ID));
    } catch (error) {
      setFeedback({ tone: "error", message: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  // Closing is blocked while a request runs, so a pending create cannot be orphaned.
  const close = () => {
    if (busy === null) onClose();
  };

  // Escape works wherever the focus is, because the card that opened the popup keeps the focus.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  const disabled = busy !== null;
  const providerMessage = optionsError || (!providersLoading && providers.length === 0
    ? "No database providers are available. Start the API and reload this page."
    : "");

  return (
    <div className="project-create-backdrop" onClick={close}>
      <form
        className="connection-form project-create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-create-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={createProject}
      >
        <header className="project-create-head">
          <div>
            <h2 id="project-create-title">New project</h2>
            <p>The project reads its entities, fields and relations from this database into the Main domain.</p>
          </div>
          <button className="button secondary projects-icon-button" type="button" onClick={close} disabled={disabled} aria-label="Close" title="Close">
            <Icon name="close" size={14} />
          </button>
        </header>

        {providerMessage && <p className="connection-message error" role="alert">{providerMessage}</p>}

        <label>
          <span>Project name</span>
          <input
            type="text"
            value={projectName}
            onChange={(event) => { setName(event.target.value); setNameEdited(true); }}
            placeholder="e.g. SqlServer-Sales"
            aria-required="true"
            disabled={disabled}
          />
          <small>Generated as DBMS-DatabaseName. Edit it to choose another name.</small>
        </label>
        <label>
          <span>Description</span>
          <input type="text" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional" disabled={disabled} />
        </label>
        <label>
          <span>Connection</span>
          <select value={selected?.name ?? ""} onChange={(event) => chooseSource(event.target.value)} disabled={disabled}>
            <option value="">New connection string</option>
            {profiles?.map((profile) => <option value={profile.name} key={profile.name}>{profile.name}</option>)}
          </select>
        </label>
        <label>
          <span>DBMS</span>
          <select
            value={dbms}
            onChange={(event) => setDbms(event.target.value)}
            disabled={disabled || providersLoading || providers.length === 0}
            aria-required="true"
          >
            {dbms === "" && <option value="" disabled>Choose DBMS</option>}
            {providers.map((item) => <option value={item} key={item}>{item}</option>)}
          </select>
          {selected && !selected.provider && <small>The name "{selected.name}" does not match a DBMS. Choose the one this database uses.</small>}
        </label>

        {selected ? (
          <p className="project-create-note">
            Uses the configured connection <strong>{selected.name}</strong>. Its connection string stays on the server.
          </p>
        ) : (
          <label>
            <span>Connection string</span>
            <ConnectionStringInput
              value={connectionString}
              onChange={setConnectionString}
              placeholder="Enter your database connection string"
              aria-required="true"
              disabled={disabled}
            />
            <small>Encrypted with the server encryption key. It is never returned by the API.</small>
          </label>
        )}

        {feedback && (
          <p
            className={`connection-message connection-message-inline ${feedback.tone}`}
            role={feedback.tone === "error" ? "alert" : "status"}
          >
            <Icon name={feedback.tone === "error" ? "close" : "check"} size={14} />
            {feedback.message}
          </p>
        )}

        <div className="projects-page-actions">
          {!selected && (
            <button className="button secondary" type="button" onClick={testConnection} disabled={disabled}>
              <Icon name="database" size={14} /> {busy === "test" ? "Testing…" : "Test Connection"}
            </button>
          )}
          <button className="connection-submit" type="submit" disabled={disabled}>
            <Icon name="check" size={14} /> {busy === "create" ? "Creating project…" : "Create Project"}
          </button>
        </div>
      </form>
    </div>
  );
}
