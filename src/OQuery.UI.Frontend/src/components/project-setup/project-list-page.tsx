import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../shared/icon/icon";
import { Heading, PageHeader } from "../main-layout/main-layout";
import { useMessageBox } from "../shared/message-box/message-box";
import { deleteProject, importProjectFromDisk, listProjects, updateProject, type ProjectSummary } from "../../services/project-service";
import { getConnectionProfiles, type ConnectionProfile } from "../../services/database-connection-service";
import { isFolderPickerSupported, pickProjectFolder, readProjectFolder } from "./project-folder-reader";
import CreateProjectDialog from "./create-project-dialog";
import "./projects.css";

const RECENT_PROJECTS_KEY = "oquery.projects.recent";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

type EditDraft = { project: ProjectSummary; name: string; description: string; error: string };

function recentProjectIds() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(RECENT_PROJECTS_KEY) || "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    window.localStorage.removeItem(RECENT_PROJECTS_KEY);
    return [];
  }
}

function rememberProject(projectId: string) {
  const ids = [projectId, ...recentProjectIds().filter((id) => id !== projectId)].slice(0, 8);
  window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(ids));
}

function formatUpdatedAt(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// The project landing page offers the two entry points: create a database connection or reopen a recent project folder.
export default function ProjectListPage() {
  const navigate = useNavigate();
  const showMessageBox = useMessageBox();
  const [state, setState] = useState<{ projects: ProjectSummary[] | null; error: string }>({ projects: null, error: "" });
  const [connections, setConnections] = useState<{ profiles: ConnectionProfile[] | null; error: string }>({ profiles: null, error: "" });
  // The popup opens for a new connection string (profile null) or for a configured connection.
  const [createDialog, setCreateDialog] = useState<{ profile: ConnectionProfile | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [recentIds, setRecentIds] = useState<string[]>(recentProjectIds);
  const folderPickerSupported = isFolderPickerSupported();
  const orderedProjects = state.projects
    ? [...state.projects].sort((left, right) => {
      const leftIndex = recentIds.indexOf(left.id);
      const rightIndex = recentIds.indexOf(right.id);
      if (leftIndex < 0 && rightIndex < 0) return 0;
      if (leftIndex < 0) return 1;
      if (rightIndex < 0) return -1;
      return leftIndex - rightIndex;
    })
    : null;

  const refresh = () => listProjects().then((projects) => setState({ projects, error: "" }));

  useEffect(() => {
    let active = true;
    listProjects()
      .then((projects) => {
        if (active) setState({ projects, error: "" });
      })
      .catch((error: unknown) => {
        if (active) setState({ projects: null, error: messageOf(error) });
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getConnectionProfiles()
      .then((profiles) => {
        if (active) setConnections({ profiles, error: "" });
      })
      .catch((error: unknown) => {
        if (active) setConnections({ profiles: null, error: messageOf(error) });
      });
    return () => {
      active = false;
    };
  }, []);

  const startEdit = (project: ProjectSummary) => {
    setEditing({ project, name: project.name, description: project.description, error: "" });
  };

  // The name is required. The stored connection is kept by the server, so only name and description are sent.
  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) {
      setEditing({ ...editing, error: "Project name is required." });
      return;
    }
    setSaving(true);
    try {
      await updateProject(editing.project.id, {
        id: editing.project.id,
        name,
        description: editing.description.trim(),
        dbConnectionProfile: editing.project.dbConnectionProfile,
      });
      setEditing(null);
      await refresh();
    } catch (error) {
      setEditing((current) => current && { ...current, error: messageOf(error) });
    } finally {
      setSaving(false);
    }
  };

  // Deleting a project is permanent, so the user must type its name. The database itself is not touched.
  const removeProject = async (project: ProjectSummary) => {
    const choice = await showMessageBox({
      eyebrow: "Delete project",
      title: `Delete "${project.name}"?`,
      message: "This permanently deletes the project with its domains, saved queries and playgrounds. The connected database is not changed.",
      confirmationText: project.name,
      confirmationLabel: `Type ${project.name} to confirm`,
      actions: [
        { value: "cancel", label: "Cancel" },
        { value: "delete", label: "Delete project", variant: "danger" },
      ],
    });
    if (choice !== "delete") return;
    try {
      await deleteProject(project.id);
      await refresh();
    } catch (error) {
      setState((current) => ({ ...current, error: `Delete failed. ${messageOf(error)}` }));
    }
  };

  // A failed import keeps the user here with the server's error. A successful one opens the imported project's first domain.
  const loadFromDisk = async () => {
    setImporting(true);
    setState((current) => ({ ...current, error: "" }));
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;
      const imported = await importProjectFromDisk(await readProjectFolder(folder));
      rememberProject(imported.id);
      setRecentIds(recentProjectIds());
      navigate(`/playground/${encodeURIComponent(imported.id)}/${encodeURIComponent(imported.domains[0]?.id ?? "main")}`);
    } catch (error) {
      setState((current) => ({ ...current, error: messageOf(error) }));
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <PageHeader>
        <Heading
          icon="folder"
          title="Projects"
          text="Your workspace"
        />
      </PageHeader>
    <section className="projects-page projects-list-page">
      <div className="projects-start-grid" aria-label="Start a project">
        <article
          className={`projects-start-card${importing || !folderPickerSupported ? " projects-start-card-disabled" : ""}`}
          role="button"
          tabIndex={importing || !folderPickerSupported ? -1 : 0}
          aria-disabled={importing || !folderPickerSupported}
          title={folderPickerSupported ? "Choose a project folder on this computer" : "Loading from disk needs a Chromium-based browser"}
          onClick={() => { if (!importing && folderPickerSupported) void loadFromDisk(); }}
          onKeyDown={(event) => {
            if ((event.key === "Enter" || event.key === " ") && !importing && folderPickerSupported) {
              event.preventDefault();
              void loadFromDisk();
            }
          }}
        >
          <span className="projects-start-icon"><Icon name="folder" size={18} /></span>
          <h3>{importing ? "Opening project…" : "Open project"}</h3>
          <p>Open an existing project folder from this computer.</p>
        </article>
        <article
          className="projects-start-card"
          role="button"
          tabIndex={0}
          onClick={() => setCreateDialog({ profile: null })}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setCreateDialog({ profile: null });
            }
          }}
        >
          <span className="projects-start-icon"><Icon name="plus" size={18} /></span>
          <h3>New project</h3>
          <p>Create a new project by connecting a database.</p>
        </article>
        <article className="projects-start-card projects-start-card-static">
          <span className="projects-start-icon"><Icon name="database" size={18} /></span>
          <h3>Available DB connections</h3>
          {connections.error && <p className="connection-message error" role="alert">{connections.error}</p>}
          {!connections.error && connections.profiles === null && <p>Loading connections…</p>}
          {connections.profiles?.length === 0 && <p>No connections are configured in appsettings.</p>}
          {connections.profiles && connections.profiles.length > 0 && (
            <ul className="projects-connection-list" aria-label="Available DB connections">
              {connections.profiles.map((profile) => (
                <li key={profile.name}>
                  <button className="projects-connection-item" type="button" onClick={() => setCreateDialog({ profile })}>
                    <span>{profile.name}</span>
                    <small>{profile.provider ?? "DBMS not set"}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      {state.error && <p className="connection-message error" role="alert">{state.error}</p>}
      {!state.projects && !state.error && (
        <div className="projects-loading" aria-label="Loading projects">
          <span /><span /><span />
        </div>
      )}
      {state.projects?.length === 0 && (
        <div className="projects-empty">
          <span className="projects-empty-icon"><Icon name="folder" size={25} /></span>
          <div>
            <h3>Open a project folder</h3>
            <p>Start with a new database connection, or open an existing project folder from disk.</p>
          </div>
          <div className="projects-empty-actions">
            <button className="button primary" type="button" onClick={() => setCreateDialog({ profile: null })}><Icon name="database" size={14} /> New DB connection</button>
            <button className="button secondary" type="button" onClick={loadFromDisk} disabled={importing || !folderPickerSupported}>
              <Icon name="folder" size={14} /> Load from disk
            </button>
          </div>
        </div>
      )}

      {state.projects && state.projects.length > 0 && (
        <>
          <h2 className="projects-section-title">Recent projects</h2>
          <ul className="projects-list" aria-label="Recent project folders">
            {orderedProjects?.map((project) => (
            <li key={project.id} className="projects-item">
              {editing?.project.id === project.id ? (
                <form className="projects-edit" aria-label={`Edit ${project.name}`} onSubmit={saveEdit}>
                  <label>
                    <span>Project name</span>
                    <input type="text" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} aria-required="true" disabled={saving} />
                  </label>
                  <label>
                    <span>Description</span>
                    <input type="text" value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} disabled={saving} />
                  </label>
                  {editing.error && <p className="connection-message error" role="alert">{editing.error}</p>}
                  <div className="projects-card-actions">
                    <button className="button secondary" type="button" onClick={() => setEditing(null)} disabled={saving}>Cancel</button>
                    <button className="button primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
                  </div>
                </form>
              ) : (
                <div className="projects-card">
                  <Link
                    className="projects-card-body"
                    to={`/playground/${encodeURIComponent(project.id)}`}
                    onClick={() => {
                      rememberProject(project.id);
                      setRecentIds(recentProjectIds());
                    }}
                  >
                    <span className="projects-card-icon"><Icon name="folder" size={18} /></span>
                    <span className="projects-card-text">
                      <strong>{project.name}</strong>
                      <small>{project.description || "No description yet"}</small>
                    </span>
                    <span className="projects-card-provider">{project.connection?.provider || project.dbConnectionProfile || "No database"}</span>
                    <span className="projects-card-date">{formatUpdatedAt(project.lastUpdatedAt)}</span>
                  </Link>
                  <div className="projects-card-actions">
                    <button className="button secondary projects-icon-button" type="button" onClick={() => startEdit(project)} aria-label={`Edit ${project.name}`} title="Edit">
                      <Icon name="edit" size={14} />
                    </button>
                    <button className="button secondary projects-icon-button" type="button" onClick={() => removeProject(project)} aria-label={`Remove ${project.name}`} title="Delete">
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                </div>
              )}
            </li>
            ))}
          </ul>
        </>
      )}
    </section>
    {createDialog && (
      <CreateProjectDialog
        profiles={connections.profiles}
        initialProfile={createDialog.profile}
        onClose={() => setCreateDialog(null)}
      />
    )}
    </>
  );
}
