import type { ProjectItem, WorkspaceState } from './types';

export function selectResumeContent(
  state: Pick<WorkspaceState, 'originalResume' | 'tailoredDiff' | 'projects'>,
) {
  const { originalResume: resume, tailoredDiff, projects } = state;
  const skills = tailoredDiff?.updatedSkills.map((skill) => skill.trim()).filter(Boolean);
  return {
    summary: tailoredDiff?.updatedSummary.trim() || resume?.profile.summary.trim() || '',
    skills: skills?.length ? skills : (resume?.skills ?? []),
    keptProjects: projects.filter((project) => project.decision === 'keep'),
  };
}

// Keep the original header for DOCX matching, but avoid repeating it in rendered content.
export function projectBody(project: ProjectItem): string {
  const text = project.originalText.trim();
  const [first, ...rest] = text.split(/\r?\n/);
  const header = cleanProjectHeader(first);
  const name = project.name.trim();
  if (!name || !header.startsWith(name)) return text;
  const metadata = [project.companyOrContext, project.role, project.period].map((s) => s.trim());
  const suffix = header.slice(name.length).split(/[|｜\t]+|\s{2,}/).map((s) => s.trim());
  if (suffix.some((part) => part && !metadata.includes(part))) return text;
  return rest.join('\n').trimEnd();
}

export function needsVerification(project: ProjectItem): boolean {
  const draft = project.optimizedDraft;
  if (draft?.metricsToVerify.some((metric) => metric.trim())) return true;
  const lines = draft
    ? [draft.background, draft.architecture, ...draft.challenges, ...draft.outcomes, ...draft.techStack]
    : [project.originalText];
  return lines.some((line) => /[\[【]\s*待(?:核实|确认)/.test(line));
}

export function cleanProjectHeader(rawHeader: string): string {
  return rawHeader
    .trim()
    .replace(/^#{2,5}\s+/, '')
    .replace(/^(?:\d+[.、)）]|[一二三四五六七八九十]+、|项目\s*[一二三四五六七八九十\d]+\s*[：:]?)\s*/, '')
    .replace(/^【([^】]+)】/, '$1')
    .trim();
}
