/// <reference types="vite/client" />
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
import { needsVerification, projectBody, selectResumeContent } from '../domain/resumeContent';
import { DEFAULT_SECTION_TITLES, normalizeLayoutProfile } from '../domain/layoutDefaults';
import type {
  LayoutColumnMode,
  LayoutDensity,
  LayoutDividerStyle,
  LayoutEntryRowStyle,
  LayoutFontFamily,
  LayoutHeaderStyle,
  LayoutProjectStyle,
  LayoutSkillsStyle,
  ResumeLayoutProfile,
  ResumeSectionId,
  TailoredSummaryDiff,
  WorkspaceState,
  WorkspaceStep,
} from '../domain/types';
import { tailorSummaryAndSkillsWithLlm } from '../services/agentWorkflows';
import {
  buildProjectDiffSummary,
  downloadTextFile,
  getModularWorkItems,
  getVisikyMainWorkItems,
  renderResumeMarkdown,
} from '../services/exportResume';
import { loadOriginalSourceFile, matchesSource } from '../services/sourceFileStore';

interface ResumeDiffExportStepProps {
  state: WorkspaceState;
  onExportWorkspace: () => void;
  onSetTailoredDiff: (diff: TailoredSummaryDiff | null) => void;
  onUpdateLayoutProfile: (patch: Partial<ResumeLayoutProfile>) => void;
  onNavigate: (step: WorkspaceStep) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ViewMode = 'diff' | 'preview';

const ACCENT_SWATCHES = ['#171717', '#bdd6ee', '#0f766e', '#1d4ed8', '#334155', '#7c2d12'] as const;

const BULLET_STRIP_REGEX = /^(?:[-•*·▪●○◆▸►]|\(\d+\)|（\d+）)\s*/;
const EMAIL_TOKEN_REGEX = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

export function isLightHexColor(hex: string): boolean {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return false;
  const r = Number.parseInt(cleaned.slice(0, 2), 16);
  const g = Number.parseInt(cleaned.slice(2, 4), 16);
  const b = Number.parseInt(cleaned.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 165;
}

function renderFormattedContact(contact: string) {
  const parts = contact.split(EMAIL_TOKEN_REGEX);
  return parts.map((part, idx) =>
    /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(part) ? (
      <span key={`${idx}-${part}`} className="text-[#0563c1] underline">
        {part}
      </span>
    ) : (
      <span key={`${idx}-${part.slice(0, 12)}`}>{part}</span>
    ),
  );
}

function renderBoldLeadLabel(text: string) {
  const match = /^([^：:]{2,16}[：:])\s*(.*)$/.exec(text);
  if (!match) return text;
  return (
    <>
      <strong className="font-semibold text-[#171717]">{match[1]}</strong>
      {match[2]}
    </>
  );
}

function renderNestedProjectLines(rawText: string) {
  const bodyLines = rawText.split(/\r?\n/).filter((line) => line.trim());
  if (bodyLines.length === 0) return null;

  return (
    <ul className="resume-nested-bullets mt-1 space-y-1 text-[12.5px] leading-relaxed text-[#171717]">
      {bodyLines.map((rawLine, idx) => {
        const leadingSpaces = /^(\s*)/.exec(rawLine)?.[1].length ?? 0;
        const trimmed = rawLine.trim();
        let level: 1 | 2 | 3 = 1;
        if (/^◆/.test(trimmed) || leadingSpaces >= 4) {
          level = 3;
        } else if (/^▪/.test(trimmed) || leadingSpaces >= 2) {
          level = 2;
        }
        const content = trimmed.replace(BULLET_STRIP_REGEX, '').trim();
        const marker = level === 3 ? '◆' : level === 2 ? '▪' : '●';
        const indentClass = level === 3 ? 'pl-10' : level === 2 ? 'pl-5' : 'pl-1';
        const markerSizeClass = level === 3 ? 'text-[9px]' : level === 2 ? 'text-[10px]' : 'text-[8px]';
        return (
          <li key={`${idx}-${content.slice(0, 14)}`} className={`flex items-start gap-2 ${indentClass}`}>
            <span
              aria-hidden="true"
              className={`mt-[3px] shrink-0 select-none text-[#171717] ${markerSizeClass}`}
            >
              {marker}
            </span>
            <span className="flex-1">{renderBoldLeadLabel(content)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function renderMultilineOrBulletBlock(text: string) {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;
  const hasBullets = lines.some((l) => BULLET_STRIP_REGEX.test(l));
  if (lines.length >= 2 || hasBullets) {
    return (
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[12.5px] text-[#171717]">
        {lines.map((line, idx) => (
          <li key={`${idx}-${line.slice(0, 16)}`}>{line.replace(BULLET_STRIP_REGEX, '').trim()}</li>
        ))}
      </ul>
    );
  }
  return <p className="mt-2 whitespace-pre-wrap text-[#292524]">{lines[0]}</p>;
}

function OriginalPdfReferencePane({
  fileName,
  sourceId,
  onMissingPdf,
}: {
  fileName: string;
  sourceId?: string;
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
        if (!matchesSource(stored, 'pdf', fileName, sourceId)) {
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
  }, [fileName, sourceId]);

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
  onExportWorkspace,
  onSetTailoredDiff,
  onUpdateLayoutProfile,
  onNavigate,
  onNotify,
}: ResumeDiffExportStepProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('diff');
  const [tailoring, setTailoring] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [compareOriginalPdf, setCompareOriginalPdf] = useState(false);
  const [showLayoutControls, setShowLayoutControls] = useState(false);

  const resume = state.originalResume;
  const layout = normalizeLayoutProfile(state.layoutProfile);
  const activeJd = state.jds.find((jd) => jd.id === state.activeJdId) ?? null;
  const { keptProjects, summary: effectiveSummary, skills: effectiveSkills } = selectResumeContent(state);
  const pendingProjects = state.projects.filter((p) => p.decision === 'pending');
  const droppedProjects = state.projects.filter((p) => p.decision === 'drop');

  const unverified = keptProjects.filter(needsVerification);
  const incomplete = keptProjects.filter((project) => !buildProjectDiffSummary(project).after.trim());

  const summaryRequest = useRef<AbortController | null>(null);
  useEffect(() => () => summaryRequest.current?.abort(), [state.targetTrack, activeJd]);

  async function handleTailorSummary() {
    if (!resume) {
      onNotify('请先在第 1 步导入原始简历。', 'error');
      return;
    }
    const request = new AbortController();
    summaryRequest.current = request;
    setTailoring(true);
    try {
      const diff = await tailorSummaryAndSkillsWithLlm(state.settings, {
        resume,
        keptProjects,
        signal: request.signal,
        track: state.targetTrack,
        jd: activeJd,
      });
      if (request.signal.aborted) return;
      onSetTailoredDiff(diff);
      onNotify('已结合保留项目与目标岗位完成个人摘要与技能重排。', 'success');
    } catch (err) {
      if (request.signal.aborted) return;
      onNotify(err instanceof Error ? err.message : '优化个人摘要与技能失败。', 'error');
    } finally {
      setTailoring(false);
    }
  }

  async function handleExportPreservedDocx() {
    setExportingDocx(true);
    try {
      const stored = await loadOriginalSourceFile();
      if (!matchesSource(stored, 'docx', layout.sourceFileName, layout.sourceId)) {
        onUpdateLayoutProfile({ preservedDocxAvailable: false });
        onNotify(
          '未找到原始 .docx 文件缓存（可能已清理浏览器数据），请返回第 1 步重新上传原 Word 文件。',
          'error',
        );
        return;
      }

      const { downloadBlobFile, exportPreservedDocx } = await import('../services/docxPreserver');
      const result = await exportPreservedDocx(stored.buffer, state);
      const nameSlug = (resume?.profile.name || 'resume').replace(/\s+/g, '_');
      downloadBlobFile(`${nameSlug}_优化简历.docx`, result.blob);

      const { report } = result;
      const summaryParts: string[] = [];
      if (report.patchedSections.length > 0) {
        const labels = report.patchedSections.map(
          (sec) => layout.sectionTitles[sec] || DEFAULT_SECTION_TITLES[sec],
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
  const accentIsLight = isLightHexColor(accentColor);
  const accentTextColor = accentIsLight ? '#111111' : accentColor;
  const bandTextColor = accentIsLight ? '#111111' : '#ffffff';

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
            style={{ borderLeft: `3px solid ${accentColor}`, color: accentTextColor }}
          >
            {title}
          </h2>
        );
      case 'band':
        return (
          <h2
            className={
              layout.bandBordered
                ? 'resume-band-heading px-2 py-0.5 text-[13px] font-bold'
                : 'resume-band-heading px-2.5 py-1 text-[13px] font-bold'
            }
            style={{
              backgroundColor: accentColor,
              color: bandTextColor,
              ...(layout.bandBordered
                ? { borderTop: '1px solid #171717', borderBottom: '1px solid #171717' }
                : {}),
            }}
          >
            {title}
          </h2>
        );
      case 'minimal':
        return (
          <h2
            className="text-[1.02em] font-bold tracking-wider uppercase"
            style={{ color: accentTextColor }}
          >
            {title}
          </h2>
        );
      case 'underline':
      default:
        return (
          <h2
            className="border-b pb-1 text-[1.02em] font-bold tracking-wider uppercase"
            style={{ borderColor: accentColor, color: accentTextColor }}
          >
            {title}
          </h2>
        );
    }
  }

  function renderResumeHeader() {
    const displayName = resume?.profile.name.trim() || '候选人简历';
    const targetTitle = layout.showTargetSection ? '' : resume?.profile.targetTitle?.trim() || '';
    const years = resume?.profile.yearsOfExperience?.trim() || '';
    const contact = resume?.profile.contact?.trim() || '';
    const headerBorderClass = layout.headerHasDivider ? 'border-b-2 pb-4' : 'pb-1.5';
    const headerBorderStyle = layout.headerHasDivider ? { borderColor: accentColor } : undefined;

    if (layout.headerStyle === 'center') {
      return (
        <header className={`${headerBorderClass} text-center`} style={headerBorderStyle}>
          <h1 className="text-[1.75em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="mt-1 text-[1.12em] font-semibold" style={{ color: accentTextColor }}>
              {targetTitle}
            </div>
          )}
          {(years || contact) && (
            <div className="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
              {years && <span>{years}</span>}
              {contact && <span>{renderFormattedContact(contact)}</span>}
            </div>
          )}
        </header>
      );
    }

    if (layout.headerStyle === 'left') {
      return (
        <header className={`${headerBorderClass} text-left`} style={headerBorderStyle}>
          <h1 className="text-[1.75em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="mt-1 text-[1.12em] font-semibold" style={{ color: accentTextColor }}>
              {targetTitle}
            </div>
          )}
          {(years || contact) && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
              {years && <span>{years}</span>}
              {contact && <span>{renderFormattedContact(contact)}</span>}
            </div>
          )}
        </header>
      );
    }

    return (
      <header className={headerBorderClass} style={headerBorderStyle}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-[1.75em] font-bold tracking-tight text-[#171717]">{displayName}</h1>
          {targetTitle && (
            <div className="text-[1.12em] font-semibold" style={{ color: accentTextColor }}>
              {targetTitle}
            </div>
          )}
        </div>
        {(years || contact) && (
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.95em] text-[#57534e]">
            {years && <span>{years}</span>}
            {contact && <span>{renderFormattedContact(contact)}</span>}
          </div>
        )}
      </header>
    );
  }

  function renderSectionById(sectionId: ResumeSectionId) {
    const title = layout.sectionTitles[sectionId] || DEFAULT_SECTION_TITLES[sectionId];

    switch (sectionId) {
      case 'target': {
        const targetTitle = resume?.profile.targetTitle?.trim() || '';
        if (!layout.showTargetSection || !targetTitle) return null;
        return (
          <section key="target">
            {renderSectionHeading(title)}
            <p className="mt-1.5 text-[12.5px] text-[#171717]">{targetTitle}</p>
          </section>
        );
      }

      case 'summary':
        if (!effectiveSummary) return null;
        return (
          <section key="summary">
            {renderSectionHeading(title)}
            {renderMultilineOrBulletBlock(effectiveSummary)}
          </section>
        );

      case 'skills':
        if (effectiveSkills.length === 0) return null;
        return (
          <section key="skills">
            {renderSectionHeading(title)}
            {layout.skillsDisplayStyle === 'list' ? (
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[12.5px] text-[#171717]">
                {effectiveSkills.map((skill, idx) => (
                  <li key={`${idx}-${skill.slice(0, 16)}`}>{skill}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[#292524]">{effectiveSkills.join('  ·  ')}</p>
            )}
          </section>
        );

      case 'work':
        if (!resume || resume.workExperiences.length === 0) return null;
        return (
          <section key="work">
            {renderSectionHeading(title)}
            {layout.entryRowStyle === 'table_row' ? (
              <div className="mt-1.5 space-y-1">
                {resume.workExperiences.map((work) => {
                  const summaryLines = work.summary
                    .split('\n')
                    .map((l) => l.trim())
                    .filter(Boolean);
                  const inlineCol4 = summaryLines.length === 1 ? summaryLines[0] : '';
                  const extraLines = summaryLines.length > 1 ? summaryLines : [];
                  return (
                    <div key={work.id}>
                      <div className="resume-table-row grid grid-cols-[26%_20%_22%_1fr] gap-x-2 text-[12.5px] text-[#171717]">
                        <span className="font-medium">{work.company}</span>
                        <span>{work.role}</span>
                        <span>{work.period}</span>
                        <span>{inlineCol4}</span>
                      </div>
                      {extraLines.length > 0 && (
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-[12px] text-[#292524]">
                          {extraLines.map((line, idx) => (
                            <li key={`${idx}-${line.slice(0, 16)}`}>
                              {line.replace(BULLET_STRIP_REGEX, '').trim()}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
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
            )}
          </section>
        );

      case 'projects':
        if (keptProjects.length === 0) return null;
        return (
          <section key="projects">
            {renderSectionHeading(title)}
            <div className="mt-2 space-y-3.5">
              {keptProjects.map((project) => (
                <article key={project.id} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3
                      className={
                        layout.projectStyle === 'bullets'
                          ? 'text-[13px] font-bold text-[#171717]'
                          : 'text-[1.06em] font-semibold text-[#171717]'
                      }
                    >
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
                    project.optimizedDraft.writingStyle === 'visiky' ? (
                      <div className="mt-1 space-y-1 text-[12.5px] leading-relaxed text-[#292524]">
                        {project.optimizedDraft.background.trim() && (
                          <p>
                            <strong className="font-semibold text-[#171717]">项目描述：</strong>
                            {project.optimizedDraft.background.trim()}
                          </p>
                        )}
                        {(() => {
                          const leadIn = project.optimizedDraft.architecture.trim();
                          const workItems = getVisikyMainWorkItems(project.optimizedDraft);
                          if (!leadIn && workItems.length === 0) return null;
                          return (
                            <div>
                              <p>
                                <strong className="font-semibold text-[#171717]">主要工作：</strong>
                                {leadIn || (workItems.length === 1 ? workItems[0] : '')}
                              </p>
                              {(leadIn ? workItems : workItems.length > 1 ? workItems : []).length > 0 && (
                                <ol className="mt-0.5 space-y-0.5">
                                  {workItems.map((item, idx) => (
                                    <li key={idx}>
                                      {idx + 1}. {item}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    ) : project.optimizedDraft.writingStyle === 'modular' ? (
                      <div className="mt-1 space-y-1 text-[12.5px] leading-relaxed text-[#292524]">
                        {project.optimizedDraft.background.trim() && (
                          <p>
                            <strong className="font-semibold text-[#171717]">项目概述：</strong>
                            {project.optimizedDraft.background.trim()}
                          </p>
                        )}
                        {(() => {
                          const modules = getModularWorkItems(project.optimizedDraft);
                          if (modules.length === 0) return null;
                          return (
                            <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                              {modules.map((mod, idx) => (
                                <li key={idx}>
                                  {mod.title && (
                                    <strong className="font-semibold text-[#171717]">
                                      {mod.title}：
                                    </strong>
                                  )}
                                  {mod.body}
                                </li>
                              ))}
                            </ul>
                          );
                        })()}
                      </div>
                    ) : layout.projectStyle === 'bullets' ? (
                      <ul className="mt-1 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-[#171717]">
                        {project.optimizedDraft.background.trim() && (
                          <li>
                            <strong className="font-semibold text-[#171717]">项目描述：</strong>
                            {project.optimizedDraft.background.trim()}
                          </li>
                        )}
                        {project.optimizedDraft.architecture.trim() && (
                          <li>
                            <strong className="font-semibold text-[#171717]">技术内容：</strong>
                            {project.optimizedDraft.architecture.trim()}
                          </li>
                        )}
                        {project.optimizedDraft.challenges.some((c) => c.trim()) && (
                          <li>
                            <strong className="font-semibold text-[#171717]">项目难点：</strong>
                            {(() => {
                              const items = project.optimizedDraft.challenges
                                .map((c) => c.trim())
                                .filter(Boolean);
                              if (items.length === 1) return items[0];
                              return (
                                <ul className="mt-0.5 space-y-0.5 pl-4">
                                  {items.map((c, idx) => (
                                    <li key={idx} className="flex items-start gap-1.5">
                                      <span aria-hidden="true" className="mt-[2px] text-[10px]">
                                        ▪
                                      </span>
                                      <span>{c}</span>
                                    </li>
                                  ))}
                                </ul>
                              );
                            })()}
                          </li>
                        )}
                        {project.optimizedDraft.outcomes.some((o) => o.trim()) && (
                          <li>
                            <strong className="font-semibold text-[#171717]">项目效果：</strong>
                            {(() => {
                              const items = project.optimizedDraft.outcomes
                                .map((o) => o.trim())
                                .filter(Boolean);
                              if (items.length === 1) return items[0];
                              return (
                                <ul className="mt-0.5 space-y-0.5 pl-4">
                                  {items.map((o, idx) => (
                                    <li key={idx} className="flex items-start gap-1.5">
                                      <span aria-hidden="true" className="mt-[2px] text-[10px]">
                                        ▪
                                      </span>
                                      <span>{o}</span>
                                    </li>
                                  ))}
                                </ul>
                              );
                            })()}
                          </li>
                        )}
                        {project.optimizedDraft.techStack.length > 0 && (
                          <li>
                            <strong className="font-semibold text-[#171717]">技术栈：</strong>
                            {project.optimizedDraft.techStack.join(' / ')}
                          </li>
                        )}
                      </ul>
                    ) : (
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
                    )
                  ) : layout.projectStyle === 'bullets' ? (
                    renderNestedProjectLines(projectBody(project))
                  ) : (
                    <p className="whitespace-pre-wrap text-[#292524]">
                      {projectBody(project)}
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
            {layout.entryRowStyle === 'table_row' ? (
              <div className="mt-1.5 space-y-1">
                {resume.education.map((edu) => (
                  <div key={edu.id}>
                    <div className="resume-table-row grid grid-cols-[26%_20%_22%_1fr] gap-x-2 text-[12.5px] text-[#171717]">
                      <span className="font-medium">{edu.school}</span>
                      <span>{edu.degree}</span>
                      <span>{edu.period}</span>
                      <span>{edu.major}</span>
                    </div>
                    {edu.highlights && (
                      <p className="mt-0.5 text-[0.92em] text-[#57534e]">{edu.highlights}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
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
            )}
          </section>
        );

      case 'extra':
        if (!resume || !resume.extraNotes.trim()) return null;
        return (
          <section key="extra">
            {renderSectionHeading(title)}
            {renderMultilineOrBulletBlock(resume.extraNotes.trim())}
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
            onClick={onExportWorkspace}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
          >
            <FileCode2 className="h-3.5 w-3.5 text-[#57534e]" />
            <span>备份 JSON</span>
          </button>
        </div>
      </section>

      {/* Pre-export advisory alerts */}
      {(pendingProjects.length > 0 || unverified.length > 0 || incomplete.length > 0) && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-xs text-[#b45309]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <div className="space-y-1">
              {pendingProjects.length > 0 && (
                <p>有 {pendingProjects.length} 个项目待确认，当前仅导出已保留的项目。</p>
              )}
              {incomplete.length > 0 && (
                <p>请补充项目正文，重写提示仅供 AI 参考。涉及项目为 {incomplete.map((p) => p.name).join('、')}。</p>
              )}
              {unverified.length > 0 && (
                <p>请核对正文占位和指标清单，涉及项目为 {unverified.map((p) => p.name).join('、')}。</p>
              )}
            </div>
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
                  disabled={tailoring}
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
                      {effectiveSummary}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {effectiveSkills.map((s, idx) => (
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
                        {project.source === 'added_by_name' ? '新增项目' : diff.changed ? '已重构' : '未改动'}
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
                        project.optimizedDraft.writingStyle === 'visiky' ? (
                          <div className="space-y-2 text-xs leading-relaxed text-[#171717]">
                            {project.optimizedDraft.background.trim() && (
                              <p>
                                <span className="font-semibold">项目描述：</span>
                                {project.optimizedDraft.background.trim()}
                              </p>
                            )}
                            {(() => {
                              const leadIn = project.optimizedDraft.architecture.trim();
                              const workItems = getVisikyMainWorkItems(project.optimizedDraft);
                              if (!leadIn && workItems.length === 0) return null;
                              return (
                                <div>
                                  <p>
                                    <span className="font-semibold">主要工作：</span>
                                    {leadIn || (workItems.length === 1 ? workItems[0] : '')}
                                  </p>
                                  {(leadIn ? workItems : workItems.length > 1 ? workItems : []).length > 0 && (
                                    <ol className="mt-0.5 space-y-0.5">
                                      {workItems.map((item, idx) => (
                                        <li key={`${idx}-${item.slice(0, 16)}`}>
                                          {idx + 1}. {item}
                                        </li>
                                      ))}
                                    </ol>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        ) : project.optimizedDraft.writingStyle === 'modular' ? (
                          <div className="space-y-2 text-xs leading-relaxed text-[#171717]">
                            {project.optimizedDraft.background.trim() && (
                              <p>
                                <span className="font-semibold">项目概述：</span>
                                {project.optimizedDraft.background.trim()}
                              </p>
                            )}
                            {(() => {
                              const modules = getModularWorkItems(project.optimizedDraft);
                              if (modules.length === 0) return null;
                              return (
                                <ul className="list-disc space-y-1 pl-4">
                                  {modules.map((mod, idx) => (
                                    <li key={`${idx}-${mod.title}-${mod.body.slice(0, 12)}`}>
                                      {mod.title && (
                                        <span className="font-semibold">{mod.title}：</span>
                                      )}
                                      {mod.body}
                                    </li>
                                  ))}
                                </ul>
                              );
                            })()}
                          </div>
                        ) : (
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
                        )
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

      {/* Layout Fidelity & Customization Bar (visible in preview mode only; collapsed by default so A4 sheet stays above the fold) */}
      {viewMode === 'preview' && (
        <section className="no-print rounded-xl border border-[#e5e5e0] bg-white p-3.5">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 ${
              showLayoutControls ? 'border-b border-[#f0efea] pb-3' : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-[#0f766e]" />
              <h3 className="text-xs font-semibold text-[#171717]">原简历排版还原</h3>
              <span className="rounded bg-[#faf9f6] px-2 py-0.5 text-[11px] font-medium text-[#57534e] ring-1 ring-[#e5e5e0]">
                {sourceBadgeText}
              </span>
              <span className="hidden text-[11px] text-[#57534e] sm:inline">
                {layout.columnMode === 'two_column' ? '双栏' : '单栏'} ·{' '}
                {layout.fontFamily === 'serif' ? '衬线' : '无衬线'} ·{' '}
                {layout.density === 'compact' ? '紧凑' : layout.density === 'spacious' ? '舒展' : '标准'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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

              <button
                type="button"
                onClick={() => setShowLayoutControls((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#171717] transition-colors hover:bg-white"
              >
                <span>{showLayoutControls ? '收起排版设置' : '微调排版'}</span>
                {showLayoutControls ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[#57534e]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[#57534e]" />
                )}
              </button>
            </div>
          </div>

          {showLayoutControls && (
            <div className="mt-3.5 space-y-3.5">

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
                    onClick={() =>
                      onUpdateLayoutProfile({
                        dividerStyle: opt.id,
                        headerHasDivider: opt.id !== 'band',
                      })
                    }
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
              {layout.dividerStyle === 'band' && (
                <button
                  type="button"
                  onClick={() => onUpdateLayoutProfile({ bandBordered: !layout.bandBordered })}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    layout.bandBordered
                      ? 'border-[#171717] bg-[#171717] text-white'
                      : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                  }`}
                >
                  上下黑边
                </button>
              )}
              <button
                type="button"
                onClick={() => onUpdateLayoutProfile({ headerHasDivider: !layout.headerHasDivider })}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  layout.headerHasDivider
                    ? 'border-[#171717] bg-[#171717] text-white'
                    : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                }`}
              >
                页眉底线
              </button>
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

            {/* Skills Display Style */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">技能样式</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'list', label: '列表' },
                    { id: 'inline', label: '横排' },
                  ] as Array<{ id: LayoutSkillsStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ skillsDisplayStyle: opt.id })}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      layout.skillsDisplayStyle === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Entry Row Style */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">经历样式</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'table_row', label: '表格对齐' },
                    { id: 'stacked', label: '常规堆叠' },
                  ] as Array<{ id: LayoutEntryRowStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ entryRowStyle: opt.id })}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      layout.entryRowStyle === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Project Style & Standalone Target Section */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-[11px] font-medium text-[#57534e]">项目样式</span>
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
                {(
                  [
                    { id: 'bullets', label: '圆点列表' },
                    { id: 'labeled', label: '段落标签' },
                  ] as Array<{ id: LayoutProjectStyle; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayoutProfile({ projectStyle: opt.id })}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      layout.projectStyle === opt.id
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2 py-1 text-[11px] font-medium text-[#171717] hover:bg-white">
                <input
                  type="checkbox"
                  checked={layout.showTargetSection}
                  onChange={(e) => onUpdateLayoutProfile({ showTargetSection: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#0f766e]"
                />
                <span>独立求职意向栏</span>
              </label>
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
                      {layout.sectionTitles[sectionId] || DEFAULT_SECTION_TITLES[sectionId]}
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
            </div>
          )}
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
            sourceId={layout.sourceId}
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
