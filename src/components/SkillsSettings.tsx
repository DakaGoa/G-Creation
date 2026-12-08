import { useEffect, useState } from "react";
import { FileText, FolderOpen, Plus, Sparkles, Trash2 } from "lucide-react";
import { useStore } from "@/state/store";

type Draft = { name: string; description: string; body: string };

export function SkillsSettings() {
  const { skills, skillsPath, refreshSkills, createSkill, toggleSkill, removeSkill, revealPath } = useStore();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? skills.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(needle))
    : skills;

  useEffect(() => {
    void refreshSkills();
  }, [refreshSkills]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft?.name.trim()) return;
    await createSkill({ name: draft.name.trim(), description: draft.description, body: draft.body });
    setDraft(null);
  };

  if (draft) {
    return (
      <section className="settings-page">
        <h2>New skill</h2>
        <p className="page-sub">
          A skill is a folder with a <code>SKILL.md</code> file. The agent sees its name and description, and loads the
          instructions only when the task matches.
        </p>

        <form className="settings-form mcp-form" onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="release-notes"
              required
              autoFocus
            />
          </label>

          <label className="field">
            <span className="field-label">Description <em>when should the agent use it</em></span>
            <input
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="Write release notes from merged changes in the project's voice."
            />
          </label>

          <label className="field">
            <span className="field-label">Instructions</span>
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              placeholder={"# Release notes\n\n1. Collect commits since the last tag.\n2. Group them as Added / Changed / Fixed.\n3. Keep each line under 90 characters."}
              rows={9}
              spellCheck={false}
            />
          </label>

          <p className="mcp-hint">
            <FileText size={11} />
            Saved as <code>{`${skillsPath || "<project>"}/.g-creation/skills/skill-name/SKILL.md`}</code>
          </p>

          <div className="form-actions">
            <button className="btn primary" type="submit">Create skill</button>
            <button className="btn ghost" type="button" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      </section>
    );
  }

  const enabled = skills.filter((skill) => skill.enabled).length;

  return (
    <section className="settings-page">
      <h2>Skills</h2>
      <p className="page-sub">
        Skills are reusable instructions for specific work — release notes, migrations, review checklists. The agent
        sees each name and description and loads the full text through its <code>use_skill</code> tool.
        {skills.length > 0 && <> <strong>{enabled}</strong> of <strong>{skills.length}</strong> enabled.</>}
      </p>

      {!skillsPath ? (
        <div className="mcp-empty">
          <Sparkles size={18} />
          <div>
            <strong>Open a project first</strong>
            <p>Skills are discovered per project, so pick a project to see and create them.</p>
          </div>
        </div>
      ) : skills.length === 0 ? (
        <div className="mcp-empty">
          <Sparkles size={18} />
          <div>
            <strong>No skills in this project yet</strong>
            <p>
              Create one here, or drop folders with a <code>SKILL.md</code> into <code>.g-creation/skills</code> (also
              read: <code>.claude/skills</code>).
            </p>
            <div className="mcp-presets">
              <button onClick={() => setDraft({ name: "", description: "", body: "" })} type="button">
                <Plus size={11} /> New skill
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {skills.length > 8 && (
            <input
              className="skill-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={`Filter ${skills.length} skills…`}
              aria-label="Filter skills"
              spellCheck={false}
            />
          )}
          <div className="mcp-list">
            {shown.map((skill) => (
              <div key={skill.id} className={`mcp-card ${skill.enabled ? "connected" : "disabled"}`}>
                <div className="mcp-card-row">
                  <span className={`mcp-status ${skill.enabled ? "connected" : "disabled"}`}>
                    <span />
                  </span>

                  <div className="mcp-main">
                    <div className="mcp-name-row">
                      <strong>{skill.name}</strong>
                      <span className="chip">{skill.scope === "builtin" ? "built-in" : skill.scope === "user" ? "global" : "project"}</span>
                      {skill.files.length > 0 && (
                        <span className="chip">
                          {skill.files.length} file{skill.files.length === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    {skill.description && <span className="skill-desc">{skill.description}</span>}
                    <span className="mcp-target mono">
                      {skill.source}/{skill.folder}
                    </span>
                  </div>

                  <div className="mcp-actions">
                    <button
                      className="icon-btn tiny"
                      onClick={() => void revealPath(skill.dir)}
                      aria-label={`Show ${skill.name} folder`}
                      title="Show skill folder"
                      type="button"
                    >
                      <FolderOpen size={13} />
                    </button>
                    <button
                      className={`switch tiny ${skill.enabled ? "on" : ""}`}
                      onClick={() => void toggleSkill(skill.id, !skill.enabled)}
                      role="switch"
                      aria-checked={skill.enabled}
                      aria-label={`Enable ${skill.name}`}
                      type="button"
                    >
                      <span />
                    </button>
                    {skill.scope === "builtin" ? null : confirm === skill.id ? (
                      <span className="mcp-confirm">
                        <button
                          onClick={() => {
                            setConfirm(null);
                            void removeSkill(skill.id);
                          }}
                          type="button"
                        >
                          Delete
                        </button>
                        <button onClick={() => setConfirm(null)} type="button">Keep</button>
                      </span>
                    ) : (
                      <button
                        className="icon-btn tiny danger"
                        onClick={() => setConfirm(skill.id)}
                        aria-label={`Delete ${skill.name}`}
                        type="button"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mcp-actions-bar">
            <button className="btn ghost sm" onClick={() => setDraft({ name: "", description: "", body: "" })} type="button">
              <Plus size={12} /> New skill
            </button>
          </div>
        </>
      )}

      <p className="mcp-hint">
        <Sparkles size={11} /> Disabled skills stay on disk but are hidden from the agent. Skills in the app data folder
        are available to every project.
      </p>
    </section>
  );
}
