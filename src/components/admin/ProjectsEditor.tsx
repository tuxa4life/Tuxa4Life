"use client";

import { useMemo, useState, useTransition } from "react";
import type { Project, ProjectOverrides, ProjectsConfig, ProjectsMode } from "@/lib/types";
import type { RepoOption } from "@/lib/github";
import { lookupGithubRepo } from "@/lib/admin/actions";
import { displayedProjects, repoKey, resolveProject } from "@/lib/projects";
import {
  ChipsEditor,
  Field,
  ListEditor,
  MarkupTextArea,
  TextInput,
} from "@/components/admin/fields";
import { ArrowUpRightIcon, GithubIcon, PlusIcon, StarIcon } from "@/components/icons";

const MODES: { value: ProjectsMode; label: string; hint: string }[] = [
  {
    value: "auto",
    label: "Auto",
    hint: "Shows your pinned GitHub repos (top public repos if no token is set), refreshed hourly. The list below is only used if GitHub is unreachable.",
  },
  {
    value: "curated",
    label: "Curated",
    hint: "Shows exactly the list below, in order. GitHub entries refresh hourly (stars, description, tech) and fall back to the copy saved here if GitHub is down. Your overrides always win.",
  },
  {
    value: "manual",
    label: "Manual",
    hint: "Shows exactly the list below, as saved — no GitHub requests at all. GitHub entries use the copy taken at your last save.",
  },
];

const chipClass =
  "flex items-center gap-2 rounded-full border border-brd2 bg-chip px-3.5 py-1.5 text-[13px]";
const smallButtonClass =
  "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] border border-brd2 bg-chip px-3 py-1.5 text-[13px] font-medium text-fg transition-colors duration-200 hover:bg-brd2 disabled:cursor-default disabled:opacity-50";

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-display mt-7 mb-3 text-base font-semibold tracking-[-.01em]">
      {children}
    </div>
  );
}

function Stars({ count }: { count?: number }) {
  if (typeof count !== "number" || count <= 0) return null;
  return (
    <span className="flex items-center gap-1 text-muted">
      <StarIcon /> {count}
    </span>
  );
}

export default function ProjectsEditor({
  value,
  onChange,
  autoPreview,
  liveRepos,
  ownRepos,
  onLiveRepo,
}: {
  value: ProjectsConfig;
  onChange: (next: ProjectsConfig) => void;
  /** What auto mode shows right now (pinned / top repos) */
  autoPreview: Project[];
  /** Live data for repos in the list, keyed by lowercased owner/name */
  liveRepos: Record<string, Project>;
  /** Your own public repos, for the picker */
  ownRepos: RepoOption[];
  /** Called with fresh data for a repo that was just looked up */
  onLiveRepo: (project: Project) => void;
}) {
  const setItems = (items: Project[]) => onChange({ ...value, items });
  const mode = MODES.find((m) => m.value === value.mode)!;
  const shown = useMemo(
    () => displayedProjects(value, autoPreview, liveRepos),
    [value, autoPreview, liveRepos]
  );

  const inList = useMemo(
    () => new Set(value.items.flatMap((item) => (item.repo ? [repoKey(item.repo)] : []))),
    [value.items]
  );

  const [pending, startTransition] = useTransition();
  const [busyRepo, setBusyRepo] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [anyRepo, setAnyRepo] = useState("");

  const addRepo = (input: string, onDone?: () => void) => {
    setLookupError(null);
    setBusyRepo(input);
    startTransition(async () => {
      const result = await lookupGithubRepo(input);
      setBusyRepo(null);
      if (!result.ok || !result.project) {
        setLookupError(result.error ?? "Lookup failed.");
        return;
      }
      const project = result.project;
      if (inList.has(repoKey(project.repo!))) {
        setLookupError(`${project.repo} is already in the list.`);
        return;
      }
      onLiveRepo(project);
      setItems([...value.items, project]);
      onDone?.();
    });
  };

  const pickable = ownRepos
    .filter((repo) => !inList.has(repoKey(repo.repo)))
    .filter((repo) => {
      const q = filter.trim().toLowerCase();
      return !q || repo.name.toLowerCase().includes(q) || repo.description.toLowerCase().includes(q);
    });

  return (
    <div>
      {/* Mode */}
      <div className="mb-1 text-xs font-medium text-muted">What the Projects section shows</div>
      <div className="inline-flex rounded-[12px] border border-brd2 bg-chip p-1">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            onClick={() => onChange({ ...value, mode: m.value })}
            className={`cursor-pointer rounded-[9px] px-4 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
              value.mode === m.value ? "bg-fg text-paper" : "text-muted hover:text-fg"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mt-2.5 max-w-[62ch] text-[13px] leading-relaxed text-muted">{mode.hint}</p>

      {/* Preview */}
      <div className="mt-5 mb-1 text-xs font-medium text-muted">
        Visitors will see {shown.length} project{shown.length === 1 ? "" : "s"}
        {value.mode === "auto" && autoPreview.length === 0 && " — GitHub gave nothing, so the list below is used"}
      </div>
      <div className="flex flex-wrap gap-2">
        {shown.length === 0 && (
          <span className="text-[13px] text-muted">Nothing yet — add projects below.</span>
        )}
        {shown.map((project, i) => (
          <span key={`${project.name}-${i}`} className={chipClass}>
            {project.name || <em className="text-muted">Untitled</em>}
            <Stars count={project.stars} />
          </span>
        ))}
      </div>

      {/* Add from GitHub */}
      <SubHeading>Add from GitHub</SubHeading>
      <div className="rounded-2xl border border-dashed border-brd2 p-4">
        <Field label="Any public repo — yours or one you contributed to">
          <div className="flex gap-2">
            <input
              type="text"
              value={anyRepo}
              placeholder="https://github.com/owner/repo or owner/repo"
              onChange={(e) => setAnyRepo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && anyRepo.trim()) {
                  e.preventDefault();
                  addRepo(anyRepo, () => setAnyRepo(""));
                }
              }}
              className="w-full rounded-[12px] border border-brd2 bg-chip px-3.5 py-2.5 text-sm text-fg outline-none transition-colors duration-200 placeholder:text-muted/60 focus:border-muted"
            />
            <button
              type="button"
              disabled={pending || !anyRepo.trim()}
              onClick={() => addRepo(anyRepo, () => setAnyRepo(""))}
              className={smallButtonClass}
            >
              <PlusIcon size={14} />
              {busyRepo === anyRepo && pending ? "Looking up…" : "Add"}
            </button>
          </div>
        </Field>
        {lookupError && <p className="mt-2 text-[13px] text-red-500">{lookupError}</p>}

        {ownRepos.length > 0 && (
          <div className="mt-5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">
                Your repos ({pickable.length} not in the list)
              </span>
              <input
                type="text"
                value={filter}
                placeholder="Filter…"
                onChange={(e) => setFilter(e.target.value)}
                className="w-40 rounded-full border border-dashed border-brd2 bg-transparent px-3.5 py-1 text-[13px] outline-none transition-colors placeholder:text-muted/60 focus:border-muted"
              />
            </div>
            <div className="flex max-h-64 flex-col divide-y divide-brd2 overflow-y-auto rounded-[12px] border border-brd2">
              {pickable.length === 0 && (
                <div className="px-3.5 py-3 text-[13px] text-muted">No matching repos.</div>
              )}
              {pickable.map((repo) => (
                <div key={repo.repo} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium">
                      <span className="truncate">{repo.name}</span>
                      {repo.fork && (
                        <span className="rounded-full border border-brd2 px-2 text-[11px] text-muted">
                          fork
                        </span>
                      )}
                      <Stars count={repo.stars} />
                    </div>
                    {repo.description && (
                      <div className="truncate text-xs text-muted">{repo.description}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => addRepo(repo.repo)}
                    className={smallButtonClass}
                  >
                    <PlusIcon size={14} />
                    {busyRepo === repo.repo && pending ? "Adding…" : "Add"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* The list */}
      <SubHeading>
        {value.mode === "auto" ? "Fallback list" : "Projects shown, in order"}
      </SubHeading>
      <ListEditor<Project>
        items={value.items}
        onChange={setItems}
        blank={() => ({ name: "", description: "", tech: [], source: "manual" })}
        addLabel="Add custom project (not on GitHub)"
        render={(project, update) =>
          project.source === "github" && project.repo ? (
            <GithubItem
              project={project}
              live={liveRepos[repoKey(project.repo)]}
              update={update}
            />
          ) : (
            <ManualItem project={project} update={update} />
          )
        }
      />
    </div>
  );
}

/** A custom project: every field is hand-written. */
function ManualItem({
  project,
  update,
}: {
  project: Project;
  update: (patch: Partial<Project>) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Field label="Name">
        <TextInput value={project.name} onChange={(next) => update({ name: next })} />
      </Field>
      <Field label="Description">
        <MarkupTextArea value={project.description} rows={2} onChange={(next) => update({ description: next })} />
      </Field>
      <Field label="Tech">
        <ChipsEditor items={project.tech} onChange={(next) => update({ tech: next })} placeholder="Add tech…" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Repo URL (optional)">
          <TextInput value={project.url ?? ""} onChange={(next) => update({ url: next || undefined })} />
        </Field>
        <Field label="Homepage (optional)">
          <TextInput value={project.homepage ?? ""} onChange={(next) => update({ homepage: next || undefined })} />
        </Field>
      </div>
    </div>
  );
}

/**
 * A GitHub-tracked project: data comes from the repo; each field can be
 * overridden, and a blank override means "use GitHub's".
 */
function GithubItem({
  project,
  live,
  update,
}: {
  project: Project;
  live?: Project;
  update: (patch: Partial<Project>) => void;
}) {
  const fromGithub = resolveProject({ ...project, overrides: undefined }, live);
  const o = project.overrides ?? {};
  const setOverride = (patch: ProjectOverrides) => {
    const next: ProjectOverrides = { ...o, ...patch };
    for (const key of Object.keys(next) as (keyof ProjectOverrides)[]) {
      const v = next[key];
      if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) delete next[key];
    }
    update({ overrides: Object.keys(next).length ? next : undefined });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <a
          href={fromGithub.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 font-medium hover:underline"
        >
          <GithubIcon size={15} />
          {project.repo}
          <ArrowUpRightIcon size={13} className="opacity-45" />
        </a>
        <Stars count={fromGithub.stars} />
        <span className="text-xs text-muted">
          {live ? "Live from GitHub" : "GitHub unreachable — using the saved copy"} · leave a field
          blank to use GitHub’s value
        </span>
      </div>
      <Field label="Name">
        <TextInput
          value={o.name ?? ""}
          placeholder={fromGithub.name}
          onChange={(next) => setOverride({ name: next })}
        />
      </Field>
      <Field label="Description">
        <MarkupTextArea
          value={o.description ?? ""}
          rows={2}
          placeholder={fromGithub.description || "No description on GitHub — write one here"}
          onChange={(next) => setOverride({ description: next })}
        />
      </Field>
      <Field label={o.tech?.length ? "Tech (overriding GitHub)" : `Tech — from GitHub: ${fromGithub.tech.join(" · ") || "none"}`}>
        <ChipsEditor
          items={o.tech ?? []}
          onChange={(next) => setOverride({ tech: next })}
          placeholder="Override tech…"
        />
      </Field>
      <Field label="Homepage">
        <TextInput
          value={o.homepage ?? ""}
          placeholder={fromGithub.homepage || "https://… (optional)"}
          onChange={(next) => setOverride({ homepage: next })}
        />
      </Field>
    </div>
  );
}
