import type { Project, ProjectsConfig, ProjectsMode } from "@/lib/types";

/**
 * Pure helpers for the Projects section, shared by the public page, the admin
 * editor and the CV sync so all three agree on what visitors see.
 */

export const PROJECT_MODES: ProjectsMode[] = ["auto", "curated", "manual"];

/**
 * Older content rows stored `projects` as a bare list (the fallback for live
 * GitHub). Read those as auto mode with that list, so nothing changes for
 * visitors until a mode is picked in the admin.
 */
export function normalizeProjects(value: unknown): ProjectsConfig {
  if (Array.isArray(value)) return { mode: "auto", items: value as Project[] };
  if (value && typeof value === "object") {
    const config = value as Partial<ProjectsConfig>;
    return {
      mode: PROJECT_MODES.includes(config.mode as ProjectsMode) ? config.mode! : "auto",
      items: Array.isArray(config.items) ? config.items : [],
    };
  }
  return { mode: "auto", items: [] };
}

export const repoKey = (repo: string) => repo.toLowerCase();

/** Repos the curated list needs live data for. */
export const trackedRepos = (items: Project[]) =>
  items.flatMap((item) => (item.source === "github" && item.repo ? [item.repo] : []));

/**
 * One list entry as shown: a GitHub entry takes the live data when there is
 * some, otherwise its saved copy, then any hand-written overrides on top.
 * Manual entries pass through untouched.
 */
export function resolveProject(item: Project, live?: Project): Project {
  if (item.source !== "github" || !item.repo) return item;
  const base = live ?? item;
  const o = item.overrides ?? {};
  return {
    name: o.name?.trim() || base.name,
    description: o.description?.trim() || base.description,
    tech: o.tech?.length ? o.tech : base.tech,
    url: base.url ?? `https://github.com/${item.repo}`,
    homepage: o.homepage?.trim() || base.homepage,
    stars: base.stars,
    source: "github",
    repo: item.repo,
  };
}

/**
 * The list visitors see, given the mode:
 * - auto:    the auto-fetched GitHub repos, or the list if GitHub gave nothing
 * - curated: the list with live GitHub data
 * - manual:  the list exactly as saved
 */
export function displayedProjects(
  config: ProjectsConfig,
  auto: Project[] | null,
  live: Record<string, Project>
): Project[] {
  switch (config.mode) {
    case "auto":
      return auto?.length ? auto : config.items.map((item) => resolveProject(item));
    case "curated":
      return config.items.map((item) =>
        resolveProject(item, item.repo ? live[repoKey(item.repo)] : undefined)
      );
    case "manual":
      return config.items.map((item) => resolveProject(item));
  }
}

/**
 * Copies fresh GitHub data into each entry's saved copy (keeping its
 * overrides), so the fallback is as recent as the last save.
 */
export function refreshSnapshots(items: Project[], live: Record<string, Project>): Project[] {
  return items.map((item) => {
    if (item.source !== "github" || !item.repo) return item;
    const fresh = live[repoKey(item.repo)];
    if (!fresh) return item;
    return {
      ...fresh,
      repo: item.repo,
      ...(item.overrides && Object.keys(item.overrides).length ? { overrides: item.overrides } : {}),
    };
  });
}
