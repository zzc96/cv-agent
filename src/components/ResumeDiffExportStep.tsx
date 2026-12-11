import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  FileCode2,
  FileDiff,
  Loader2,
  Printer,
  Sparkles,
} from 'lucide-react';
import type { TailoredSummaryDiff, WorkspaceState, WorkspaceStep } from '../domain/types';
import { tailorSummaryAndSkillsWithLlm } from '../services/agentWorkflows';
import {
  buildProjectDiffSummary,
  downloadTextFile,
  exportWorkspaceJson,
  renderResumeMarkdown,
} from '../services/exportResume';

interface ResumeDiffExportStepProps {
  state: WorkspaceState;
  onSetTailoredDiff: (diff: TailoredSummaryDiff | null) => void;
  onNavigate: (step: WorkspaceStep) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ViewMode = 'diff' | 'preview';

export function ResumeDiffExportStep({
  state,
  onSetTailoredDiff,
  onNavigate,
  onNotify,
}: ResumeDiffExportStepProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('diff');
  const [tailoring, setTailoring] = useState(false);

  const resume = state.originalResume;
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
          >
            {tailoring ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{tailoring ? '正在优化摘要与技能...' : 'AI 按目标岗位优化摘要与技能'}</span>
          </button>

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

      {/* A4 Resume Print Sheet (visible in preview mode, always active in @media print) */}
      <div className={viewMode === 'preview' ? 'block' : 'hidden print:block'}>
        <article
          id="resume-print-sheet"
          className="mx-auto max-w-[210mm] rounded-xl border border-[#e5e5e0] bg-white px-8 py-9 shadow-sm sm:px-11 sm:py-11"
        >
          {/* Header */}
          <header className="border-b-2 border-[#171717] pb-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-[#171717]">
                {resume?.profile.name.trim() || '候选人简历'}
              </h1>
              {resume?.profile.targetTitle && (
                <div className="text-sm font-semibold text-[#0f766e] print:text-[#171717]">
                  {resume.profile.targetTitle}
                </div>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#57534e]">
              {resume?.profile.yearsOfExperience && (
                <span>{resume.profile.yearsOfExperience}</span>
              )}
              {resume?.profile.contact && <span>{resume.profile.contact}</span>}
            </div>
          </header>

          {/* Summary */}
          {effectiveSummary && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                个人总结
              </h2>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#292524]">
                {effectiveSummary}
              </p>
            </section>
          )}

          {/* Skills */}
          {effectiveSkills.length > 0 && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                专业技能
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#292524]">
                {effectiveSkills.join('  ·  ')}
              </p>
            </section>
          )}

          {/* Work Experiences */}
          {resume && resume.workExperiences.length > 0 && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                工作经历
              </h2>
              <div className="mt-2.5 space-y-3">
                {resume.workExperiences.map((work) => (
                  <div key={work.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <div className="font-semibold text-[#171717]">
                        {work.company}
                        {work.role && (
                          <span className="ml-2 font-normal text-[#57534e]">| {work.role}</span>
                        )}
                      </div>
                      {work.period && (
                        <span className="font-mono text-[11px] text-[#57534e]">{work.period}</span>
                      )}
                    </div>
                    {work.summary && (
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#292524]">
                        {work.summary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Core Projects (ONLY decision === 'keep') */}
          {keptProjects.length > 0 && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                核心项目经历
              </h2>
              <div className="mt-3 space-y-4">
                {keptProjects.map((project) => (
                  <article key={project.id} className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[#171717]">
                        {project.name}
                        {(project.companyOrContext || project.role) && (
                          <span className="ml-2 text-xs font-normal text-[#57534e]">
                            {[project.companyOrContext, project.role].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </h3>
                      {project.period && (
                        <span className="font-mono text-[11px] text-[#57534e]">
                          {project.period}
                        </span>
                      )}
                    </div>

                    {project.optimizedDraft ? (
                      <div className="space-y-1.5 text-xs leading-relaxed text-[#292524]">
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
                          <p className="text-[11px] text-[#57534e]">
                            <strong className="font-semibold text-[#171717]">技术栈：</strong>
                            {project.optimizedDraft.techStack.join(' / ')}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#292524]">
                        {project.originalText.trim() || project.userHint.trim()}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Education */}
          {resume && resume.education.length > 0 && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                教育背景
              </h2>
              <div className="mt-2 space-y-2">
                {resume.education.map((edu) => (
                  <div key={edu.id} className="text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-[#171717]">
                        {[edu.school, edu.major, edu.degree].filter(Boolean).join(' · ')}
                      </span>
                      {edu.period && (
                        <span className="font-mono text-[11px] text-[#57534e]">{edu.period}</span>
                      )}
                    </div>
                    {edu.highlights && (
                      <p className="mt-0.5 text-[11px] text-[#57534e]">{edu.highlights}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Extra Notes */}
          {resume && resume.extraNotes.trim() && (
            <section className="mt-5">
              <h2 className="border-b border-[#e5e5e0] pb-1 text-xs font-bold tracking-wider text-[#171717] uppercase">
                补充信息
              </h2>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#292524]">
                {resume.extraNotes.trim()}
              </p>
            </section>
          )}
        </article>
      </div>
    </div>
  );
}
