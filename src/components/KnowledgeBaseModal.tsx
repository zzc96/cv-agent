import { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  DownloadCloud,
  ExternalLink,
  EyeOff,
  Loader2,
  Pin,
  PinOff,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILTIN_FRAMEWORK_SKILLS,
  SUGGESTED_DOC_PRESETS,
  mergeFrameworkSkills,
} from '../domain/frameworkSkills';
import type { FrameworkSkill, LlmSettings } from '../domain/types';
import { distillFrameworkDocToTopicWithLlm } from '../services/agentWorkflows';
import { fetchOfficialDocContent } from '../services/frameworkDocsFetcher';

interface KnowledgeBaseModalProps {
  open: boolean;
  onClose: () => void;
  settings: LlmSettings;
  customSkills: FrameworkSkill[];
  pinnedSkillIds: string[];
  disabledSkillIds: string[];
  onUpsertCustomSkill: (skill: FrameworkSkill) => void;
  onRemoveCustomSkill: (skillId: string) => void;
  onRemoveCustomTopic: (skillId: string, topicId: string) => void;
  onTogglePinSkill: (skillId: string) => void;
  onToggleDisableSkill: (skillId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ModalTab = 'browse' | 'import';

const BUILTIN_TOPIC_IDS = new Set(
  BUILTIN_FRAMEWORK_SKILLS.flatMap((skill) => skill.topics.map((t) => t.id)),
);
const BUILTIN_SKILL_IDS = new Set(BUILTIN_FRAMEWORK_SKILLS.map((skill) => skill.id));

function slugifyFrameworkId(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `skill_${Date.now().toString(36)}`;
}

export function KnowledgeBaseModal({
  open,
  onClose,
  settings,
  customSkills,
  pinnedSkillIds,
  disabledSkillIds,
  onUpsertCustomSkill,
  onRemoveCustomSkill,
  onRemoveCustomTopic,
  onTogglePinSkill,
  onToggleDisableSkill,
  onNotify,
}: KnowledgeBaseModalProps) {
  const mergedSkills = useMemo(() => mergeFrameworkSkills(customSkills), [customSkills]);
  const [selectedSkillId, setSelectedSkillId] = useState<string>('ragflow');
  const [tab, setTab] = useState<ModalTab>('browse');

  // Import / Distill state
  const [frameworkName, setFrameworkName] = useState('RAGFlow');
  const [aliasesInput, setAliasesInput] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [focusHint, setFocusHint] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [distilling, setDistilling] = useState(false);

  if (!open) return null;

  const activeSkill =
    mergedSkills.find((s) => s.id === selectedSkillId) ?? mergedSkills[0] ?? null;

  async function handleFetchDoc() {
    if (!docUrl.trim()) {
      onNotify('请先输入官网文档或 GitHub 源码链接。', 'error');
      return;
    }
    setFetchingDoc(true);
    try {
      const fetched = await fetchOfficialDocContent(docUrl, settings);
      setRawContent(fetched.content);
      onNotify(
        `已${fetched.via === 'direct' ? '直连免代理' : '经本地代理'}获取「${fetched.title}」（${fetched.content.length} 字符${fetched.truncated ? '，已截断前 18000 字符' : ''}），可点击下方按钮提炼为源码级 Skill 卡片。`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '抓取官网文档失败。', 'error');
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleDistillAndSave() {
    const trimmedName = frameworkName.trim();
    if (!trimmedName) {
      onNotify('请填写框架名称（如 RAGFlow、Eino、LangGraph）。', 'error');
      return;
    }
    if (rawContent.trim().length < 80) {
      onNotify('请先抓取官网文档/源码，或直接粘贴至少 80 字的技术文档/源码正文。', 'error');
      return;
    }

    setDistilling(true);
    try {
      const topic = await distillFrameworkDocToTopicWithLlm(settings, {
        frameworkName: trimmedName,
        sourceUrl: docUrl.trim(),
        rawContent,
        focusHint: focusHint.trim(),
      });

      const matchedExisting = mergedSkills.find(
        (s) =>
          s.name.toLowerCase() === trimmedName.toLowerCase() ||
          s.id === slugifyFrameworkId(trimmedName),
      );
      const targetId = matchedExisting?.id ?? slugifyFrameworkId(trimmedName);
      const parsedAliases = aliasesInput
        .split(/[,，、\n]+/)
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean);

      const skillPayload: FrameworkSkill = {
        id: targetId,
        name: matchedExisting?.name ?? trimmedName,
        source: matchedExisting?.source ?? 'custom',
        versionNote: matchedExisting?.versionNote ?? '用户从官方文档 / 源码提炼',
        docsHomeUrl: matchedExisting?.docsHomeUrl || docUrl.trim(),
        repoUrl: matchedExisting?.repoUrl || '',
        aliases: Array.from(
          new Set([
            ...(matchedExisting?.aliases ?? []),
            trimmedName.toLowerCase(),
            ...parsedAliases,
          ]),
        ),
        description:
          matchedExisting?.description ||
          `由 ${trimmedName} 官方文档与源码提炼的技术原理知识库 Skill。`,
        lastSyncedAt: new Date().toISOString().slice(0, 10),
        topics: [topic],
      };

      onUpsertCustomSkill(skillPayload);
      setSelectedSkillId(targetId);
      setTab('browse');
      setRawContent('');
      setFocusHint('');
      onNotify(`已提炼并写入「${skillPayload.name}」知识库：${topic.title}。`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI 提炼技术原理 Skill 失败。', 'error');
    } finally {
      setDistilling(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="框架技术知识库与 Skills 管理"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#e5e5e0] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#e5e5e0] bg-[#faf9f6] px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#0f766e]" />
              <h2 className="text-sm font-semibold text-[#171717]">
                框架技术知识库 / Skills（官方文档与源码核实）
              </h2>
            </div>
            <p className="text-xs text-[#57534e]">
              当 JD 或项目提及对应框架时自动检索注入；点击「固定挂载」可强制应用到当前项目补全、原理深化、面试深挖题与私教答疑。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#57534e] hover:bg-white hover:text-[#171717]"
            aria-label="关闭知识库"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Left Skills Rail + Right Detail / Import */}
        <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-12">
          {/* Left Rail */}
          <aside className="flex flex-col gap-2 overflow-y-auto border-b border-[#e5e5e0] bg-[#faf9f6]/70 p-4 md:col-span-4 md:border-r md:border-b-0">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wide text-[#57534e] uppercase">
                可用框架 Skills（{mergedSkills.length}）
              </span>
              <button
                type="button"
                onClick={() => setTab('import')}
                className="inline-flex items-center gap-1 rounded-md border border-[#0f766e]/35 bg-[#0f766e]/8 px-2 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/15"
              >
                <Plus className="h-3 w-3" />
                <span>抓取 Docs/源码</span>
              </button>
            </div>

            <div className="space-y-2">
              {mergedSkills.map((skill) => {
                const isSelected = activeSkill?.id === skill.id && tab === 'browse';
                const isPinned = pinnedSkillIds.includes(skill.id);
                const isDisabled = disabledSkillIds.includes(skill.id);
                const isCustomOnly = !BUILTIN_SKILL_IDS.has(skill.id);

                return (
                  <div
                    key={skill.id}
                    className={`rounded-lg border p-3 transition-colors ${
                      isSelected
                        ? 'border-[#0f766e] bg-white ring-1 ring-[#0f766e]/30'
                        : 'border-[#e5e5e0] bg-white/80 hover:bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSkillId(skill.id);
                        setTab('browse');
                      }}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#171717]">{skill.name}</span>
                        <span className="rounded bg-[#faf9f6] px-1.5 py-0.5 font-mono text-[10px] text-[#57534e]">
                          {skill.topics.length} 篇原理
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-1.5 py-0.5 text-[10px] text-[#57534e]">
                          {BUILTIN_SKILL_IDS.has(skill.id) ? '内置源码核实' : '自定义导入'}
                        </span>
                        {isPinned && (
                          <span className="rounded border border-[#0f766e]/30 bg-[#0f766e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                            已固定挂载
                          </span>
                        )}
                        {isDisabled && (
                          <span className="rounded border border-[#fecdd3] bg-[#fff1f2] px-1.5 py-0.5 text-[10px] text-[#be123c]">
                            已停用
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#f0efea] pt-2">
                      <button
                        type="button"
                        onClick={() => onTogglePinSkill(skill.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          isPinned
                            ? 'border-[#0f766e] bg-[#0f766e] text-white'
                            : 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717] hover:border-[#0f766e] hover:text-[#0f766e]'
                        }`}
                      >
                        {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                        <span>{isPinned ? '取消固定' : '固定挂载'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleDisableSkill(skill.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[11px] text-[#57534e] hover:text-[#171717]"
                      >
                        <EyeOff className="h-3 w-3" />
                        <span>{isDisabled ? '恢复启用' : '停用'}</span>
                      </button>

                      {isCustomOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveCustomSkill(skill.id);
                            onNotify(`已移除自定义知识库「${skill.name}」。`, 'info');
                          }}
                          className="ml-auto rounded p-1 text-[#57534e] hover:text-[#be123c]"
                          aria-label={`删除 ${skill.name}`}
                          title="删除该自定义 Skill"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right Pane */}
          <div className="flex min-h-0 flex-col overflow-hidden md:col-span-8">
            {/* Sub-tabs */}
            <div className="flex items-center justify-between gap-2 border-b border-[#e5e5e0] px-5 py-2.5">
              <div className="inline-flex rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTab('browse')}
                  className={`rounded px-3 py-1 font-medium transition-colors ${
                    tab === 'browse'
                      ? 'bg-white text-[#171717] shadow-xs'
                      : 'text-[#57534e] hover:text-[#171717]'
                  }`}
                >
                  原理卡片详情
                </button>
                <button
                  type="button"
                  onClick={() => setTab('import')}
                  className={`inline-flex items-center gap-1 rounded px-3 py-1 font-medium transition-colors ${
                    tab === 'import'
                      ? 'bg-white text-[#0f766e] shadow-xs'
                      : 'text-[#57534e] hover:text-[#171717]'
                  }`}
                >
                  <DownloadCloud className="h-3.5 w-3.5" />
                  <span>从官网 Docs / GitHub 源码提炼</span>
                </button>
              </div>
              {activeSkill && tab === 'browse' && (
                <div className="flex items-center gap-2 text-[11px]">
                  {activeSkill.docsHomeUrl && (
                    <a
                      href={activeSkill.docsHomeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#0f766e] hover:underline"
                    >
                      <span>官网 Docs</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {activeSkill.repoUrl && (
                    <a
                      href={activeSkill.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#57534e] hover:text-[#171717] hover:underline"
                    >
                      <span>GitHub 源码</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-5">
              {tab === 'browse' && activeSkill ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#171717]">{activeSkill.name}</span>
                      <span className="font-mono text-[11px] text-[#57534e]">
                        {activeSkill.versionNote} · 更新于 {activeSkill.lastSyncedAt}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#57534e]">
                      {activeSkill.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#57534e]">自动触发词：</span>
                      {activeSkill.aliases.map((alias) => (
                        <span
                          key={alias}
                          className="rounded border border-[#e5e5e0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#171717]"
                        >
                          {alias}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {activeSkill.topics.map((topic, idx) => {
                      const isCustomTopic = !BUILTIN_TOPIC_IDS.has(topic.id);
                      return (
                        <article
                          key={topic.id}
                          className="space-y-2.5 rounded-lg border border-[#e5e5e0] bg-white p-4 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-[#0f766e]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0f766e]">
                                #{idx + 1}
                              </span>
                              <h3 className="font-semibold text-[#171717]">{topic.title}</h3>
                              {isCustomTopic && (
                                <span className="rounded border border-[#0f766e]/30 bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] text-[#047857]">
                                  自定义提炼
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {topic.sourceUrl && (
                                <a
                                  href={topic.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[10px] text-[#0f766e] hover:border-[#0f766e]"
                                >
                                  <span>原文/源码</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                              {isCustomTopic && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onRemoveCustomTopic(activeSkill.id, topic.id);
                                    onNotify(`已移除专题「${topic.title}」。`, 'info');
                                  }}
                                  className="rounded p-1 text-[#57534e] hover:text-[#be123c]"
                                  aria-label={`删除专题 ${topic.title}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <p className="leading-relaxed text-[#292524]">{topic.internalsSummary}</p>

                          {topic.codeOrConfigAnchors.length > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#57534e]">
                                <Code2 className="h-3 w-3 text-[#0f766e]" />
                                <span>关键源码 / 公式 / 参数锚点</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {topic.codeOrConfigAnchors.map((anchor) => (
                                  <span
                                    key={anchor}
                                    className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] text-[#171717]"
                                  >
                                    {anchor}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {topic.resumeAngles.length > 0 && (
                            <div className="rounded-md border border-[#a7f3d0] bg-[#ecfdf5]/50 p-2.5">
                              <div className="font-semibold text-[#047857]">简历工程化落点参考</div>
                              <ul className="mt-1 space-y-1 text-[#292524]">
                                {topic.resumeAngles.map((angle, aIdx) => (
                                  <li key={aIdx}>· {angle}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {topic.interviewProbes.length > 0 && (
                            <div className="rounded-md border border-[#fde68a] bg-[#fffbeb]/60 p-2.5">
                              <div className="font-semibold text-[#92400e]">面试官高频深挖点</div>
                              <ul className="mt-1 space-y-1 text-[#57534e]">
                                {topic.interviewProbes.map((probe, pIdx) => (
                                  <li key={pIdx}>· {probe}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="rounded-lg border border-[#0f766e]/25 bg-[#0f766e]/5 p-3.5 text-[#171717]">
                    <div className="flex items-center gap-1.5 font-semibold text-[#0f766e]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>支持 GitHub 源码直连免代理 + 官网 Docs 经本地代理抓取</span>
                    </div>
                    <p className="mt-1 leading-relaxed text-[#57534e]">
                      粘贴任意 GitHub 源码/Markdown 链接（如 <code className="font-mono">github.com/owner/repo/blob/main/...</code>）会自动转为 raw 地址在浏览器直连抓取；官网 HTML 文档（如 <code className="font-mono">ragflow.io/docs/...</code>）经本地代理 <code className="font-mono">/api/docs/fetch</code> 拉取，也可直接复制正文粘贴到下方提炼。
                    </p>
                  </div>

                  {/* Quick Presets */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[#57534e]">常用官方文档 / 源码快捷入口：</div>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGGESTED_DOC_PRESETS.map((preset) => (
                        <button
                          key={preset.url}
                          type="button"
                          onClick={() => {
                            setFrameworkName(preset.frameworkName);
                            setDocUrl(preset.url);
                            setFocusHint(preset.hint);
                          }}
                          className="rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#171717] hover:border-[#0f766e] hover:text-[#0f766e]"
                          title={preset.hint}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-[#171717]">
                        归属框架名称（同名将追加到已有 Skill）
                      </label>
                      <input
                        type="text"
                        value={frameworkName}
                        onChange={(e) => setFrameworkName(e.target.value)}
                        placeholder="如：RAGFlow / Eino / LangGraph / AgentScope"
                        className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-[#171717]">
                        自动匹配关键词/别名（可选，逗号分隔）
                      </label>
                      <input
                        type="text"
                        value={aliasesInput}
                        onChange={(e) => setAliasesInput(e.target.value)}
                        placeholder="如：eino, langgraph, agentscope, llama_index"
                        className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-[#171717]">
                      官网 Docs 或 GitHub 源码 URL
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={docUrl}
                        onChange={(e) => setDocUrl(e.target.value)}
                        placeholder="https://github.com/infiniflow/ragflow/blob/main/... 或 https://ragflow.io/docs/..."
                        className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={fetchingDoc || !docUrl.trim()}
                        onClick={() => void handleFetchDoc()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#0f766e] bg-[#0f766e]/8 px-3.5 py-2 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/15 disabled:opacity-50"
                      >
                        {fetchingDoc ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <DownloadCloud className="h-3.5 w-3.5" />
                        )}
                        <span>{fetchingDoc ? '抓取中...' : '抓取正文/源码'}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-[#171717]">
                      提炼重点提示（可选）
                    </label>
                    <input
                      type="text"
                      value={focusHint}
                      onChange={(e) => setFocusHint(e.target.value)}
                      placeholder="例如：重点提取打分公式、默认权重、异常降级和核心函数路径"
                      className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="font-medium text-[#171717]">
                        原始文档 / 源码正文（抓取后自动填充，也可直接手动粘贴）
                      </label>
                      <span className="font-mono text-[11px] text-[#57534e]">
                        {rawContent.length} 字符
                      </span>
                    </div>
                    <textarea
                      rows={8}
                      value={rawContent}
                      onChange={(e) => setRawContent(e.target.value)}
                      placeholder="在此粘贴官方文档正文、源码片段或 DeepWiki 技术分析内容，AI 将按源码调研深度提炼为结构化 Skill 卡片..."
                      className="w-full rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3 font-mono text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={distilling || rawContent.trim().length < 80}
                      onClick={() => void handleDistillAndSave()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                    >
                      {distilling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{distilling ? '正在提炼源码级 Skill...' : 'AI 源码级提炼并存入知识库'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
