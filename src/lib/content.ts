import { createClient } from "@supabase/supabase-js";
import { defaultContent } from "@/content/defaults";
import { normalizeProjects } from "@/lib/projects";
import type { CvData, SiteContent } from "@/lib/types";

/**
 * Content is stored in Supabase as a key/value table (`site_content`),
 * one row per section, value as JSONB — editable straight from the
 * Supabase dashboard's table editor. Any missing row falls back to the
 * defaults, so the site renders fully even with an empty database.
 */
export async function getSiteContent(): Promise<SiteContent> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return defaultContent;

  try {
    const supabase = createClient(url, anonKey);
    const { data, error } = await supabase.from("site_content").select("key, value");
    if (error || !data) return defaultContent;

    const overrides = Object.fromEntries(data.map((row) => [row.key, row.value]));
    return upgrade({ ...defaultContent, ...overrides });
  } catch {
    return defaultContent;
  }
}

/**
 * Brings rows saved by older versions of the admin up to the current shapes:
 * `projects` used to be a bare list, and CV sections could sync from a
 * separate "projectsGithub" source that is now part of "projects".
 */
function upgrade(content: SiteContent): SiteContent {
  const cv: CvData = {
    ...content.cv,
    sections: content.cv.sections.map((section) =>
      (section.syncSource as string) === "projectsGithub"
        ? { ...section, syncSource: "projects" }
        : section
    ),
  };
  return { ...content, projects: normalizeProjects(content.projects), cv };
}
