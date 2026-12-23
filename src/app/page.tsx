import Site from "@/components/Site";
import { getSiteContent } from "@/lib/content";
import { loadProjectData } from "@/lib/github";

// Re-fetch content and GitHub projects at most once an hour
export const revalidate = 3600;

export default async function Page() {
  const content = await getSiteContent();
  const { projects } = await loadProjectData(content.projects, content.profile.githubUsername);

  return <Site content={content} projects={projects} />;
}
