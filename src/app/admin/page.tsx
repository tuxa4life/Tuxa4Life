import type { Metadata } from "next";
import { isAuthed } from "@/lib/admin/session";
import { getSiteContent } from "@/lib/content";
import { getGithubProjects, getOwnRepos, getReposByName } from "@/lib/github";
import { trackedRepos } from "@/lib/projects";
import AdminLogin from "@/components/admin/AdminLogin";
import AdminApp from "@/components/admin/AdminApp";

// Hidden door: not linked anywhere, and never indexed
export const metadata: Metadata = {
  title: "Admin — tuxa.ge",
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  if (!(await isAuthed())) return <AdminLogin />;

  const content = await getSiteContent();
  const username = content.profile.githubUsername;
  // Fetch all three regardless of mode, so switching modes in the editor
  // previews correctly before saving
  const [autoPreview, live, ownRepos] = await Promise.all([
    getGithubProjects(username),
    getReposByName(trackedRepos(content.projects.items)),
    getOwnRepos(username),
  ]);
  return (
    <AdminApp
      initialContent={content}
      autoPreview={autoPreview ?? []}
      liveRepos={live}
      ownRepos={ownRepos}
    />
  );
}
