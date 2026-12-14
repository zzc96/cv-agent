/// <reference types="vite/client" />
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCopy,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FileDiff,
  FileDown,
  LayoutTemplate,
  Loader2,
  Printer,
  Sparkles,
} from 'lucide-react';
import { normalizeLayoutProfile } from '../domain/layoutDefaults';
import type {
  LayoutColumnMode,
  LayoutDensity,
  LayoutDividerStyle,
  LayoutFontFamily,
  LayoutHeaderStyle,
  ResumeLayoutProfile,
  ResumeSectionId,
  TailoredSummaryDiff,
  WorkspaceState,
  WorkspaceStep,
} from '../domain/types';
import { tailorSummaryAndSkillsWithLlm } from '../services/agentWorkflows';
import { downloadBlobFile, exportPreservedDocx } from '../services/docxPreserver';
import {
  buildProjectDiffSummary,
  downloadTextFile,
  exportWorkspaceJson,
  renderResumeMarkdown,
} from '../services/exportResume';
import { loadOriginalSourceFile } from '../services/sourceFileStore';

interface ResumeDiffExportStepProps {
  state: WorkspaceState;
  onSetTailoredDiff: (diff: TailoredSummaryDiff | null) => void;
  onUpdateLayoutProfile: (patch: Partial<ResumeLayoutProfile>) => void;
  onNavigate: (step: WorkspaceStep) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ViewMode = 'diff' | 'preview';

const ACCENT_SWATCHES = ['#171717', '#0f766e', '#1d4ed8', '#334155', '#7c2d12'] as const;

const SECTION_DEFAULT_LABELS: Record<ResumeSectionId, string> = {
  summary: '个人总结',
  skills: '专业技能',
  work: '工作经历',
  projects: '核心项目经历',
  education: '教育背景',
  extra: '补充信息',
};

function OriginalPdfReferencePane({
  fileName,
  onMissingPdf,
}: {
  fileName: string;
  onMissingPdf: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onMissingPdfRef = useRef(onMissingPdf);
  onMissingPdfRef.current = onMissingPdf;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const renderTasks: Array<{ cancel: () => void }> = [];
    let loadedDoc: { destroy: () => Promise<void> } | null = null;

    async function renderOriginalPdf() {
      setLoading(true);
      setError(null);
      try {
        const stored = await loadOriginalSourceFile();
        if (cancelled) return;
        if (!stored || stored.format !== 'pdf') {
          setError('未找到原版 PDF 缓存，请返回第 1 步重新上传。');
          onMissingPdfRef.current();
          return;
        }

        const [pdfjs, workerModule] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

        const loadingTask = pdfjs.getDocument({ data: new Uint8Array(stored.buffer.slice(0)) });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) {
          void pdfDoc.destroy();
          return;
        }
        loadedDoc = pdfDoc;
        setPageCount(pdfDoc.numPages);

        const container = containerRef.current;
        if (!container) return;
        container.innerHTML = '';

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) break;

          const viewport = page.getViewport({ scale: 1.5 });
          const wrapper = document.createElement('div');
          wrapper.className = 'space-y-1.5';

          if (pdfDoc.numPages > 1) {
            const label = document.createElement('div');
            label.className = 'text-center font-mono text-[11px] text-[#57534e]';
            label.textContent = `原版 PDF · 第 ${pageNum} / ${pdfDoc.numPages} 页`;
            wrapper.appendChild(label);
          }

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.className = 'block h-auto w-full rounded-lg border border-[#e5e5e0] bg-white shadow-xs';
          wrapper.appendChild(canvas);
          container.appendChild(wrapper);

          const task = page.render({ canvas, viewport });
          renderTasks.push(task);
          await task.promise;
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === 'RenderingCancelledException') return;
        setError(err instanceof Error ? err.message : '原版 PDF 渲染失败。');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void renderOriginalPdf();

    return () => {
      cancelled = true;
      for (const task of renderTasks) {
        try {
          task.cancel();
        } catch {
          // Ignore cancellation errors on unmount.
        }
      }
      if (loadedDoc) {
        void loadedDoc.destroy();
      }
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [fileName]);

  return (
    <aside className="no-print rounded-xl border border-[#e5e5e0] bg-[#faf9f6] p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#e5e5e0] pb-2.5">
        <div className="flex items-center gap-2">
          <Columns2 className="h-4 w-4 text-[#0f766e]" />
          <span className="text-xs font-semibold text-[#171717]">原版 PDF 对照</span>
          {fileName && (
            <span className="max-w-[200px] truncate text-[11px] text-[#57534e]">{fileName}</span>
          )}
        </div>
        {pageCount > 0 && (
          <span className="font-mono text-[11px] text-[#57534e]">共 {pageCount} 页</span>
        )}
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#57534e]">
          <Loader2 className="h-4 w-4 animate-spin text-[#0f766e]" />
          <span>正在渲染原版 PDF 页面...</span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#fecdd3] bg-[#fff1f2] p-3 text-xs text-[#be123c]">
          {error}
        </div>
      )}

      <div
        ref={containerRef}
        className="max-h-[1180px] space-y-4 overflow-y-auto pr-1"
      />
    </aside>
  );
}

export function ResumeDiffExportStep({
  state,
  onSetTailoredDiff,
  onUpdateLayoutProfile,
  onNavigate,
  onNotify,
}: ResumeDiffExportStepProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('diff');
  const [tailoring, setTailoring] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [compareOriginalPdf, setCompareOriginalPdf] = useState(false);

  const resume = state.originalResume;
  const layout = normalizeLayoutProfile(state.layoutProfile);
  const activeJd = state.jds.find((jd) => jd.id === state.activeJdId) ?? null;
  const keptProjects = state.projects.filter((p) => p.decision === 'keep');
  const pendingProjects = state.projects.filter((p) => p.decision === 'pending');
  const droppedProjects = state.projects.filter((p) => p.decision === 'drop');

  const unverifiedCount = keptProjects.reduce((acc, project) => {
    const draft = project.optimizedDraft;
    if (!draft) return acc;
    const text = [draft.background, draft.architecture, ...draft.challenges, ...draft.outcomes].join('\n');
    const matches = text.match(/[\[【]\s*待(?:核实|确认)/g);
    return acc + (matches?.length ?? 0);
  }, 0);

  const effectiveSummary =
    state.tailoredDiff?.updatedSummary.trim() || resume?.profile.summary.trim() || '';
  const effectiveSkills =
    state.tailoredDiff && state.tailoredDiff.updatedSkills.length > 0
      ? state.tailoredDiff.updatedSkills
      : (resume?.skills ?? []);

  async function handleTailorSummary() {
    if (!resume) {
      onNotify('请先在第 1 步导入原始简历。', 'error');
      return;
    }
    setTailoring(true);
    try {
      const diff = await tailorSummaryAndSkillsWithLlm(state.settings, {
        resume,
        keptProjects,
        track: state.targetTrack,
        jd: activeJd,
      });
      onSetTailoredDiff(diff);
      onNotify('已结合保留项目与目标岗位完成个人摘要与技能重排。', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '优化个人摘要与技能失败。', 'error');
    } finally {
      setTailoring(false);
    }
  }

  async function handleExportPreservedDocx() {
    setExportingDocx(true);
    try {
      const stored = await loadOriginalSourceFile();
      if (!stored || stored.format !== 'docx') {
        onUpdateLayoutProfile({ preservedDocxAvailable: false });
        onNotify(
          '未找到原始 .docx 文件缓存（可能已清理浏览器数据），请返回第 1 步重新上传原 Word 文件。',
          'error',
        );
        return;
      }

      const result = await exportPreservedDocx(stored.buffer, state);
      const nameSlug = (resume?.profile.name || 'resume').replace(/\s+/g, '_');
      downloadBlobFile(`${nameSlug}_优化简历.docx`, result.blob);

      const { report } = result;
      const summaryParts: string[] = [];
      if (report.patchedSections.length > 0) {
        const labels = report.patchedSections.map(
          (sec) => layout.sectionTitles[sec] || SECTION_DEFAULT_LABELS[sec],
        );
        summaryParts.push(`已原地更新板块：${labels.join('、')}`);
      }
      const projectOps: string[] = [];
      if (report.updatedProjects.length > 0) {
        projectOps.push(`更新 ${report.updatedProjects.length} 个项目`);
      }
      if (report.removedProjects.length > 0) {
        projectOps.push(`剔除 ${report.removedProjects.length} 个项目`);
      }
      if (report.addedProjects.length > 0) {
        projectOps.push(`新增 ${report.addedProjects.length} 个项目`);
      }
      if (projectOps.length > 0) {
        summaryParts.push(projectOps.join('、'));
      }
      if (report.warnings.length > 0) {
        summaryParts.push(`提示：${report.warnings.join('；')}`);
      }

      const detail =
        summaryParts.length > 0
          ? summaryParts.join('；')
          : '已保留原文档全部样式与结构导出 .docx。';
      onNotify(`原排版 Word (.docx) 已导出：${detail}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导出原排版 Word (.docx) 失败。', 'error');
    } finally {
      setExportingDocx(false);
    }
  }

  function handleDownloadMarkdown() {
    const md = renderResumeMarkdown(state);
    const nameSlug = (resume?.profile.name || 'resume').replace(/\s+/g, '_');
    downloadTextFile(`${nameSlug}_cv_agent.md`, md, 'text/markdown;charset=utf-8');
    onNotify('Markdown 简历已开始下载。', 'success');
  }

  async function handleCopyMarkdown() {
    try {
      await navigator.clipboard.writeText(renderResumeMarkdown(state));
      onNotify('Markdown 简历已复制到剪贴板。', 'success');
    } catch {
      onNotify('浏览器未授予剪贴板权限，请使用「下载 Markdown」。', 'error');
    }
  }

  function handleBackupJson() {
    const json = exportWorkspaceJson(state, { includeApiKey: false });
    const nameSlug = (resume?.profile.name || 'workspace').replace(/\s+/g, '_');
    downloadTextFile(`${nameSlug}_backup.json`, json, 'application/json;charset=utf-8');
    onNotify('工作台 JSON 备份已下载（已自动移除 API Key）。', 'success');
  }

  function handlePrintPdf() {
    window.print();
  }

  function handleMoveSection(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= layout.sectionOrder.length) return;
    const nextOrder = [...layout.sectionOrder];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);
    onUpdateLayoutProfile({ sectionOrder: nextOrder });
  }

  function handleToggleSidebarSection(sectionId: ResumeSectionId) {
    const inSidebar = layout.sidebarSections.includes(sectionId);
    if (inSidebar) {
      if (layout.sidebarSections.length <= 1) {
        onNotify('双栏模式下左侧栏至少需保留 1 个板块。', 'info');
        return;
      }
      onUpdateLayoutProfile({
        sidebarSections: layout.sidebarSections.filter((id) => id !== sectionId),
      });
    } else {
      if (layout.sidebarSections.length >= layout.sectionOrder.length - 1) {
        onNotify('双栏模式下右侧主栏至少需保留 1 个板块。', 'info');
        return;
      }
      onUpdateLayoutProfile({
        sidebarSections: [...layout.sidebarSections, sectionId],
      });
    }
  }

  if (!resume && state.projects.length === 0) {
    return (
      <div className="no-print flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6d3cd] bg-white p-8 text-center">
        <p className="text-sm font-semibold text-[#171717]">还没有可对比或导出的简历内容</p>
        <p className="mt-1 text-xs text-[#57534e]">请先在第 1 步导入原始简历或加载示例体验。</p>
        <button
          type="button"
          onClick={() => onNavigate('intake')}
          className="mt-4 rounded-lg bg-[#0f766e] px-4 py-2 text-xs font-medium text-white hover:bg-[#115e59]"
        >
          前往第 1 步
        </button>
      </div>
    );
  }

  const accentColor = /^#[0-9a-fA-F]{6}$/.test(layout.accentColor)
    ? layout.accentColor
    : '#171717';
  const bandBgColor = `${accentColor}14`;

  const sourceBadgeText =
    layout.sourceFormat === 'docx'
      ? `来源：${layout.sourceFileName || '原 Word (.docx)'}`
      : layout.sourceFormat === 'pdf'
        ? `来源：${layout.sourceFileName || '原 PDF (.pdf)'}`
        : layout.sourceFormat === 'markdown'
          ? `来源：${layout.sourceFileName || 'Markdown 文本'}`
          : '来源：文本解析';

  function renderSectionHeading(title: string) {
    switch (layout.dividerStyle) {
      case 'left_bar':
        return (
          <h2
            className="pl-2 text-[1.02em] font-bold tracking-wider uppercase"
            style={{ borderLeft: `3px solid ${accentColor}`, color: accentColor }}
          >
            {title}
          </h2>
        );
      case 'band':
        return (
          <h2
            className="px-2.5 py-1 text-[1.02em] font-bold tracking-wider uppercase"
            style={{
              backgroundColor: bandBgColor,
              borderLeft: `3px solid ${accentColor}`,
              color: accentColor,
            }}
          >
            {title}
          </h2>
        );
      case 'minimal':
        return (
          <h2
            className="text-[1.02em] font-bold tracking-wider uppercase"
            style={{ color: accentColor }}
          >
            {title}
          </h2>
        );
      case 'underline':
      default:
        return (
          <h2
            className="border-b pb-1 text-[1.02em] font-bold tracking-wider uppercase"
            style={{ borderColor: accentColor, color: accentColor }}
          >
            {title}
          </h2>
        );
    }
  }

  function renderResumeHeader() {
    const displayName = resume?.profile.name.trim() || '候选人简历';
    const targetTitle = resume?.profile.targetTitle?.trim() || '';
    const years = resume?.profile.yearsOfExperience?.trim() || '';
    const contact = resume?.profile.contact?.trim() || '';

    if (layout.headerStyle === 'center') {
      return (
        <header className="border-b-2 pb-4 text-center" style={{ borderColor: accentColor }}>
          <h1 className="text-[1.9em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="mt-1 text-[1.12em] font-semibold" style={{ color: accentColor }}>
              {targetTitle}
            </div>
          )}
          {(years || contact) && (
            <div className="mt-1.5 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
              {years && <span>{years}</span>}
              {contact && <span>{contact}</span>}
            </div>
          )}
        </header>
      );
    }

    if (layout.headerStyle === 'left') {
      return (
        <header className="border-b-2 pb-4 text-left" style={{ borderColor: accentColor }}>
          <h1 className="text-[1.9em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="mt-1 text-[1.12em] font-semibold" style={{ color: accentColor }}>
              {targetTitle}
            </div>
          )}
          {(years || contact) && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
              {years && <span>{years}</span>}
              {contact && <span>{contact}</span>}
            </div>
          )}
        </header>
      );
    }

    return (
      <header className="border-b-2 pb-4" style={{ borderColor: accentColor }}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-[1.9em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="text-[1.12em] font-semibold" style={{ color: accentColor }}>
              {targetTitle}
            </div>
          )}
        </div>
        {(years || contact) && (
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
            {years && <span>{years}</span>}
            {contact && <span>{contact}</span>}
          </div>
        )}
      </header>
    );
  }

  function renderSectionById(sectionId: ResumeSectionId) {
    const title = layout.sectionTitles[sectionId] || SECTION_DEFAULT_LABELS[sectionId];

    switch (sectionId) {
      case 'summary':
        if (!effectiveSummary) return null;
        return (
          <section key="summary">
            {renderSectionHeading(title)}
            <p className="mt-2 whitespace-pre-wrap text-[#292524]">{effectiveSummary}</p>
          </section>
        );

      case 'skills':
        if (effectiveSkills.length === 0) return null;
        return (
          <section key="skills">
            {renderSectionHeading(title)}
            <p className="mt-2 text-[#292524]">{effectiveSkills.join('  ·  ')}</p>
          </section>
        );

      case 'work':
        if (!resume || resume.workExperiences.length === 0) return null;
        return (
          <section key="work">
            {renderSectionHeading(title)}
            <div className="mt-2.5 space-y-3">
              {resume.workExperiences.map((work) => (
                <div key={work.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-semibold text-[#171717]">
                      {work.company}
                      {work.role && (
                        <span className="ml-2 font-normal text-[#57534e]">| {work.role}</span>
                      )}
                    </div>
                    {work.period && (
                      <span className="font-mono text-[0.9em] text-[#57534e]">{work.period}</span>
                    )}
                  </div>
                  {work.summary && (
                    <p className="mt-1 whitespace-pre-wrap text-[#292524]">{work.summary}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        );

      case 'projects':
        if (keptProjects.length === 0) return null;
        return (
          <section key="projects">
            {renderSectionHeading(title)}
            <div className="mt-2.5 space-y-3.5">
              {keptProjects.map((project) => (
                <article key={project.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[1.06em] font-semibold text-[#171717]">
                      {project.name}
                      {(project.companyOrContext || project.role) && (
                        <span className="ml-2 text-[0.94em] font-normal text-[#57534e]">
                          {[project.companyOrContext, project.role].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </h3>
                    {project.period && (
                      <span className="font-mono text-[0.9em] text-[#57534e]">
                        {project.period}
                      </span>
                    )}
                  </div>

                  {project.optimizedDraft ? (
                    <div className="space-y-1.5 text-[#292524]">
                      {project.optimizedDraft.background.trim() && (
                        <p>
                          <strong className="font-semibold text-[#171717]">项目背景：</strong>
                          {project.optimizedDraft.background.trim()}
                        </p>
                      )}
                      {project.optimizedDraft.architecture.trim() && (
                        <p>
                          <strong className="font-semibold text-[#171717]">核心架构与方案：</strong>
                          {project.optimizedDraft.architecture.trim()}
                        </p>
                      )}
                      {project.optimizedDraft.challenges.some((c) => c.trim()) && (
                        <div>
                          <strong className="font-semibold text-[#171717]">核心难点与权衡：</strong>
                          <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                            {project.optimizedDraft.challenges
                              .filter((c) => c.trim())
                              .map((c, idx) => (
                                <li key={idx}>{c.trim()}</li>
                              ))}
                          </ul>
                        </div>
                      )}
                      {project.optimizedDraft.outcomes.some((o) => o.trim()) && (
                        <div>
                          <strong className="font-semibold text-[#171717]">工程与业务成果：</strong>
                          <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                            {project.optimizedDraft.outcomes
                              .filter((o) => o.trim())
                              .map((o, idx) => (
                                <li key={idx}>{o.trim()}</li>
                              ))}
                          </ul>
                        </div>
                      )}
                      {project.optimizedDraft.techStack.length > 0 && (
                        <p className="text-[0.92em] text-[#57534e]">
                          <strong className="font-semibold text-[#171717]">技术栈：</strong>
                          {project.optimizedDraft.techStack.join(' / ')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-[#292524]">
                      {project.originalText.trim() || project.userHint.trim()}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        );

      case 'education':
        if (!resume || resume.education.length === 0) return null;
        return (
          <section key="education">
            {renderSectionHeading(title)}
            <div className="mt-2 space-y-2">
              {resume.education.map((edu) => (
                <div key={edu.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-[#171717]">
                      {[edu.school, edu.major, edu.degree].filter(Boolean).join(' · ')}
                    </span>
                    {edu.period && (
                      <span className="font-mono text-[0.9em] text-[#57534e]">{edu.period}</span>
                    )}
                  </div>
                  {edu.highlights && (
                    <p className="mt-0.5 text-[0.92em] text-[#57534e]">{edu.highlights}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        );

      case 'extra':
        if (!resume || !resume.extraNotes.trim()) return null;
        return (
          <section key="extra">
            {renderSectionHeading(title)}
            <p className="mt-2 whitespace-pre-wrap text-[#292524]">{resume.extraNotes.trim()}</p>
          </section>
        );
    }
  }

  const sidebarSet = new Set<ResumeSectionId>(layout.sidebarSections);
  const sidebarOrder = layout.sectionOrder.filter((id) => sidebarSet.has(id));
  const mainOrder = layout.sectionOrder.filter((id) => !sidebarSet.has(id));

  return (
    <div className="space-y-5">
      {/* Action Bar */}
      <section className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5e5e0] bg-white p-4">
        {/* View Mode Toggle */}
        <div className="inline-flex rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('diff')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'diff'
                ? 'bg-white text-[#171717] shadow-xs'
                : 'text-[#57534e] hover:text-[#171717]'
            }`}
          >
            <FileDiff className="h-3.5 w-3.5 text-[#0f766e]" />
            <span>修改差异对比 (Diff)</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'preview'
                ? 'bg-white text-[#171717] shadow-xs'
                : 'text-[#57534e] hover:text-[#171717]'
            }`}
          >
            <Eye className="h-3.5 w-3.5 text-[#0f766e]" />
            <span>A4 简历预览 (打印版)</span>
          </button>
        </div>

        {/* Export & AI Tailor Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTailorSummary}
            disabled={tailoring || !resume}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f766e]/30 bg-[#0f766e]/8 px-3.5 py-2 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/14 disabled:opacity-50"
          >
            {tailoring ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{tailoring ? '正在优化摘要与技能...' : 'AI 按目标岗位优化摘要与技能'}</span>
          </button>

          {layout.preservedDocxAvailable && (
            <button
              type="button"
              onClick={() => void handleExportPreservedDocx()}
              disabled={exportingDocx}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:bg-[#115e59] disabled:opacity-60"
            >
              {exportingDocx ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              <span>{exportingDocx ? '正在写入原排版 Word...' : '导出原排版 Word (.docx)'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#292524]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>导出 / 打印 PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
          >
            <Download className="h-3.5 w-3.5 text-[#0f766e]" />
            <span>下载 Markdown</span>
          </button>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
          >
            <ClipboardCopy className="h-3.5 w-3.5 text-[#57534e]" />
            <span>复制 Markdown</span>
          </button>

          <button
            type="button"
            onClick={handleBackupJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
          >
            <FileCode2 className="h-3.5 w-3.5 text-[#57534e]" />
            <span>备份 JSON</span>
          </button>
        </div>
      </section>

      {/* Pre-export advisory alerts */}
      {(pendingProjects.length > 0 || unverifiedCount > 0) && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-xs text-[#b45309]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              导出前提醒：
              {pendingProjects.length > 0 && (
                <span>仍有 {pendingProjects.length} 个项目待确认去留（当前导出仅包含已确认保留项目）；</span>
              )}
              {unverifiedCount > 0 && (
                <span>保留项目中还有 {unverifiedCount} 处 [待核实] 指标占位，建议替换后再投递。</span>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="rounded border border-[#b45309]/40 bg-white px-2.5 py-1 text-[11px] font-medium text-[#b45309] hover:bg-[#fef3c7]"
          >
            返回第 3 步核对
          </button>
        </div>
      )}

      {/* Diff Mode */}
      {viewMode === 'diff' && (
        <div className="no-print space-y-6">
          {/* Summary & Skills Before/After */}
          <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#171717]">个人摘要与技能清单对比</h3>
              {state.tailoredDiff && (
                <button
                  type="button"
                  onClick={() => onSetTailoredDiff(null)}
                  className="text-xs text-[#57534e] hover:text-[#be123c]"
                >
                  恢复为原始摘要与技能
                </button>
              )}
            </div>

            {state.tailoredDiff ? (
              <div className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-4">
                    <div className="mb-1.5 text-[11px] font-semibold text-[#57534e]">修改前（原简历）</div>
                    <p className="text-xs leading-relaxed text-[#57534e]">
                      {state.tailoredDiff.originalSummary || '（原简历未填写个人摘要）'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {state.tailoredDiff.originalSkills.map((s, idx) => (
                        <span
                          key={`${s}-${idx}`}
                          className="rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[11px] text-[#57534e]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#a7f3d0] bg-[#ecfdf5]/50 p-4">
                    <div className="mb-1.5 text-[11px] font-semibold text-[#047857]">修改后（定向优化）</div>
                    <p className="text-xs leading-relaxed text-[#171717]">
                      {state.tailoredDiff.updatedSummary}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {state.tailoredDiff.updatedSkills.map((s, idx) => (
                        <span
                          key={`${s}-${idx}`}
                          className="rounded border border-[#0f766e]/25 bg-white px-2 py-0.5 text-[11px] font-medium text-[#0f766e]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {state.tailoredDiff.changeNotes.length > 0 && (
                  <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3.5">
                    <div className="mb-1 text-[11px] font-semibold text-[#171717]">调整说明</div>
                    <ul className="space-y-1 text-xs text-[#57534e]">
                      {state.tailoredDiff.changeNotes.map((note, idx) => (
                        <li key={`${idx}-${note.slice(0, 20)}`}>· {note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#57534e]">
                当前尚未生成定向摘要与技能改版，导出将沿用原始简历内容。可点击上方「AI 按目标岗位优化摘要与技能」一键重排。
              </p>
            )}
          </section>

          {/* Included vs Excluded Projects Ledger */}
          <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-[#171717]">项目收录与排除台账</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-[#a7f3d0] bg-[#ecfdf5]/40 p-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#047857]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>收录至新版简历（{keptProjects.length}）</span>
                </div>
                <ul className="space-y-1.5 text-xs text-[#171717]">
                  {keptProjects.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span>· {p.name}</span>
                      <span className="text-[11px] text-[#047857]">
                        {p.optimizedDraft ? '已结构化重构' : '保留原文'}
                      </span>
                    </li>
                  ))}
                  {keptProjects.length === 0 && (
                    <li className="text-[#57534e]">暂无保留项目</li>
                  )}
                </ul>
              </div>

              <div className="rounded-lg border border-[#fecdd3] bg-[#fff1f2]/50 p-4">
                <div className="mb-2 text-xs font-semibold text-[#be123c]">
                  经你确认不放入新简历（{droppedProjects.length}）
                </div>
                <ul className="space-y-1.5 text-xs text-[#57534e]">
                  {droppedProjects.map((p) => (
                    <li key={p.id}>
                      <span className="font-medium text-[#171717] line-through">{p.name}</span>
                      {p.audit?.rationale && (
                        <span className="block text-[11px] text-[#be123c]">
                          原因：{p.audit.rationale}
                        </span>
                      )}
                    </li>
                  ))}
                  {droppedProjects.length === 0 && (
                    <li>当前没有已排除的项目。</li>
                  )}
                </ul>
              </div>
            </div>
          </section>

          {/* Per-Project Side-by-Side Diff */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-[#171717]">
              保留项目逐项修改对比（{keptProjects.length}）
            </h3>
            {keptProjects.map((project) => {
              const diff = buildProjectDiffSummary(project);
              return (
                <article
                  key={project.id}
                  className="rounded-xl border border-[#e5e5e0] bg-white p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold text-[#171717]">{project.name}</h4>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          diff.changed
                            ? 'bg-[#0f766e]/10 text-[#0f766e]'
                            : 'bg-[#faf9f6] text-[#57534e]'
                        }`}
                      >
                        {diff.changed ? '已深度重构' : '未改动'}
                      </span>
                    </div>
                    <span className="text-xs text-[#57534e]">
                      {[project.companyOrContext, project.role, project.period]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3.5">
                      <div className="mb-1.5 text-[11px] font-semibold text-[#57534e]">
                        Before · 原简历文本
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#57534e]">
                        {diff.before}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-[#0f766e]/25 bg-[#0f766e]/[0.03] p-3.5">
                      <div className="mb-1.5 text-[11px] font-semibold text-[#0f766e]">
                        After · 新版结构化内容
                      </div>
                      {project.optimizedDraft ? (
                        <div className="space-y-2 text-xs leading-relaxed text-[#171717]">
                          {project.optimizedDraft.background && (
                            <p>
                              <span className="font-semibold">项目背景：</span>
                              {project.optimizedDraft.background}
                            </p>
                          )}
                          {project.optimizedDraft.architecture && (
                            <p>
                              <span className="font-semibold">核心方案与选型：</span>
                              {project.optimizedDraft.architecture}
                            </p>
                          )}
                          {project.optimizedDraft.challenges.length > 0 && (
                            <div>
                              <div className="font-semibold">落地难点与解法：</div>
                              <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                                {project.optimizedDraft.challenges.map((c, idx) => (
                                  <li key={`${idx}-${c.slice(0, 16)}`}>{c}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {project.optimizedDraft.outcomes.length > 0 && (
                            <div>
                              <div className="font-semibold">工程与业务结果：</div>
                              <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                                {project.optimizedDraft.outcomes.map((o, idx) => (
                                  <li key={`${idx}-${o.slice(0, 16)}`}>{o}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {project.optimizedDraft.techStack.length > 0 && (
                            <p className="text-[#57534e]">
                              <span className="font-semibold text-[#171717]">技术栈：</span>
                              {project.optimizedDraft.techStack.join(' / ')}
                            </p>
                          )}
                        </div>
                      ) : (
                        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#171717]">
                          {diff.after}
                        </pre>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      )}

      {/* Layout Fidelity & Customization Bar (visible in preview mode only) */}
      {viewMode === 'preview' && (
        <section className="no-print space-y-3.5 rounded-xl border border-[#e5e5e0] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0efea] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-[#0f766e]" />
              <h3 className="text-xs font-semibold text-[#171717]">原简历排版还原</h3>
              <span className="rounded bg-[#faf9f6] px-2 py-0.5 text-[11px] font-medium text-[#57534e] ring-1 ring-[#e5e5e0]">
                {sourceBadgeText}
              </span>
            </div>

            {layout.preservedPdfAvailable && (
              <button
                type="button"
                onClick={() => setCompareOriginalPdf((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  compareOriginalPdf
                    ? 'border-[#0f766e] bg-[#0f766e] text-white'
                    : 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717] hover:bg-white'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>{compareOriginalPdf ? '关闭原版 PDF 对照' : '对照原版 PDF'}</span>
              </button>
            )}
          </div>

          {layout.detectedNotes.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#57534e]">
              {layout.detectedNotes.map((note, idx) => (
                <span key={`${idx}-${note.slice(0, 16)}`}>· {note}</span>
              ))}
            </div>
          )}

          {layout.sourceFormat === 'pdf' && (
            <p className="rounded-lg border border-[#fde68a]/80 bg-[#fffbeb]/70 px-3 py-2 text-[11px] leading-relaxed text-[#92400e]">
              PDF 为固定坐标格式，系统已自动提取原版式特征（栏数、板块顺序、标题、主题色与字体）套用到 A4 导出，支持下方微调并与原 PDF 对照。如需 100% 像素级原模板，可上传原 .docx 文件。
            </p>
          )}

          {/* Live 1-click Layout Controls */}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {/* Column Mode */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">栏数</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'single', label: '单栏' },
                    { id: 'two_column', label: '双栏' },
                  ] as Array<{ id: LayoutColumnMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ columnMode: opt.id })}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      layout.columnMode === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Header Style */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">页眉</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'split', label: '左右分布' },
                    { id: 'center', label: '居中' },
                    { id: 'left', label: '左对齐' },
                  ] as Array<{ id: LayoutHeaderStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ headerStyle: opt.id })}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      layout.headerStyle === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Divider Style */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">标题样式</span>
              <div className="inline-flex flex-wrap rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'underline', label: '下划线' },
                    { id: 'left_bar', label: '左侧色条' },
                    { id: 'band', label: '色块背景' },
                    { id: 'minimal', label: '极简' },
                  ] as Array<{ id: LayoutDividerStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ dividerStyle: opt.id })}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      layout.dividerStyle === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Font Family */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">字体</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'sans', label: '黑体 (无衬线)' },
                    { id: 'serif', label: '宋体 (衬线)' },
                  ] as Array<{ id: LayoutFontFamily; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ fontFamily: opt.id })}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      layout.fontFamily === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Density */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">紧凑度</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'compact', label: '紧凑' },
                    { id: 'standard', label: '标准' },
                    { id: 'spacious', label: '舒展' },
                  ] as Array<{ id: LayoutDensity; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ density: opt.id })}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      layout.density === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Accent Color */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">主题色</span>
              <div className="flex items-center gap-1.5">
                {ACCENT_SWATCHES.map((hex) => {
                  const active = accentColor.toLowerCase() === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onUpdateLayoutProfile({ accentColor: hex })}
                      aria-label={`选择主题色 ${hex}`}
                      className={`h-5 w-5 rounded-full border transition-transform ${
                        active
                          ? 'scale-110 border-[#171717] ring-2 ring-[#0f766e]/40'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
                <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#e5e5e0] bg-[#faf9f6] px-1.5 py-0.5 text-[11px] text-[#57534e] hover:bg-white">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => onUpdateLayoutProfile({ accentColor: e.target.value })}
                    className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                    aria-label="自定义主题色"
                  />
                  <span className="font-mono text-[10px]">{accentColor}</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section Ordering & Two-Column Assignment */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#f0efea] pt-3">
            <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">板块顺序</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {layout.sectionOrder.map((sectionId, idx) => {
                const isSidebar = sidebarSet.has(sectionId);
                return (
                  <div
                    key={sectionId}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2 py-1 text-[11px] text-[#171717]"
                  >
                    <button
                      type="button"
                      onClick={() => handleMoveSection(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-0.5 text-[#57534e] hover:bg-white hover:text-[#171717] disabled:opacity-30"
                      aria-label={`将${layout.sectionTitles[sectionId]}向前移动`}
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <span className="font-medium">
                      {layout.sectionTitles[sectionId] || SECTION_DEFAULT_LABELS[sectionId]}
                    </span>
                    {layout.columnMode === 'two_column' && (
                      <button
                        type="button"
                        onClick={() => handleToggleSidebarSection(sectionId)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          isSidebar
                            ? 'bg-[#0f766e]/12 text-[#0f766e] hover:bg-[#0f766e]/20'
                            : 'bg-white text-[#57534e] ring-1 ring-[#e5e5e0] hover:text-[#171717]'
                        }`}
                        title="点击切换侧栏 / 主栏"
                      >
                        {isSidebar ? '侧栏' : '主栏'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleMoveSection(idx, 1)}
                      disabled={idx === layout.sectionOrder.length - 1}
                      className="rounded p-0.5 text-[#57534e] hover:bg-white hover:text-[#171717] disabled:opacity-30"
                      aria-label={`将${layout.sectionTitles[sectionId]}向后移动`}
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* A4 Resume Print Sheet + Optional Side-by-Side Original PDF Visual Reference */}
      <div
        className={
          viewMode === 'preview'
            ? compareOriginalPdf && layout.preservedPdfAvailable
              ? 'grid grid-cols-1 items-start gap-6 xl:grid-cols-2 print:block'
              : 'block'
            : 'hidden print:block'
        }
      >
        {viewMode === 'preview' && compareOriginalPdf && layout.preservedPdfAvailable && (
          <OriginalPdfReferencePane
            fileName={layout.sourceFileName}
            onMissingPdf={() => {
              setCompareOriginalPdf(false);
              onUpdateLayoutProfile({ preservedPdfAvailable: false });
            }}
          />
        )}

        <article
          id="resume-print-sheet"
          data-density={layout.density}
          data-font={layout.fontFamily}
          style={{ '--resume-accent': accentColor } as CSSProperties}
          className="mx-auto w-full max-w-[210mm] rounded-xl border border-[#e5e5e0] bg-white px-8 py-9 shadow-sm sm:px-11 sm:py-11"
        >
          {renderResumeHeader()}

          {layout.columnMode === 'two_column' ? (
            <div className="resume-two-col mt-5 grid grid-cols-1 gap-6 md:grid-cols-[31%_1fr]">
              <div className="resume-sidebar resume-section-stack border-b border-[#e5e5e0] pb-5 md:border-r md:border-b-0 md:pr-5 md:pb-0">
                {sidebarOrder.map((sectionId) => renderSectionById(sectionId))}
              </div>
              <div className="resume-main resume-section-stack">
                {mainOrder.map((sectionId) => renderSectionById(sectionId))}
              </div>
            </div>
          ) : (
            <div className="resume-single-col resume-section-stack mt-5">
              {layout.sectionOrder.map((sectionId) => renderSectionById(sectionId))}
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
