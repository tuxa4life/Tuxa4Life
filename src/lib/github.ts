import { displayedProjects, trackedRepos } from "@/lib/projects";
import type { Project, ProjectsConfig } from "@/lib/types";

const REVALIDATE_SECONDS = 3600;

const REPO_FIELDS = `
  name nameWithOwner description url homepageUrl stargazerCount
  primaryLanguage { name }
  repositoryTopics(first: 5) { nodes { topic { name } } }
`;

interface GraphqlRepo {
  name: string;
  nameWithOwner: string;
  description: string | null;
  url: string;
  homepageUrl: string | null;
  stargazerCount: number;
  primaryLanguage: { name: string } | null;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
}

interface RestRepo {
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  stargazers_count: number;
  language: string | null;
  topics?: string[];
  fork: boolean;
  pushed_at: string;
}

/** A repo of your own, as listed in the admin's "Add from GitHub" picker. */
export interface RepoOption {
  repo: string;
  name: string;
  description: string;
  stars: number;
  fork: boolean;
}

const fromGraphql = (repo: GraphqlRepo): Project => ({
  name: repo.name,
  description: repo.description ?? "",
  tech: [
    ...(repo.primaryLanguage ? [repo.primaryLanguage.name] : []),
    ...repo.repositoryTopics.nodes.map((n) => n.topic.name),
  ].slice(0, 4),
  url: repo.url,
  homepage: repo.homepageUrl || undefined,
  stars: repo.stargazerCount,
  source: "github",
  repo: repo.nameWithOwner,
});

const fromRest = (repo: RestRepo): Project => ({
  name: repo.name,
  description: repo.description ?? "",
  tech: [...(repo.language ? [repo.language] : []), ...(repo.topics ?? [])].slice(0, 4),
  url: repo.html_url,
  homepage: repo.homepage || undefined,
  stars: repo.stargazers_count,
  source: "github",
  repo: repo.full_name,
});

/**
 * Accepts "owner/name", "github.com/owner/name" or a full GitHub URL
 * (with or without .git, trailing paths like /tree/main) and returns
 * "owner/name", or null when it doesn't look like a repo.
 */
export function parseRepo(input: string): string | null {
  const trimmed = input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?github\.com\//i, "");
  const match = trimmed.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/);
  return match ? `${match[1]}/${match[2]}` : null;
}

/**
 * Fetches the user's pinned repositories via the GitHub GraphQL API when a
 * GITHUB_TOKEN is available (pinned items are only exposed there). Without a
 * token, falls back to the public REST API: non-fork repos ranked by stars,
 * then recency. Returns null on total failure so callers can use manual
 * project content instead.
 */
export async function getGithubProjects(username: string): Promise<Project[] | null> {
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    const pinned = await fetchPinned(username, token);
    if (pinned?.length) return pinned;
  }
  return fetchPublicRepos(username);
}

async function graphql<T>(token: string, query: string, variables: object = {}): Promise<T | null> {
  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
      next: { revalidate: REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return (json?.data as T) ?? null;
  } catch {
    return null;
  }
}

async function fetchPinned(username: string, token: string): Promise<Project[] | null> {
  const data = await graphql<{ user: { pinnedItems: { nodes: (GraphqlRepo | null)[] } } | null }>(
    token,
    `query($login: String!) {
      user(login: $login) {
        pinnedItems(first: 6, types: REPOSITORY) {
          nodes { ... on Repository { ${REPO_FIELDS} } }
        }
      }
    }`,
    { login: username }
  );
  if (!data?.user) return null;
  // GitHub returns null for pins the token isn't allowed to read (e.g. repos
  // in an org that restricts token access) — skip those, keep the rest
  return data.user.pinnedItems.nodes.filter((repo) => repo !== null).map(fromGraphql);
}

async function fetchOwnRestRepos(username: string): Promise<RestRepo[] | null> {
  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed`,
      {
        headers: { Accept: "application/vnd.github+json" },
        next: { revalidate: REVALIDATE_SECONDS },
      }
    );
    if (!res.ok) return null;
    return (await res.json()) as RestRepo[];
  } catch {
    return null;
  }
}

async function fetchPublicRepos(username: string): Promise<Project[] | null> {
  const repos = await fetchOwnRestRepos(username);
  if (!repos) return null;
  return repos
    .filter((repo) => !repo.fork)
    .sort(
      (a, b) =>
        b.stargazers_count - a.stargazers_count ||
        Date.parse(b.pushed_at) - Date.parse(a.pushed_at)
    )
    .slice(0, 6)
    .map(fromRest);
}

/**
 * Live data for specific repos ("owner/name"), keyed by the lowercased
 * "owner/name" that was asked for. Repos that don't exist or can't be fetched
 * are simply missing from the result, so callers fall back to their saved copy.
 * With a token this is one GraphQL request; without, one REST call per repo.
 */
export async function getReposByName(repos: string[]): Promise<Record<string, Project>> {
  const wanted = [...new Set(repos.map((r) => r.toLowerCase()))].filter((r) => parseRepo(r) === r);
  if (wanted.length === 0) return {};

  const result: Record<string, Project> = {};
  const token = process.env.GITHUB_TOKEN;

  if (token) {
    const query = `query {
      ${wanted
        .map((full, i) => {
          const [owner, name] = full.split("/");
          return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${REPO_FIELDS} }`;
        })
        .join("\n")}
    }`;
    const data = await graphql<Record<string, GraphqlRepo | null>>(token, query);
    if (data) {
      wanted.forEach((full, i) => {
        const repo = data[`r${i}`];
        if (repo) result[full] = fromGraphql(repo);
      });
      return result;
    }
    // GraphQL failed outright (bad token, outage) — try the public API instead
  }

  await Promise.all(
    wanted.map(async (full) => {
      try {
        const res = await fetch(`https://api.github.com/repos/${full}`, {
          headers: { Accept: "application/vnd.github+json" },
          next: { revalidate: REVALIDATE_SECONDS },
        });
        if (res.ok) result[full] = fromRest((await res.json()) as RestRepo);
      } catch {
        // Missing from the result → caller uses the saved copy
      }
    })
  );
  return result;
}

/** All public repos owned by the user (forks included, flagged), most recently pushed first. */
export async function getOwnRepos(username: string): Promise<RepoOption[]> {
  const repos = await fetchOwnRestRepos(username);
  return (repos ?? []).map((repo) => ({
    repo: repo.full_name,
    name: repo.name,
    description: repo.description ?? "",
    stars: repo.stargazers_count,
    fork: repo.fork,
  }));
}

/**
 * Everything the Projects section needs from GitHub for the current mode —
 * manual mode makes no requests at all.
 */
export async function loadProjectData(config: ProjectsConfig, username: string) {
  const [auto, live] = await Promise.all([
    config.mode === "auto" ? getGithubProjects(username) : Promise.resolve(null),
    config.mode === "curated"
      ? getReposByName(trackedRepos(config.items))
      : Promise.resolve({} as Record<string, Project>),
  ]);
  return { auto, live, projects: displayedProjects(config, auto, live) };
}
