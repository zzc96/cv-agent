import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  HelpCircle,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Swords,
  Trash2,
} from 'lucide-react';
import { CoachMarkdown } from './LazyCoachMarkdown';
import { detectMentionedFrameworks } from '../domain/depthRubric';
import { retrieveFrameworkSkillContext } from '../domain/frameworkSkills';
import { needsVerification } from '../domain/resumeContent';
import { TRACK_REGISTRY } from '../domain/tracks';
import type {
  CoachMessage,
  CoachMode,
  InterviewCategory,
  InterviewQA,
  JobDescription,
  LlmSettings,
  ProjectItem,
  ProjectSpokenPitch,
  ResumeDoc,
  TailoredSummaryDiff,
  TargetTrackId,
} from '../domain/types';
import {
  askInterviewCoachWithLlm,
  generateInterviewQAsWithLlm,
  generateProjectSpokenPitchWithLlm,
  type FrameworkSkillContextInput,
} from '../services/agentWorkflows';

interface InterviewCoachStepProps {
  projects: ProjectItem[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  resume: ResumeDoc | null;
  tailoredDiff: TailoredSummaryDiff | null;
  activeJd: JobDescription | null;
  targetTrack: TargetTrackId;
  settings: LlmSettings;
  skillContext: FrameworkSkillContextInput;
  onOpenKnowledgeBase: () => void;
  coachMode: CoachMode;
  onSetCoachMode: (mode: CoachMode) => void;
  coachThreads: Record<string, CoachMessage[]>;
  onSetProjectQAs: (projectId: string, qas: InterviewQA[]) => void;
  onSetProjectSpokenPitch: (projectId: string, pitch: ProjectSpokenPitch | null) => void;
  onAppendCoachMessage: (threadKey: string, message: CoachMessage) => void;
  onClearCoachThread: (threadKey: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const OVERALL_THREAD_KEY = '__overall__';

const CATEGORY_META: Record<
  InterviewCategory,
  { label: string; badgeClass: string }
> = {
  architecture_tradeoff: {
    label: '架构与选型',
    badgeClass: 'border-[#0f766e]/25 bg-[#0f766e]/10 text-[#0f766e]',
  },
  engineering_production: {
    label: '工程落地与故障',
    badgeClass: 'border-[#fde68a] bg-[#fffbeb] text-[#b45309]',
  },
  evaluation_badcase: {
    label: '评测与Badcase',
    badgeClass: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]',
  },
  algorithm_internals: {
    label: '核心原理',
    badgeClass: 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717]',
  },
};

const OVERALL_PROMPTS = [
  '结合简历和目标岗位，帮我准备 1 分钟自我介绍',
  '哪些岗位要求缺少项目证据？请逐项指出',
  '从我的简历中选一个项目，开始模拟追问',
];

const QUICK_PROMPTS = [
  '用大白话讲透这个方案的核心原理',
  '帮我改写成 2 分钟口述版',
  '面试官追问线上故障怎么答',
  '开始一轮针对这个项目的模拟追问',
];

export function InterviewCoachStep({
  projects,
  selectedProjectId,
  onSelectProject,
  resume,
  tailoredDiff,
  activeJd,
  targetTrack,
  settings,
  skillContext,
  onOpenKnowledgeBase,
  coachMode,
  onSetCoachMode,
  coachThreads,
  onSetProjectQAs,
  onSetProjectSpokenPitch,
  onAppendCoachMessage,
  onClearCoachThread,
  onNotify,
}: InterviewCoachStepProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | InterviewCategory>('all');
  const [expandedQaIds, setExpandedQaIds] = useState<Record<string, boolean>>({});
  const [generatingQas, setGeneratingQas] = useState(false);
  const [generatingPitch, setGeneratingPitch] = useState(false);
  const [pitchExpanded, setPitchExpanded] = useState(true);
  const [pitchViewMode, setPitchViewMode] = useState<'sections' | 'full'>('sections');
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingThreadKey, setStreamingThreadKey] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const qaRequest = useRef<AbortController | null>(null);
  const pitchRequest = useRef<AbortController | null>(null);

  const keptProjects = projects.filter((p) => p.decision === 'keep');
  const activeProject =
    selectedProjectId !== null
      ? (keptProjects.find((p) => p.id === selectedProjectId) ?? null)
      : null;

  const threadKey = activeProject ? activeProject.id : OVERALL_THREAD_KEY;
  const messages = coachThreads[threadKey] ?? [];
  const trackSpec = TRACK_REGISTRY[targetTrack];

  const matchedSkillContext = useMemo(
    () =>
      retrieveFrameworkSkillContext({
        skills: skillContext.skills,
        pinnedSkillIds: skillContext.pinnedSkillIds,
        disabledSkillIds: skillContext.disabledSkillIds,
        jd: activeJd,
        project: activeProject,
      }),
    [skillContext, activeJd, activeProject],
  );

  const jdSkillTargets = useMemo(() => {
    if (!activeJd) return [];
    const raw = [...detectMentionedFrameworks(activeJd), ...activeJd.mustHaveSkills];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of raw) {
      const cleaned = item.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(cleaned);
    }
    return result;
  }, [activeJd]);

  const quickPrompts = useMemo(() => {
    if (!activeProject) return OVERALL_PROMPTS;
    const extra: string[] = [];
    const draft = activeProject.optimizedDraft;
    if (draft && draft.techStack.length > 0) {
      const topStack = draft.techStack.slice(0, 3).join(' / ');
      extra.push(`讲透本项目里 ${topStack} 的底层原理与常见深挖题`);
    }
    if (
      activeProject.blueprint?.evidenceMode === 'growth_comparison' ||
      (draft && !draft.outcomes.some((o) => /\d+(?:\.\d+)?%/.test(o)))
    ) {
      extra.push('没有显赫大数字时，怎么靠方案对比和成长讲出项目含金量');
    }
    if (needsVerification(activeProject)) {
      extra.push('帮我梳理本项目 [待核实] 指标的合理评测口径与回答话术');
    }
    return [...extra, ...QUICK_PROMPTS];
  }, [activeProject]);

  useEffect(() => {
    const chat = chatRef.current;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [threadKey, messages.length, streamingContent]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      qaRequest.current?.abort();
      pitchRequest.current?.abort();
    };
  }, [targetTrack, activeJd]);

  const filteredQas = activeProject
    ? activeProject.interviewQAs.filter(
        (qa) => categoryFilter === 'all' || qa.category === categoryFilter,
      )
    : [];

  function toggleQa(id: string) {
    setExpandedQaIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleGenerateQAs() {
    if (!activeProject) return;
    const request = new AbortController();
    qaRequest.current = request;
    setGeneratingQas(true);
    try {
      const qas = await generateInterviewQAsWithLlm(settings, {
        project: activeProject,
        track: targetTrack,
        jd: activeJd,
        count: 5,
        signal: request.signal,
        skillContext,
      });
      if (request.signal.aborted) return;
      onSetProjectQAs(activeProject.id, qas);
      setCategoryFilter('all');
      if (qas[0]) {
        setExpandedQaIds({ [qas[0].id]: true });
      }
      onNotify(`已为「${activeProject.name}」生成 ${qas.length} 道高频深挖面试题。`, 'success');
    } catch (err) {
      if (request.signal.aborted) return;
      onNotify(err instanceof Error ? err.message : '生成面试题失败。', 'error');
    } finally {
      qaRequest.current = null;
      setGeneratingQas(false);
    }
  }

  async function handleGenerateSpokenPitch() {
    if (!activeProject) return;
    const request = new AbortController();
    pitchRequest.current = request;
    setGeneratingPitch(true);
    try {
      const pitch = await generateProjectSpokenPitchWithLlm(settings, {
        project: activeProject,
        track: targetTrack,
        jd: activeJd,
        signal: request.signal,
        skillContext,
      });
      if (request.signal.aborted) return;
      onSetProjectSpokenPitch(activeProject.id, pitch);
      setPitchExpanded(true);
      onNotify(
        `已为「${activeProject.name}」生成约 ${pitch.fullScript.replace(/\s+/g, '').length} 字的三分钟口播自述稿（含带口径结果、主动局限与 ${pitch.moduleProbes.length} 条模块追问）。`,
        'success',
      );
    } catch (err) {
      if (request.signal.aborted) return;
      onNotify(err instanceof Error ? err.message : '生成三分钟口播自述失败。', 'error');
    } finally {
      pitchRequest.current = null;
      setGeneratingPitch(false);
    }
  }

  function handleStopStreaming() {
    abortControllerRef.current?.abort();
  }

  async function sendCoachPrompt(promptText: string, overrideMode?: CoachMode) {
    const trimmed = promptText.trim();
    if (!trimmed || sendingChat) return;

    const effectiveMode = overrideMode ?? coachMode;
    if (overrideMode && overrideMode !== coachMode) {
      onSetCoachMode(overrideMode);
    }

    const activeThreadKey = threadKey;
    const historySnapshot = messages;

    const userMsg: CoachMessage = {
      id: `msg_u_${Date.now().toString(36)}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    onAppendCoachMessage(activeThreadKey, userMsg);
    setChatInput('');
    setSendingChat(true);
    setStreamingContent('');
    setStreamingThreadKey(activeThreadKey);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const reply = await askInterviewCoachWithLlm(settings, {
        project: activeProject,
        track: targetTrack,
        resume,
        projects,
        tailoredDiff,
        jd: activeJd,
        mode: effectiveMode,
        history: historySnapshot,
        userMessage: trimmed,
        skillContext,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          setStreamingContent(accumulated);
        },
        onStreamFallback: (reason) => {
          if (reason === 'outdated_proxy') {
            onNotify(
              '检测到本机代理脚本为旧版本（已自动兼容整段显示）。请在 companion 目录执行 git pull 并重启 proxy_zero_deps.py 开启逐字流式输出。',
              'info',
            );
          }
        },
      });
      if (!controller.signal.aborted && reply.trim()) {
        const assistantMsg: CoachMessage = {
          id: `msg_a_${Date.now().toString(36)}`,
          role: 'assistant',
          content: reply,
          createdAt: new Date().toISOString(),
        };
        onAppendCoachMessage(activeThreadKey, assistantMsg);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '发送私教问题失败。';
      if (!controller.signal.aborted) {
        onNotify(message, 'error');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setSendingChat(false);
      setStreamingContent('');
      setStreamingThreadKey(null);
    }
  }

  async function handleCopySpoken(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('口语示范回答已复制到剪贴板。', 'success');
    } catch {
      onNotify('复制失败，请手动选中复制。', 'error');
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-12">
      {/* Left Column: Scope Selector (2 cols on xl) */}
      <aside className="space-y-3 xl:col-span-3">
        <div className="rounded-xl border border-[#e5e5e0] bg-white p-4">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#57534e] uppercase">
            <Layers className="h-3.5 w-3.5 text-[#0f766e]" />
            <span>备考范围切换</span>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              disabled={generatingQas}
              onClick={() => onSelectProject(null)}
              className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                activeProject === null
                  ? 'border-[#0f766e] bg-[#0f766e]/[0.06] text-[#0f766e]'
                  : 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717] hover:bg-white'
              }`}
            >
              <span>整份简历综合</span>
              <span className="text-[10px] text-[#57534e]">全局</span>
            </button>

            {keptProjects.map((project) => {
              const selected = activeProject?.id === project.id;
              return (
                <button
                  key={project.id}
                  type="button"
                  disabled={generatingQas || generatingPitch}
                  onClick={() => {
                    onSelectProject(project.id);
                    setCategoryFilter('all');
                  }}
                  className={`flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-[#0f766e] bg-[#0f766e]/[0.06] text-[#0f766e]'
                      : 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717] hover:bg-white'
                  }`}
                >
                  <span className="line-clamp-2 text-xs font-medium">{project.name}</span>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#57534e]">
                      {project.interviewQAs.length}题
                    </span>
                    {project.spokenPitch && (
                      <span className="rounded border border-[#0f766e]/25 bg-[#0f766e]/10 px-1 py-0.5 text-[9px] font-medium text-[#0f766e]">
                        3分钟稿
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {keptProjects.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#e5e5e0] p-3 text-xs text-[#57534e]">
                当前没有保留中的项目，可先在第 3 步添加或恢复项目。
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* Center Column: Deep-Dive Question Bank (5 cols on xl) */}
      <section className="space-y-4 xl:col-span-5">
        <div className="rounded-xl border border-[#e5e5e0] bg-white p-5">
          {activeProject ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#171717]">专业面试官深挖题库</h2>
                  <p className="mt-0.5 text-xs text-[#57534e]">当前项目：{activeProject.name}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={generatingPitch || generatingQas}
                    onClick={() => void handleGenerateSpokenPitch()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f766e]/40 bg-[#0f766e]/8 px-3 py-2 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/15 disabled:opacity-60"
                    title="生成五段式约 850 字的三分钟项目口播自述（含解决方案反例取舍、带口径结果、主动局限及按模块追问快答）"
                  >
                    {generatingPitch ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MessageSquare className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {generatingPitch
                        ? '正在撰写 3 分钟口播...'
                        : activeProject.spokenPitch
                          ? '重写 3 分钟口播自述'
                          : '生成 3 分钟口播自述'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={generatingQas || generatingPitch}
                    onClick={handleGenerateQAs}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-60"
                  >
                    {generatingQas ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{generatingQas ? '正在生成深挖题...' : 'AI 生成专业面试题 (5道)'}</span>
                  </button>
                </div>
              </div>

              {activeProject.interviewQAsStale && (
                <p className="rounded-lg bg-[#fffbeb] px-3 py-2 text-xs text-[#b45309]">
                  项目内容或目标岗位已更新。以下题目基于旧版本，可重新生成。
                </p>
              )}

              {/* 3-Minute Spoken Pitch Card */}
              {activeProject.spokenPitch && (
                <section className="rounded-xl border border-[#0f766e]/25 bg-[#0f766e]/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 text-[#0f766e]" />
                      <span className="text-xs font-semibold text-[#171717]">
                        三分钟项目口播自述（五段式 · 含口径与主动局限）
                      </span>
                      <span className="rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#0f766e]">
                        约 {activeProject.spokenPitch.fullScript.replace(/\s+/g, '').length} 字 ≈ 3 分钟
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopySpoken(activeProject.spokenPitch!.fullScript)}
                        className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[11px] text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]"
                      >
                        <ClipboardCopy className="h-3 w-3" />
                        <span>复制全文</span>
                      </button>
                      <button
                        type="button"
                        disabled={generatingPitch}
                        onClick={() => void handleGenerateSpokenPitch()}
                        className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[11px] text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e] disabled:opacity-50"
                        title="重新生成三分钟口播稿"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>重写</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPitchExpanded((prev) => !prev)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#171717] hover:border-[#0f766e]/40"
                      >
                        <span>{pitchExpanded ? '收起' : '展开'}</span>
                        {pitchExpanded ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSetProjectSpokenPitch(activeProject.id, null);
                          onNotify('已清除该项目的三分钟口播稿。', 'info');
                        }}
                        className="rounded p-1 text-[#57534e] hover:bg-white hover:text-[#be123c]"
                        aria-label="清除三分钟口播稿"
                        title="清除三分钟口播稿"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {pitchExpanded && (
                    <div className="mt-3 space-y-3 border-t border-[#0f766e]/15 pt-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-md border border-[#e5e5e0] bg-white p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setPitchViewMode('sections')}
                            className={`rounded px-2 py-0.5 font-medium transition-colors ${
                              pitchViewMode === 'sections'
                                ? 'bg-[#0f766e] text-white'
                                : 'text-[#57534e] hover:text-[#171717]'
                            }`}
                          >
                            五段节奏拆解
                          </button>
                          <button
                            type="button"
                            onClick={() => setPitchViewMode('full')}
                            className={`rounded px-2 py-0.5 font-medium transition-colors ${
                              pitchViewMode === 'full'
                                ? 'bg-[#0f766e] text-white'
                                : 'text-[#57534e] hover:text-[#171717]'
                            }`}
                          >
                            完整口播稿
                          </button>
                        </div>
                        <span className="text-[11px] text-[#57534e]">
                          原则：解决方案为重中之重，每个设计补一句反例取舍，结尾主动亮明 1 处局限
                        </span>
                      </div>

                      {pitchViewMode === 'full' ? (
                        <div className="whitespace-pre-wrap rounded-lg border border-[#e5e5e0] bg-white p-3.5 leading-relaxed text-[#292524]">
                          {activeProject.spokenPitch.fullScript}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {(
                            [
                              {
                                key: 'background',
                                duration: '~30s',
                                title: '1. 业务背景',
                                text: activeProject.spokenPitch.sections.background,
                                accent: 'border-[#e5e5e0] bg-white',
                              },
                              {
                                key: 'coreProblem',
                                duration: '~20s',
                                title: '2. 核心痛点',
                                text: activeProject.spokenPitch.sections.coreProblem,
                                accent: 'border-[#e5e5e0] bg-white',
                              },
                              {
                                key: 'solution',
                                duration: '~60s · 核心重点',
                                title: '3. 解决方案主线与反例取舍',
                                text: activeProject.spokenPitch.sections.solution,
                                accent: 'border-[#0f766e]/40 bg-white ring-1 ring-[#0f766e]/15',
                              },
                              {
                                key: 'engineeringGuarantee',
                                duration: '~40s',
                                title: '4. 工程与评测保障',
                                text: activeProject.spokenPitch.sections.engineeringGuarantee,
                                accent: 'border-[#e5e5e0] bg-white',
                              },
                              {
                                key: 'resultsAndLimitation',
                                duration: '~30s · 口径与局限',
                                title: '5. 结果口径 + 主动说明一处局限',
                                text: activeProject.spokenPitch.sections.resultsAndLimitation,
                                accent: 'border-[#fde68a] bg-[#fffbeb]/60',
                              },
                            ] as const
                          )
                            .filter((sec) => sec.text.trim())
                            .map((sec) => (
                              <div key={sec.key} className={`rounded-lg border p-3 ${sec.accent}`}>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#171717]">{sec.title}</span>
                                  <span className="rounded bg-[#faf9f6] px-1.5 py-0.5 font-mono text-[10px] text-[#0f766e]">
                                    {sec.duration}
                                  </span>
                                </div>
                                <p className="leading-relaxed text-[#292524]">{sec.text}</p>
                              </div>
                            ))}
                        </div>
                      )}

                      {activeProject.spokenPitch.timeCompressionTip && (
                        <div className="rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-[11px] leading-relaxed text-[#57534e]">
                          <strong className="font-semibold text-[#171717]">
                            时间紧张压缩取舍（如压到 1 分钟）：
                          </strong>
                          {activeProject.spokenPitch.timeCompressionTip}
                        </div>
                      )}

                      {activeProject.spokenPitch.selfCheckItems.length > 0 && (
                        <div className="rounded-lg border border-[#e5e5e0] bg-white p-3">
                          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#0f766e]" />
                            <span>开讲前底线自查（口径 · 反例 · 代码一致性）</span>
                          </div>
                          <ul className="space-y-1 text-[11px] text-[#44403c]">
                            {activeProject.spokenPitch.selfCheckItems.map((item, idx) => (
                              <li key={`${idx}-${item.slice(0, 14)}`}>· {item}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeProject.spokenPitch.moduleProbes.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#171717]">
                              按简历模块高频追问快答（{activeProject.spokenPitch.moduleProbes.length}）
                            </span>
                            <span className="text-[10px] text-[#57534e]">点击可送入右侧私教模拟追问</span>
                          </div>
                          <div className="space-y-1.5">
                            {activeProject.spokenPitch.moduleProbes.map((probe, idx) => (
                              <div
                                key={`${idx}-${probe.module}`}
                                className="rounded-lg border border-[#e5e5e0] bg-white p-2.5 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded border border-[#0f766e]/25 bg-[#0f766e]/8 px-1.5 py-0.5 text-[10px] font-semibold text-[#0f766e]">
                                      {probe.module}
                                    </span>
                                    <span className="font-semibold text-[#171717]">
                                      {probe.question}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={sendingChat}
                                    onClick={() =>
                                      void sendCoachPrompt(
                                        `针对本项目「${probe.module}」模块的高频追问：「${probe.question}」，请你作为技术面试官直接开始连续 2-3 轮深挖追问（先问第一个问题，等我回答再点评并继续追问）。`,
                                        'mock_interview',
                                      )
                                    }
                                    className="shrink-0 text-[10px] font-medium text-[#0f766e] hover:underline disabled:opacity-50"
                                  >
                                    送入模拟追问 →
                                  </button>
                                </div>
                                <p className="mt-1 leading-relaxed text-[#57534e]">
                                  {probe.briefAnswer}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Category Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    categoryFilter === 'all'
                      ? 'border-[#171717] bg-[#171717] text-white'
                      : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                  }`}
                >
                  全部（{activeProject.interviewQAs.length}）
                </button>
                {(Object.keys(CATEGORY_META) as InterviewCategory[]).map((cat) => {
                  const count = activeProject.interviewQAs.filter((q) => q.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        categoryFilter === cat
                          ? 'border-[#0f766e] bg-[#0f766e] text-white'
                          : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                      }`}
                    >
                      {CATEGORY_META[cat].label}（{count}）
                    </button>
                  );
                })}
              </div>

              {/* QA Accordion List */}
              {filteredQas.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#d6d3cd] bg-[#faf9f6] p-6 text-center">
                  <p className="text-xs font-medium text-[#171717]">
                    {activeProject.interviewQAs.length === 0
                      ? '该项目尚未生成面试题'
                      : '当前分类下暂无题目'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#57534e]">
                    点击右上角「AI 生成专业面试题 (5道)」，将覆盖架构选型、线上故障、评测归因与核心原理四类深挖维度。
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQas.map((qa, index) => {
                    const isOpen = expandedQaIds[qa.id] ?? index === 0;
                    const meta = CATEGORY_META[qa.category];
                    return (
                      <article
                        key={qa.id}
                        className="overflow-hidden rounded-lg border border-[#e5e5e0] bg-[#faf9f6]/50"
                      >
                        <button
                          type="button"
                          onClick={() => toggleQa(qa.id)}
                          className="flex w-full items-start justify-between gap-3 p-3.5 text-left hover:bg-[#faf9f6]"
                        >
                          <div className="space-y-1.5">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <h3 className="text-xs leading-relaxed font-semibold text-[#171717]">
                              {qa.question}
                            </h3>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-[#57534e]" />
                          ) : (
                            <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-[#57534e]" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="space-y-3 border-t border-[#e5e5e0] bg-white p-4 text-xs">
                            <div>
                              <div className="font-semibold text-[#57534e]">面试官考察意图</div>
                              <p className="mt-0.5 leading-relaxed text-[#171717]">
                                {qa.interviewerIntent}
                              </p>
                            </div>

                            <div>
                              <div className="font-semibold text-[#0f766e]">回答骨架</div>
                              <p className="mt-0.5 leading-relaxed text-[#171717]">
                                {qa.answerFramework}
                              </p>
                            </div>

                            <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3">
                              <div className="mb-1 flex items-center justify-between">
                                <span className="font-semibold text-[#171717]">
                                  口语化回答示范（约 1.5-2 分钟）
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopySpoken(qa.spokenAnswer)}
                                  className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[11px] text-[#57534e] hover:text-[#171717]"
                                >
                                  <ClipboardCopy className="h-3 w-3" />
                                  <span>复制</span>
                                </button>
                              </div>
                              <p className="whitespace-pre-wrap leading-relaxed text-[#292524]">
                                {qa.spokenAnswer}
                              </p>
                            </div>

                            {qa.followUpQuestions.length > 0 && (
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#171717]">可能紧接着的连环追问</span>
                                  <span className="text-[10px] text-[#57534e]">点击任一条直接问私教</span>
                                </div>
                                <div className="mt-1.5 space-y-1.5">
                                  {qa.followUpQuestions.map((fq, fIdx) => (
                                    <button
                                      key={`${fIdx}-${fq.slice(0, 20)}`}
                                      type="button"
                                      disabled={sendingChat}
                                      onClick={() =>
                                        void sendCoachPrompt(
                                          `顺着面试题「${qa.question}」，面试官紧接着追问：「${fq}」。请结合本项目技术细节，给我讲透底层原理并给一段 1 分钟能讲清的口语回答。`,
                                          'explain',
                                        )
                                      }
                                      className="flex w-full items-start justify-between gap-2 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1.5 text-left text-[#292524] transition-colors hover:border-[#0f766e]/40 hover:bg-[#0f766e]/5 hover:text-[#0f766e] disabled:opacity-50"
                                    >
                                      <span>· {fq}</span>
                                      <span className="shrink-0 text-[10px] font-medium text-[#0f766e]">
                                        问私教 →
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {qa.redFlags.length > 0 && (
                              <div className="rounded-md border border-[#fecdd3] bg-[#fff1f2]/70 p-2.5">
                                <div className="flex items-center gap-1 font-semibold text-[#be123c]">
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  <span>扣分雷区（避免这样答）</span>
                                </div>
                                <ul className="mt-1 space-y-1 text-[#be123c]">
                                  {qa.redFlags.map((rf, rIdx) => (
                                    <li key={`${rIdx}-${rf.slice(0, 20)}`}>· {rf}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                disabled={sendingChat}
                                onClick={() =>
                                  void sendCoachPrompt(
                                    `关于面试题「${qa.question}」，这块底层原理和工程细节我还不够扎实，请用通俗清晰的方式帮我讲透，并告诉我如果面试官顺着「${qa.followUpQuestions[0] ?? '底层边界'}」继续追问该如何应答。`,
                                    'explain',
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f766e] bg-[#0f766e]/8 px-3 py-1.5 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/15 disabled:opacity-50"
                              >
                                <HelpCircle className="h-3.5 w-3.5" />
                                <span>这个点不太懂，问私教</span>
                              </button>

                              <button
                                type="button"
                                disabled={sendingChat}
                                onClick={() =>
                                  void sendCoachPrompt(
                                    `请你作为一线大厂技术面试官，直接围绕「${qa.question}」向我发起第一轮正式提问（只提 1 个问题，等我作答后再点评并沿着底层原理追问）。`,
                                    'mock_interview',
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#171717]/20 bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#171717] hover:border-[#171717] hover:bg-[#171717] hover:text-white disabled:opacity-50"
                              >
                                <Swords className="h-3.5 w-3.5" />
                                <span>用这道题模拟追问</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Overall Resume Scope View */
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#171717]">
                  整份简历综合备考（{trackSpec.label}）
                </h2>
                <p className="mt-0.5 text-xs text-[#57534e]">
                  结合当前摘要、技能和 {keptProjects.length} 个保留项目练习面试。
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#171717]">方向高频深挖主题</div>
                {trackSpec.interviewThemes.map((theme) => (
                  <div
                    key={theme}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3 text-xs"
                  >
                    <span className="text-[#171717]">{theme}</span>
                    <button
                      type="button"
                      disabled={sendingChat}
                      onClick={() =>
                        void sendCoachPrompt(
                          `结合我整份简历的经历，如果面试官问「${theme}」，我应该怎么组织一个真实、有工程深度的回答？`,
                          'explain',
                        )
                      }
                      className="shrink-0 rounded border border-[#0f766e]/30 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/5"
                    >
                      问私教
                    </button>
                  </div>
                ))}
              </div>

              {activeJd && jdSkillTargets.length > 0 && (
                <div className="space-y-2 border-t border-[#f0efea] pt-4">
                  <div className="text-xs font-semibold text-[#171717]">
                    目标 JD 框架与必备能力核对（{activeJd.title}）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {jdSkillTargets.map((skill) => (
                      <button
                        key={skill}
                        type="button"
                        disabled={sendingChat}
                        onClick={() =>
                          void sendCoachPrompt(
                            `目标 JD 明确要求「${skill}」，请结合我的简历告诉我面试官最可能从哪些底层原理深挖这项能力，以及我该怎么把现有项目往这个点上靠？`,
                            'explain',
                          )
                        }
                        className="rounded-md border border-[#0f766e]/25 bg-[#0f766e]/8 px-2.5 py-1 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/15"
                      >
                        {skill} →
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Right Column: Interactive Interview Coach Chat (4 cols on xl) */}
      <section className="flex h-[640px] flex-col overflow-hidden rounded-xl border border-[#e5e5e0] bg-white xl:sticky xl:top-24 xl:col-span-4 xl:h-[calc(100vh-7.5rem)]">
        {/* Coach Header & Mode Toggle */}
        <div className="space-y-3 border-b border-[#e5e5e0] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#171717]">面试答疑与模拟私教</h2>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (streamingThreadKey === threadKey) handleStopStreaming();
                  onClearCoachThread(threadKey);
                }}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#57534e] hover:bg-[#faf9f6] hover:text-[#be123c]"
                title="清空当前对话记录"
              >
                <Trash2 className="h-3 w-3" />
                <span>清空</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-0.5">
            <button
              type="button"
              onClick={() => onSetCoachMode('explain')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                coachMode === 'explain'
                  ? 'bg-white text-[#0f766e] shadow-xs'
                  : 'text-[#57534e] hover:text-[#171717]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>答疑讲透</span>
            </button>
            <button
              type="button"
              onClick={() => onSetCoachMode('mock_interview')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                coachMode === 'mock_interview'
                  ? 'bg-[#171717] text-white shadow-xs'
                  : 'text-[#57534e] hover:text-[#171717]'
              }`}
            >
              <Swords className="h-3.5 w-3.5" />
              <span>模拟面试官追问</span>
            </button>
          </div>

          {/* Context Indicator */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#57534e]">
            <span className="rounded bg-[#faf9f6] px-2 py-0.5 font-medium text-[#171717]">
              范围：{activeProject ? activeProject.name : '整份简历综合'}
            </span>
            <span className="rounded bg-[#faf9f6] px-2 py-0.5">
              方向：{trackSpec.shortLabel}
            </span>
            {activeJd && (
              <span className="max-w-[160px] truncate rounded bg-[#ecfdf5] px-2 py-0.5 text-[#047857]">
                JD：{activeJd.title}
              </span>
            )}
            <button
              type="button"
              onClick={onOpenKnowledgeBase}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                matchedSkillContext.matches.length > 0
                  ? 'border border-[#0f766e]/25 bg-[#0f766e]/10 text-[#0f766e] hover:bg-[#0f766e]/15'
                  : 'border border-dashed border-[#d6d3cd] bg-white text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
              }`}
              title="点击管理官方框架知识库与官网 Docs 抓取"
            >
              <BookOpen className="h-3 w-3 shrink-0" />
              <span>
                {matchedSkillContext.matches.length > 0
                  ? `知识库：${matchedSkillContext.matches
                      .map((m) => `${m.skill.name}(${m.topics.length}篇)`)
                      .join(' · ')}`
                  : '+ 挂载知识库 Skill'}
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Chat Thread */}
        <div ref={chatRef} className="flex-1 space-y-3 overflow-y-auto bg-[#faf9f6]/60 p-4">
          {messages.length === 0 && (
            <div className="space-y-3 rounded-lg border border-dashed border-[#d6d3cd] bg-white p-4">
              <p className="text-xs leading-relaxed text-[#57534e]">
                {coachMode === 'explain'
                  ? '对项目里的架构原理、评测指标口径或口述方式有疑问？直接提问，私教会结合你的简历和目标岗位讲透。'
                  : '已切换为严格面试官模式：我将结合当前项目每次只追问 1 个尖锐问题，并对你的作答做直白点评。'}
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <span className="mb-1 text-[10px] font-medium text-[#57534e]">
                {msg.role === 'user'
                  ? '我'
                  : coachMode === 'mock_interview'
                    ? '模拟面试官'
                    : '面试私教'}
              </span>
              <div
                className={`max-w-[94%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'whitespace-pre-wrap bg-[#0f766e] text-white'
                    : 'border border-[#e5e5e0] bg-white text-[#171717]'
                }`}
              >
                {msg.role === 'user' ? msg.content : <CoachMarkdown content={msg.content} />}
              </div>
            </div>
          ))}

          {sendingChat && streamingThreadKey === threadKey && (
            <div className="flex flex-col items-start">
              <span className="mb-1 text-[10px] font-medium text-[#57534e]">
                {coachMode === 'mock_interview' ? '模拟面试官' : '面试私教'}
              </span>
              {streamingContent ? (
                <div className="max-w-[94%] rounded-xl border border-[#0f766e]/30 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#171717]">
                  <CoachMarkdown content={streamingContent} streaming />
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-[#e5e5e0] bg-white px-3.5 py-2.5 text-xs text-[#57534e]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f766e]" />
                  <span>私教正在思考回复...</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick Chips Strip when conversation active + Input */}
        <div className="space-y-2 border-t border-[#e5e5e0] bg-white p-3">
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {quickPrompts.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sendingChat}
                onClick={() => void sendCoachPrompt(
                  chip,
                  chip.includes('模拟追问') ? 'mock_interview' : 'explain',
                )}
                className="shrink-0 rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-1 text-[11px] text-[#57534e] hover:border-[#0f766e] hover:text-[#0f766e]"
              >
                {chip}
              </button>
            ))}
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendCoachPrompt(chatInput);
                }
              }}
              placeholder={
                coachMode === 'explain'
                  ? '输入你的技术疑问或想打磨的口述段（Enter 发送，Shift+Enter 换行）'
                  : '输入你对面试官问题的回答（Enter 发送，Shift+Enter 换行）'
              }
              className="flex-1 resize-none rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
            />
            {sendingChat ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#be123c] text-white hover:bg-[#9f1239]"
                aria-label="停止生成"
                title="停止生成"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!chatInput.trim()}
                onClick={() => void sendCoachPrompt(chatInput)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0f766e] text-white hover:bg-[#115e59] disabled:opacity-40"
                aria-label="发送消息"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
