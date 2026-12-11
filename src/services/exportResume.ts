import type { ProjectItem, ProjectStructuredDraft, WorkspaceState } from '../domain/types';

export function formatStructuredDraftToMarkdown(draft: ProjectStructuredDraft): string {
  const lines: string[] = [];

  if (draft.background.trim()) {
    lines.push(`**项目背景**：${draft.background.trim()}`);
  }
  if (draft.architecture.trim()) {
    lines.push(`**核心架构与方案**：${draft.architecture.trim()}`);
  }
  const challenges = draft.challenges.map((c) => c.trim()).filter(Boolean);
  if (challenges.length > 0) {
    lines.push('**核心难点与工程权衡**：');
    for (const challenge of challenges) {
      lines.push(`- ${challenge}`);
    }
  }
  const outcomes = draft.outcomes.map((o) => o.trim()).filter(Boolean);
  if (outcomes.length > 0) {
    lines.push('**量化成果**：');
    for (const outcome of outcomes) {
      lines.push(`- ${outcome}`);
    }
  }
  const techStack = draft.techStack.map((t) => t.trim()).filter(Boolean);
  if (techStack.length > 0) {
    lines.push(`**技术栈**：${techStack.join(' / ')}`);
  }

  return lines.join('\n');
}

export function buildProjectDiffSummary(project: ProjectItem): {
  before: string;
  after: string;
  changed: boolean;
} {
  const before =
    project.originalText.trim() ||
    (project.source === 'added_by_name' ? '（新增项目，原简历无内容）' : '（原简历未填写详情）');

  const after = project.optimizedDraft
    ? formatStructuredDraftToMarkdown(project.optimizedDraft)
    : project.originalText.trim() || project.userHint.trim();

  const changed = Boolean(project.optimizedDraft) && before !== after;
  return { before, after, changed };
}

export function renderResumeMarkdown(state: WorkspaceState): string {
  const resume = state.originalResume;
  const sections: string[] = [];

  if (resume) {
    const titleName = resume.profile.name.trim() || '候选人简历';
    const metaParts = [
      resume.profile.targetTitle.trim(),
      resume.profile.yearsOfExperience.trim(),
      resume.profile.contact.trim(),
    ].filter(Boolean);

    const headerLines = [`# ${titleName}`];
    if (metaParts.length > 0) {
      headerLines.push('', metaParts.join(' | '));
    }
    sections.push(headerLines.join('\n'));
  } else {
    sections.push('# 个人简历');
  }

  const summary =
    state.tailoredDiff?.updatedSummary.trim() || resume?.profile.summary.trim() || '';
  if (summary) {
    sections.push(`## 个人总结\n\n${summary}`);
  }

  const skills =
    state.tailoredDiff && state.tailoredDiff.updatedSkills.length > 0
      ? state.tailoredDiff.updatedSkills
      : resume?.skills ?? [];
  if (skills.length > 0) {
    sections.push(`## 专业技能\n\n${skills.join(' · ')}`);
  }

  if (resume && resume.workExperiences.length > 0) {
    const workBlocks = resume.workExperiences.map((w) => {
      const headingParts = [w.company, w.role, w.period].map((s) => s.trim()).filter(Boolean);
      const body = w.summary.trim();
      return body ? `### ${headingParts.join(' | ')}\n\n${body}` : `### ${headingParts.join(' | ')}`;
    });
    sections.push(`## 工作经历\n\n${workBlocks.join('\n\n')}`);
  }

  const keptProjects = state.projects.filter((project) => project.decision === 'keep');
  if (keptProjects.length > 0) {
    const projectBlocks = keptProjects.map((project) => {
      const meta = [project.companyOrContext, project.role, project.period]
        .map((s) => s.trim())
        .filter(Boolean);
      const heading = meta.length > 0 ? `### ${project.name}（${meta.join(' | ')}）` : `### ${project.name}`;
      const body = project.optimizedDraft
        ? formatStructuredDraftToMarkdown(project.optimizedDraft)
        : project.originalText.trim() || project.userHint.trim();
      return body ? `${heading}\n\n${body}` : heading;
    });
    sections.push(`## 核心项目经历\n\n${projectBlocks.join('\n\n')}`);
  }

  if (resume && resume.education.length > 0) {
    const eduLines = resume.education.map((e) => {
      const head = [e.school, e.major, e.degree, e.period].map((s) => s.trim()).filter(Boolean).join(' | ');
      return e.highlights.trim() ? `- **${head}**\n  ${e.highlights.trim()}` : `- **${head}**`;
    });
    sections.push(`## 教育背景\n\n${eduLines.join('\n')}`);
  }

  if (resume && resume.extraNotes.trim()) {
    sections.push(`## 补充信息\n\n${resume.extraNotes.trim()}`);
  }

  return `${sections.join('\n\n')}\n`;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/markdown;charset=utf-8',
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('当前运行环境不支持浏览器文件下载。');
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportWorkspaceJson(
  state: WorkspaceState,
  options: { includeApiKey?: boolean } = {},
): string {
  const cloned: WorkspaceState = {
    ...state,
    settings: {
      ...state.settings,
      apiKey: options.includeApiKey ? state.settings.apiKey : '',
    },
  };
  return JSON.stringify(cloned, null, 2);
}
