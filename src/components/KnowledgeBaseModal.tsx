import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DownloadCloud,
  ExternalLink,
  EyeOff,
  FolderSearch,
  GitBranch,
  Globe,
  Layers,
  ListTree,
  Loader2,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AGENT_DISTILL_DIMENSIONS,
  BUILTIN_FRAMEWORK_SKILLS,
  RAG_DISTILL_DIMENSIONS,
  RL_DISTILL_DIMENSIONS,
  SUGGESTED_DOC_PRESETS,
  mergeFrameworkSkills,
} from '../domain/frameworkSkills';
import type { FrameworkSkill, LlmSettings } from '../domain/types';
import {
  distillFrameworkDocToTopicWithLlm,
  distillFrameworkDocToTopicsWithLlm,
} from '../services/agentWorkflows';
import {
  REPO_CATEGORY_LABELS,
  discoverDocsSite,
  discoverGithubRepoDocs,
  fetchDocsSiteBundle,
  fetchGithubRepoBundle,
  fetchOfficialDocContent,
  normalizeOfficialDocUrl,
  parseGithubPagesUrl,
  parseGithubRepoUrl,
  type DiscoveredDocsSite,
  type DiscoveredGithubRepo,
  type RepoFileCategory,
} from '../services/frameworkDocsFetcher';
import { CoachMarkdown } from './LazyCoachMarkdown';

interface KnowledgeBaseModalProps {
  open: boolean;
  onClose: () => void;
  settings: LlmSettings;
  customSkills: FrameworkSkill[];
  pinnedSkillIds: string[];
  disabledSkillIds: string[];
  onUpsertCustomSkill: (skill: FrameworkSkill, mode?: 'append' | 'replace') => void;
  onRemoveCustomSkill: (skillId: string, keepFlags?: boolean) => void;
  onRemoveCustomTopic: (skillId: string, topicId: string) => void;
  onTogglePinSkill: (skillId: string) => void;
  onToggleDisableSkill: (skillId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type ModalTab = 'browse' | 'import';
type DistillMode = 'multi' | 'single';
type SaveMode = 'append' | 'replace';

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

function canonicalKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

function isDirectSingleFileUrl(rawUrl: string): boolean {
  const resolved = normalizeOfficialDocUrl(rawUrl);
  return (
    /^https:\/\/raw\.githubusercontent\.com\//i.test(resolved) ||
    /\/llms(?:-full)?\.txt$/i.test(resolved) ||
    /\.md(?:\?.*)?$/i.test(resolved)
  );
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
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>({});

  // Import / Distill state
  const [frameworkName, setFrameworkName] = useState('');
  const [aliasesInput, setAliasesInput] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [focusHint, setFocusHint] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [distillMode, setDistillMode] = useState<DistillMode>('multi');
  const [saveMode, setSaveMode] = useState<SaveMode>('append');
  const [selectedDimensions, setSelectedDimensions] = useState<string[]>([
    ...AGENT_DISTILL_DIMENSIONS,
  ]);
  const [discoveredRepo, setDiscoveredRepo] = useState<DiscoveredGithubRepo | null>(null);
  const [selectedRepoPaths, setSelectedRepoPaths] = useState<string[]>([]);
  const [discoveredSite, setDiscoveredSite] = useState<DiscoveredDocsSite | null>(null);
  const [selectedSiteUrls, setSelectedSiteUrls] = useState<string[]>([]);
  const [siteCategoryFilter, setSiteCategoryFilter] = useState<'all' | RepoFileCategory>('all');
  const [siteSearchQuery, setSiteSearchQuery] = useState('');
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [distilling, setDistilling] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'error' | 'success' | 'info';
    message: string;
  } | null>(null);
  const [browseBanner, setBrowseBanner] = useState<string | null>(null);

  if (!open) return null;

  const activeSkill =
    mergedSkills.find((s) => s.id === selectedSkillId) ?? mergedSkills[0] ?? null;

  const trimmedFrameworkName = frameworkName.trim();
  const matchedTargetSkill = trimmedFrameworkName
    ? (mergedSkills.find((s) => {
        const key = canonicalKey(trimmedFrameworkName);
        return (
          canonicalKey(s.name) === key ||
          canonicalKey(s.id) === key ||
          s.aliases.some((alias) => canonicalKey(alias) === key)
        );
      }) ?? null)
    : null;

  function notifyImport(message: string, tone: 'info' | 'success' | 'error' = 'info') {
    setImportFeedback({ tone, message });
    onNotify(message, tone);
  }

  function handleStartNewImport() {
    setFrameworkName('');
    setAliasesInput('');
    setDocUrl('');
    setFocusHint('');
    setRawContent('');
    setDiscoveredRepo(null);
    setSelectedRepoPaths([]);
    setDiscoveredSite(null);
    setSelectedSiteUrls([]);
    setSaveMode('append');
    setDistillMode('multi');
    setImportFeedback(null);
    setTab('import');
  }

  function toggleTopicCollapsed(topicId: string) {
    setCollapsedTopics((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  }

  function setAllTopicsCollapsed(topicIds: string[], collapsed: boolean) {
    setCollapsedTopics((prev) => {
      const next = { ...prev };
      for (const id of topicIds) {
        next[id] = collapsed;
      }
      return next;
    });
  }

  function jumpToTopic(topicId: string) {
    setCollapsedTopics((prev) => ({ ...prev, [topicId]: false }));
    requestAnimationFrame(() => {
      document.getElementById(`kb-topic-${topicId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  }

  function handleStartRebuild(skill: FrameworkSkill) {
    setFrameworkName(skill.name);
    setAliasesInput(skill.aliases.join(', '));
    setDocUrl(skill.repoUrl || skill.docsHomeUrl || '');
    setRawContent('');
    setFocusHint('');
    setDiscoveredRepo(null);
    setSelectedRepoPaths([]);
    setDiscoveredSite(null);
    setSelectedSiteUrls([]);
    setDistillMode('multi');
    setSaveMode('replace');
    const rlHintText =
      `${skill.id} ${skill.name} ${skill.aliases.join(' ')} ${skill.topics.map((t) => t.title).join(' ')}`.toLowerCase();
    if (skill.id === 'ragflow' || skill.id === 'weknora') {
      setSelectedDimensions([...RAG_DISTILL_DIMENSIONS]);
    } else if (/\b(?:rl|grpo|dapo|gspo|ppo|opd|opsd|verl)\b|强化学习|后训练/i.test(rlHintText)) {
      setSelectedDimensions([...RL_DISTILL_DIMENSIONS]);
    } else {
      setSelectedDimensions([...AGENT_DISTILL_DIMENSIONS]);
    }
    setTab('import');
    notifyImport(
      `已预填「${skill.name}」并切换为「覆盖重建」模式：点击扫描文档/仓库后重新 AI 提炼，即可替换该框架下的旧自定义卡片。`,
      'info',
    );
  }

  const isRepoUrlInput = parseGithubRepoUrl(docUrl) !== null;
  const githubPagesRef = parseGithubPagesUrl(docUrl);
  const isGithubPagesInput = !isRepoUrlInput && githubPagesRef !== null;
  const isDocsSiteUrlInput =
    /^https?:\/\//i.test(docUrl.trim()) &&
    !isRepoUrlInput &&
    !isGithubPagesInput &&
    !isDirectSingleFileUrl(docUrl);

  function toggleDimension(dim: string) {
    setSelectedDimensions((prev) =>
      prev.includes(dim) ? prev.filter((item) => item !== dim) : [...prev, dim],
    );
  }

  function toggleRepoFilePath(path: string) {
    setSelectedRepoPaths((prev) =>
      prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path],
    );
  }

  function toggleSitePageUrl(url: string) {
    setSelectedSiteUrls((prev) => {
      if (prev.includes(url)) {
        return prev.filter((item) => item !== url);
      }
      if (prev.length >= 12) {
        onNotify('单次批量合并最多勾选 12 个官网页面，避免超出上下文预算；其余专题可分批追加。', 'info');
        return prev;
      }
      return [...prev, url];
    });
  }

  function autoPickDimensionsFromCategories(categories: RepoFileCategory[]) {
    const rlHits = categories.filter((c) => c === 'rl_training').length;
    const ragHits = categories.filter((c) => c === 'rag_retrieval').length;
    const agentHits = categories.filter((c) =>
      ['context', 'tools_mcp', 'memory', 'multi_agent', 'sandbox_security'].includes(c),
    ).length;
    if (rlHits >= 2 && rlHits >= ragHits && rlHits >= agentHits) {
      setSelectedDimensions([...RL_DISTILL_DIMENSIONS]);
    } else if (ragHits >= 2 && agentHits >= 2) {
      setSelectedDimensions([
        '整体架构与状态编排',
        '文档解析与版面识别',
        '切片策略与索引管道',
        '混合检索权重与重排',
        '工具调用 / MCP / Skills',
        '长期记忆与检索引擎',
        '多 Agent 协作与子智能体',
        '沙箱隔离与安全审批',
      ]);
    } else if (ragHits > agentHits) {
      setSelectedDimensions([...RAG_DISTILL_DIMENSIONS]);
    } else {
      setSelectedDimensions([...AGENT_DISTILL_DIMENSIONS]);
    }
  }

  async function handleFetchSelectedRepoFiles(
    repoInfo: DiscoveredGithubRepo,
    paths: string[],
  ) {
    setImportFeedback(null);
    setFetchingDoc(true);
    try {
      const bundle = await fetchGithubRepoBundle(repoInfo, paths, 32000);
      setRawContent(bundle.content);
      setDistillMode(bundle.fetchedFiles.length > 1 ? 'multi' : 'single');
      notifyImport(
        `已直连拉取 ${bundle.fetchedFiles.length} 份仓库文档/源码（共 ${bundle.content.length} 字符），可直接点击下方「AI 多专题拆解」一次生成多篇底层原理卡片。`,
        'success',
      );
    } catch (err) {
      notifyImport(err instanceof Error ? err.message : '拉取所选仓库文件失败。', 'error');
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleFetchSelectedSitePages(urls: string[]) {
    setImportFeedback(null);
    setFetchingDoc(true);
    try {
      const bundle = await fetchDocsSiteBundle(urls, settings, 34000);
      setRawContent(bundle.content);
      setDistillMode(bundle.fetchedPages.length > 1 ? 'multi' : 'single');
      notifyImport(
        `已批量抓取 ${bundle.fetchedPages.length} 个官网文档页面（共 ${bundle.content.length} 字符），可直接点击下方按钮一次拆解为多篇源码/架构专题卡片。`,
        'success',
      );
    } catch (err) {
      notifyImport(err instanceof Error ? err.message : '批量抓取官网页面失败。', 'error');
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleScanGithubRepo(targetUrl: string) {
    setImportFeedback(null);
    setDiscoveredSite(null);
    setSelectedSiteUrls([]);
    setFetchingDoc(true);
    try {
      const discovered = await discoverGithubRepoDocs(targetUrl);
      setDiscoveredRepo(discovered);
      const defaultPaths = discovered.files.slice(0, 8).map((f) => f.path);
      setSelectedRepoPaths(defaultPaths);
      autoPickDimensionsFromCategories(discovered.files.slice(0, 8).map((f) => f.category));

      const bundle = await fetchGithubRepoBundle(discovered, defaultPaths, 32000);
      setRawContent(bundle.content);
      setDistillMode('multi');
      if (!frameworkName.trim()) {
        setFrameworkName(discovered.repo);
      }
      notifyImport(
        `已扫描 ${discovered.owner}/${discovered.repo}@${discovered.branch}，发现 ${discovered.files.length} 份核心文件并自动合并拉取前 ${bundle.fetchedFiles.length} 份（${bundle.content.length} 字符）。你可勾选调整文件后一键拆解多篇专题。`,
        'success',
      );
    } catch (err) {
      notifyImport(err instanceof Error ? err.message : '扫描 GitHub 仓库失败。', 'error');
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleScanDocsSite(targetUrl: string, fallbackReason?: string) {
    setImportFeedback(null);
    setDiscoveredRepo(null);
    setSelectedRepoPaths([]);
    setSiteCategoryFilter('all');
    setSiteSearchQuery('');
    setFetchingDoc(true);
    try {
      const site = await discoverDocsSite(targetUrl, settings);
      setDiscoveredSite(site);
      const defaultUrls = site.pages.slice(0, 8).map((p) => p.url);
      setSelectedSiteUrls(defaultUrls);
      autoPickDimensionsFromCategories(site.pages.slice(0, 8).map((p) => p.category));

      const bundle = await fetchDocsSiteBundle(defaultUrls, settings, 34000);
      setRawContent(bundle.content);
      setDistillMode(bundle.fetchedPages.length > 1 ? 'multi' : 'single');
      if (!frameworkName.trim() && site.siteTitle) {
        const cleanedTitle = site.siteTitle.split(/\s*[|\-–—]\s*/)[0]?.trim();
        if (cleanedTitle) setFrameworkName(cleanedTitle);
      }
      notifyImport(
        `已穿透官网目录发现 ${site.totalDiscovered} 个文档页面，并自动合并拉取前 ${bundle.fetchedPages.length} 个核心模块页（${bundle.content.length} 字符）${site.githubRepoUrl ? '；同时检测到开源 GitHub 仓库，可一键切至源码扫描' : ''}。`,
        'success',
      );
    } catch (err) {
      const siteMsg = err instanceof Error ? err.message : '扫描官网文档目录失败。';
      if (fallbackReason) {
        notifyImport(
          `GitHub Pages 直连仓库失败（${fallbackReason}），降级本地代理扫描站点也失败（${siteMsg}）。`,
          'error',
        );
      } else {
        notifyImport(siteMsg, 'error');
      }
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleFetchSinglePageOnly() {
    if (!docUrl.trim()) {
      notifyImport('请先输入链接。', 'error');
      return;
    }
    setImportFeedback(null);
    setDiscoveredRepo(null);
    setSelectedRepoPaths([]);
    setDiscoveredSite(null);
    setSelectedSiteUrls([]);
    setFetchingDoc(true);
    try {
      const fetched = await fetchOfficialDocContent(docUrl, settings);
      setRawContent(fetched.content);
      notifyImport(
        `已${fetched.via === 'direct' ? '直连免代理' : '经本地代理'}获取单页「${fetched.title}」（${fetched.content.length} 字符${fetched.truncated ? '，已截断前 18000 字符' : ''}）。`,
        'success',
      );
    } catch (err) {
      notifyImport(err instanceof Error ? err.message : '抓取单页文档失败。', 'error');
    } finally {
      setFetchingDoc(false);
    }
  }

  async function handleFetchDoc() {
    if (!docUrl.trim()) {
      notifyImport(
        '请先输入 GitHub 仓库链接、GitHub Pages 文档链接、源码链接或官网文档链接。',
        'error',
      );
      return;
    }

    // 1. GitHub repository root / tree URL -> zero-proxy multi-file scan
    if (parseGithubRepoUrl(docUrl)) {
      await handleScanGithubRepo(docUrl);
      return;
    }

    // 2. GitHub Pages (*.github.io/<repo>) -> try zero-proxy GitHub repo scan first,
    //    gracefully fall back to local proxy docs crawler if repo is private / renamed / rate-limited
    if (githubPagesRef) {
      setImportFeedback(null);
      setDiscoveredSite(null);
      setSelectedSiteUrls([]);
      setFetchingDoc(true);
      let ghFallbackReason = '';
      try {
        const discovered = await discoverGithubRepoDocs(docUrl);
        setDiscoveredRepo(discovered);
        const defaultPaths = discovered.files.slice(0, 8).map((f) => f.path);
        setSelectedRepoPaths(defaultPaths);
        autoPickDimensionsFromCategories(discovered.files.slice(0, 8).map((f) => f.category));

        const bundle = await fetchGithubRepoBundle(discovered, defaultPaths, 32000);
        setRawContent(bundle.content);
        setDistillMode('multi');
        if (!frameworkName.trim()) {
          setFrameworkName(discovered.repo);
        }
        notifyImport(
          `已识别 GitHub Pages 站点，免代理直连扫描 ${discovered.owner}/${discovered.repo}@${discovered.branch}，发现 ${discovered.files.length} 份核心章节并自动合并拉取前 ${bundle.fetchedFiles.length} 份（${bundle.content.length} 字符）。可勾选调整章节后一键拆解。`,
          'success',
        );
        return;
      } catch (err) {
        ghFallbackReason = err instanceof Error ? err.message : '无法直连 GitHub 仓库';
      } finally {
        setFetchingDoc(false);
      }
      await handleScanDocsSite(docUrl, ghFallbackReason);
      return;
    }

    // 3. Direct single raw/markdown/blob file URL -> direct zero-proxy fetch
    if (isDirectSingleFileUrl(docUrl)) {
      await handleFetchSinglePageOnly();
      return;
    }

    // 4. Documentation website URL -> 2-hop multi-page discovery + batch fetch via companion proxy
    await handleScanDocsSite(docUrl);
  }

  async function handleDistillAndSave() {
    const trimmedName = frameworkName.trim();
    if (!trimmedName) {
      notifyImport('请先填写归属框架名称（如 Agentic RL Lab、DeerFlow、Eino、LangGraph）。', 'error');
      return;
    }
    if (rawContent.trim().length < 80) {
      notifyImport('请先扫描官网目录/仓库源码，或直接粘贴至少 80 字的技术文档/源码正文。', 'error');
      return;
    }

    setImportFeedback(null);
    setDistilling(true);
    try {
      const topics =
        distillMode === 'multi'
          ? await distillFrameworkDocToTopicsWithLlm(settings, {
              frameworkName: trimmedName,
              sourceUrl: docUrl.trim(),
              rawContent,
              targetDimensions: selectedDimensions,
              focusHint: focusHint.trim(),
              maxTopics: Math.max(3, Math.min(8, selectedDimensions.length || 6)),
            })
          : [
              await distillFrameworkDocToTopicWithLlm(settings, {
                frameworkName: trimmedName,
                sourceUrl: docUrl.trim(),
                rawContent,
                focusHint: focusHint.trim(),
              }),
            ];

      if (topics.length === 0) {
        throw new Error('模型未返回有效专题章节，请重试或勾选「单篇精准提炼」。');
      }

      const nameKey = canonicalKey(trimmedName);
      const matchedExisting = mergedSkills.find(
        (s) =>
          canonicalKey(s.name) === nameKey ||
          canonicalKey(s.id) === nameKey ||
          s.aliases.some((alias) => canonicalKey(alias) === nameKey),
      );
      const targetId = matchedExisting?.id ?? slugifyFrameworkId(trimmedName);
      const parsedAliases = aliasesInput
        .split(/[,，、\n]+/)
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean);

      const inferredRepoUrl =
        discoveredRepo
          ? `https://github.com/${discoveredRepo.owner}/${discoveredRepo.repo}`
          : discoveredSite?.githubRepoUrl ||
            /^https?:\/\/github\.com\/[^/]+\/[^/]+/i.exec(docUrl.trim())?.[0] ||
            '';

      const skillPayload: FrameworkSkill = {
        id: targetId,
        name: matchedExisting?.name ?? trimmedName,
        source: matchedExisting?.source ?? 'custom',
        versionNote: matchedExisting?.versionNote ?? '用户从官方文档 / 源码提炼',
        docsHomeUrl: matchedExisting?.docsHomeUrl || discoveredSite?.docsEntryUrl || docUrl.trim(),
        repoUrl: matchedExisting?.repoUrl || inferredRepoUrl,
        aliases: Array.from(
          new Set([
            ...(matchedExisting?.aliases ?? []),
            trimmedName.toLowerCase(),
            ...parsedAliases,
          ]),
        ),
        description:
          matchedExisting?.description ||
          discoveredRepo?.description ||
          (discoveredSite?.siteTitle ? `${discoveredSite.siteTitle} 官方文档提炼知识库 Skill。` : '') ||
          `由 ${trimmedName} 官方文档与源码提炼的技术原理知识库 Skill。`,
        lastSyncedAt: new Date().toISOString().slice(0, 10),
        topics,
      };

      onUpsertCustomSkill(skillPayload, saveMode);
      setSelectedSkillId(targetId);
      setTab('browse');
      setRawContent('');
      setFocusHint('');
      setImportFeedback(null);
      const verb = matchedExisting
        ? saveMode === 'replace'
          ? '覆盖重建'
          : '追加写入'
        : '新建并保存';
      const successMsg =
        topics.length > 1
          ? `已${verb}「${skillPayload.name}」（共 ${topics.length} 章原理调研卡片），已自动定位到左侧 Skills 列表。`
          : `已${verb}「${skillPayload.name}」知识库：${topics[0]?.title ?? ''}。`;
      setBrowseBanner(successMsg);
      onNotify(successMsg, 'success');
      requestAnimationFrame(() => {
        document.getElementById(`kb-skill-${targetId}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'AI 提炼技术原理 Skill 失败。';
      notifyImport(errMsg, 'error');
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
                onClick={handleStartNewImport}
                className="inline-flex items-center gap-1 rounded-md border border-[#0f766e]/35 bg-[#0f766e]/8 px-2 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/15"
              >
                <Plus className="h-3 w-3" />
                <span>新建 / 抓取</span>
              </button>
            </div>

            <div className="space-y-2">
              {mergedSkills.map((skill) => {
                const isSelected = activeSkill?.id === skill.id && tab === 'browse';
                const isPinned = pinnedSkillIds.includes(skill.id);
                const isDisabled = disabledSkillIds.includes(skill.id);
                const isCustomOnly = !BUILTIN_SKILL_IDS.has(skill.id);
                const customTopicCount = skill.topics.filter(
                  (t) => !BUILTIN_TOPIC_IDS.has(t.id),
                ).length;

                return (
                  <div
                    id={`kb-skill-${skill.id}`}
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
                          {skill.topics.length} 章原理
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-1.5 py-0.5 text-[10px] text-[#57534e]">
                          {BUILTIN_SKILL_IDS.has(skill.id) ? '内置调研版' : '自定义导入'}
                        </span>
                        {!isCustomOnly && customTopicCount > 0 && (
                          <span className="rounded border border-[#fde68a] bg-[#fffbeb] px-1.5 py-0.5 text-[10px] text-[#92400e]">
                            +{customTopicCount} 自定义
                          </span>
                        )}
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
                            onNotify(`已删除自定义知识库「${skill.name}」。`, 'info');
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
                  {browseBanner && (
                    <div
                      role="status"
                      className="flex items-start justify-between gap-2 rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-3.5 py-2.5 text-xs text-[#047857]"
                    >
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="leading-relaxed">{browseBanner}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBrowseBanner(null)}
                        className="rounded p-0.5 opacity-70 hover:opacity-100"
                        aria-label="关闭提示"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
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

                    {/* Rebuild & Delete / Clear Custom Topics Action Bar */}
                    {(() => {
                      const isBuiltin = BUILTIN_SKILL_IDS.has(activeSkill.id);
                      const customTopicCount = activeSkill.topics.filter(
                        (t) => !BUILTIN_TOPIC_IDS.has(t.id),
                      ).length;
                      return (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#e5e5e0] pt-2.5">
                          <button
                            type="button"
                            onClick={() => handleStartRebuild(activeSkill)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#0f766e]/35 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/8"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>
                              {isBuiltin ? '补充 / 重建自定义卡片' : '重新抓取并覆盖重建'}
                            </span>
                          </button>

                          {isBuiltin && customTopicCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveCustomSkill(activeSkill.id, true);
                                onNotify(
                                  `已一键清空「${activeSkill.name}」下的 ${customTopicCount} 篇自定义卡片，已恢复纯内置调研版。`,
                                  'info',
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-[#fecdd3] bg-[#fff1f2] px-2.5 py-1 text-[11px] font-medium text-[#be123c] hover:bg-[#ffe4e6]"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>清空 {customTopicCount} 篇自定义卡片（恢复纯内置）</span>
                            </button>
                          )}

                          {!isBuiltin && (
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveCustomSkill(activeSkill.id, false);
                                setSelectedSkillId('ragflow');
                                onNotify(`已删除自定义知识库「${activeSkill.name}」。`, 'info');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-[#fecdd3] bg-[#fff1f2] px-2.5 py-1 text-[11px] font-medium text-[#be123c] hover:bg-[#ffe4e6]"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>删除整个 Skill</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Chapter TOC Navigation & Expand/Collapse Controls */}
                  {activeSkill.topics.length > 1 && (
                    <div className="rounded-lg border border-[#e5e5e0] bg-white p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[#171717]">
                          <ListTree className="h-3.5 w-3.5 text-[#0f766e]" />
                          <span>专题目录（共 {activeSkill.topics.length} 章，点击定位）</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setAllTopicsCollapsed(
                                activeSkill.topics.map((t) => t.id),
                                false,
                              )
                            }
                            className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[#57534e] hover:border-[#0f766e] hover:text-[#0f766e]"
                          >
                            全部展开
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAllTopicsCollapsed(
                                activeSkill.topics.map((t) => t.id),
                                true,
                              )
                            }
                            className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[#57534e] hover:border-[#0f766e] hover:text-[#0f766e]"
                          >
                            全部收起
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {activeSkill.topics.map((topic, idx) => (
                          <button
                            key={topic.id}
                            type="button"
                            onClick={() => jumpToTopic(topic.id)}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2 py-1 text-left text-[11px] text-[#292524] transition-colors hover:border-[#0f766e] hover:bg-[#0f766e]/5 hover:text-[#0f766e]"
                          >
                            <span className="font-mono text-[10px] font-semibold text-[#0f766e]">
                              #{idx + 1}
                            </span>
                            <span className="truncate">{topic.title}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-3.5">
                    {activeSkill.topics.map((topic, idx) => {
                      const isCustomTopic = !BUILTIN_TOPIC_IDS.has(topic.id);
                      const isCollapsed = Boolean(collapsedTopics[topic.id]);
                      return (
                        <article
                          id={`kb-topic-${topic.id}`}
                          key={topic.id}
                          className="scroll-mt-3 overflow-hidden rounded-lg border border-[#e5e5e0] bg-white text-xs shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2 border-b border-[#f0efea] bg-[#faf9f6]/80 px-4 py-3">
                            <button
                              type="button"
                              onClick={() => toggleTopicCollapsed(topic.id)}
                              className="flex min-w-0 flex-1 items-start gap-2 text-left"
                            >
                              <span className="mt-0.5 shrink-0 rounded bg-[#0f766e]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0f766e]">
                                #{idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="text-[13px] font-semibold text-[#171717]">
                                    {topic.title}
                                  </h3>
                                  {isCustomTopic && (
                                    <span className="rounded border border-[#0f766e]/30 bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] text-[#047857]">
                                      自定义提炼
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="mt-0.5 shrink-0 text-[#57534e]">
                                {isCollapsed ? (
                                  <ChevronDown className="h-4 w-4" />
                                ) : (
                                  <ChevronUp className="h-4 w-4" />
                                )}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {topic.sourceUrl && (
                                <a
                                  href={topic.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[10px] text-[#0f766e] hover:border-[#0f766e]"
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

                          {!isCollapsed && (
                            <div className="space-y-3.5 p-4">
                              {/* Structured Research-Report Markdown Body */}
                              <div className="rounded-md border border-[#f0efea] bg-[#fdfdfb] px-3.5 py-3">
                                <CoachMarkdown content={topic.internalsSummary} />
                              </div>

                              {topic.codeOrConfigAnchors.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-1 text-[11px] font-semibold text-[#57534e]">
                                    <Layers className="h-3 w-3 text-[#0f766e]" />
                                    <span>核心机制与关键参数</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {topic.codeOrConfigAnchors.map((anchor) => (
                                      <span
                                        key={anchor}
                                        className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[10.5px] text-[#171717]"
                                      >
                                        {anchor}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {topic.resumeAngles.length > 0 && (
                                <div className="rounded-md border border-[#a7f3d0] bg-[#ecfdf5]/50 p-2.5">
                                  <div className="font-semibold text-[#047857]">
                                    简历工程化落点参考
                                  </div>
                                  <ul className="mt-1 space-y-1 text-[#292524]">
                                    {topic.resumeAngles.map((angle, aIdx) => (
                                      <li key={aIdx}>· {angle}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {topic.interviewProbes.length > 0 && (
                                <div className="rounded-md border border-[#fde68a] bg-[#fffbeb]/60 p-2.5">
                                  <div className="font-semibold text-[#92400e]">
                                    面试官高频深挖点
                                  </div>
                                  <ul className="mt-1 space-y-1 text-[#57534e]">
                                    {topic.interviewProbes.map((probe, pIdx) => (
                                      <li key={pIdx}>· {probe}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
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
                      <span>支持 GitHub 仓库 / GitHub Pages 免代理整仓扫描 + 官网多级文档目录穿透</span>
                    </div>
                    <p className="mt-1 leading-relaxed text-[#57534e]">
                      粘贴 <strong>GitHub 仓库链接</strong>（如{' '}
                      <code className="font-mono">https://github.com/Tencent/WeKnora</code>）或{' '}
                      <strong>GitHub Pages 文档站</strong>（如{' '}
                      <code className="font-mono">
                        https://datawhalechina.github.io/agentic-rl-lab/
                      </code>
                      ），均自动映射对应开源仓库<strong>免代理直连扫描</strong>；粘贴独立官网（如{' '}
                      <code className="font-mono">https://weknora.weixin.qq.com/</code>、
                      <code className="font-mono">https://ragflow.io/docs/</code>
                      ）则经本地代理穿透全站目录，最终抽象为{' '}
                      <strong>3-8 章含设计痛点、算法公式、参数权重表与数值推演</strong>
                      的技术调研卡片。
                    </p>
                  </div>

                  {/* Quick Presets */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[#57534e]">常用框架仓库 / 核心源码快捷入口：</div>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGGESTED_DOC_PRESETS.map((preset) => (
                        <button
                          key={preset.url}
                          type="button"
                          onClick={() => {
                            setFrameworkName(preset.frameworkName);
                            setDocUrl(preset.url);
                            setFocusHint(preset.hint);
                            setDistillMode(preset.kind === 'file' ? 'single' : 'multi');
                            if (preset.frameworkId === 'ragflow' || preset.frameworkId === 'weknora') {
                              setSelectedDimensions([...RAG_DISTILL_DIMENSIONS]);
                            } else if (preset.frameworkId === 'agentic_rl_lab') {
                              setSelectedDimensions([...RL_DISTILL_DIMENSIONS]);
                            } else {
                              setSelectedDimensions([...AGENT_DISTILL_DIMENSIONS]);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#171717] hover:border-[#0f766e] hover:text-[#0f766e]"
                          title={preset.hint}
                        >
                          {preset.kind === 'repo' && (
                            <span className="rounded bg-[#0f766e]/10 px-1 py-0.5 text-[9px] font-semibold text-[#0f766e]">
                              整仓
                            </span>
                          )}
                          <span>{preset.label}</span>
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
                        placeholder="如：Agentic RL Lab / DeerFlow / RAGFlow / Eino / LangGraph"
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
                        placeholder="如：grpo, dapo, eino, langgraph, agentscope"
                        className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-[#171717]">
                      官网文档链接 / GitHub Pages 链接 / GitHub 仓库链接 / 单源码链接
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="url"
                        value={docUrl}
                        onChange={(e) => setDocUrl(e.target.value)}
                        placeholder="GitHub 仓库 / *.github.io/<repo>（免代理）或官网文档地址（本地代理扫目录）"
                        className="min-w-[240px] flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={fetchingDoc || !docUrl.trim()}
                        onClick={() => void handleFetchDoc()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#0f766e] bg-[#0f766e]/8 px-3.5 py-2 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/15 disabled:opacity-50"
                      >
                        {fetchingDoc ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isRepoUrlInput || isGithubPagesInput ? (
                          <FolderSearch className="h-3.5 w-3.5" />
                        ) : isDocsSiteUrlInput ? (
                          <Globe className="h-3.5 w-3.5" />
                        ) : (
                          <DownloadCloud className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {fetchingDoc
                            ? '扫描拉取中...'
                            : isRepoUrlInput
                              ? '扫描仓库并批量拉取'
                              : isGithubPagesInput
                                ? '免代理扫 GitHub Pages 仓库'
                                : isDocsSiteUrlInput
                                  ? '扫描站点目录并批量拉取'
                                  : '抓取正文/源码'}
                        </span>
                      </button>
                      {isGithubPagesInput && (
                        <button
                          type="button"
                          disabled={fetchingDoc || !docUrl.trim()}
                          onClick={() => void handleScanDocsSite(docUrl)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e5e5e0] bg-white px-2.5 py-2 text-[11px] font-medium text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#171717] disabled:opacity-50"
                          title="改用本地代理抓取渲染后的网页目录（适合私有仓库或自定义构建站点）"
                        >
                          <Globe className="h-3 w-3" />
                          <span>经代理扫网页</span>
                        </button>
                      )}
                      {isDocsSiteUrlInput && (
                        <button
                          type="button"
                          disabled={fetchingDoc || !docUrl.trim()}
                          onClick={() => void handleFetchSinglePageOnly()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e5e5e0] bg-white px-2.5 py-2 text-[11px] font-medium text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#171717] disabled:opacity-50"
                          title="不扫描子目录，仅拉取当前这一页正文"
                        >
                          <span>仅抓单页</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Discovered Official Docs Site Pages Picker */}
                  {discoveredSite && (
                    <div className="space-y-2.5 rounded-lg border border-[#0f766e]/30 bg-[#faf9f6] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-[#171717]">
                            已发现官网文档目录：{discoveredSite.siteTitle}（共 {discoveredSite.totalDiscovered} 页，已勾选{' '}
                            {selectedSiteUrls.length}/12 页）
                          </div>
                          {discoveredSite.docsEntryUrl && (
                            <div className="font-mono text-[10px] text-[#57534e]">
                              文档入口：{discoveredSite.docsEntryUrl}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {discoveredSite.githubRepoUrl && (
                            <button
                              type="button"
                              disabled={fetchingDoc}
                              onClick={() => {
                                const ghUrl = discoveredSite.githubRepoUrl!;
                                setDocUrl(ghUrl);
                                void handleScanGithubRepo(ghUrl);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#171717] bg-[#171717] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#292524] disabled:opacity-50"
                              title={`检测到官网关联开源仓库 ${discoveredSite.githubRepoUrl}，点击直接扫描仓库源码与 Docs`}
                            >
                              <GitBranch className="h-3 w-3" />
                              <span>切到关联 GitHub 源码仓</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={fetchingDoc || selectedSiteUrls.length === 0}
                            onClick={() => void handleFetchSelectedSitePages(selectedSiteUrls)}
                            className="inline-flex items-center gap-1 rounded border border-[#0f766e] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/10 disabled:opacity-50"
                          >
                            <DownloadCloud className="h-3 w-3" />
                            <span>重新合并拉取已选页面</span>
                          </button>
                        </div>
                      </div>

                      {/* Category Filter + Search Filter */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="relative min-w-[160px] flex-1">
                          <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-[#78716c]" />
                          <input
                            type="text"
                            value={siteSearchQuery}
                            onChange={(e) => setSiteSearchQuery(e.target.value)}
                            placeholder="筛选模块名或路径（如：分块、检索、Agent、记忆、沙箱）"
                            className="w-full rounded border border-[#e5e5e0] bg-white py-1 pr-2 pl-6 text-[11px] text-[#171717] focus:border-[#0f766e] focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setSiteCategoryFilter('all')}
                          className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                            siteCategoryFilter === 'all'
                              ? 'border-[#0f766e] bg-[#0f766e] text-white'
                              : 'border-[#e5e5e0] bg-white text-[#57534e]'
                          }`}
                        >
                          全部({discoveredSite.pages.length})
                        </button>
                        {(
                          Array.from(
                            new Set(discoveredSite.pages.map((p) => p.category)),
                          ) as RepoFileCategory[]
                        ).map((cat) => {
                          const count = discoveredSite.pages.filter((p) => p.category === cat).length;
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setSiteCategoryFilter(cat)}
                              className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                                siteCategoryFilter === cat
                                  ? 'border-[#0f766e] bg-[#0f766e] text-white'
                                  : 'border-[#e5e5e0] bg-white text-[#57534e]'
                              }`}
                            >
                              {REPO_CATEGORY_LABELS[cat]}({count})
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid max-h-52 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                        {discoveredSite.pages
                          .filter((page) => {
                            if (siteCategoryFilter !== 'all' && page.category !== siteCategoryFilter) {
                              return false;
                            }
                            if (!siteSearchQuery.trim()) return true;
                            const q = siteSearchQuery.trim().toLowerCase();
                            return (
                              page.title.toLowerCase().includes(q) ||
                              page.path.toLowerCase().includes(q)
                            );
                          })
                          .map((page) => {
                            const checked = selectedSiteUrls.includes(page.url);
                            return (
                              <label
                                key={page.url}
                                className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                                  checked
                                    ? 'border-[#0f766e]/40 bg-white text-[#171717]'
                                    : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSitePageUrl(page.url)}
                                  className="accent-[#0f766e]"
                                />
                                <span className="shrink-0 rounded bg-[#0f766e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                                  {REPO_CATEGORY_LABELS[page.category]}
                                </span>
                                <span className="min-w-0 flex-1 truncate" title={`${page.title} (${page.path})`}>
                                  <span className="font-medium text-[#171717]">{page.title}</span>{' '}
                                  <span className="font-mono text-[10px] text-[#78716c]">
                                    {page.path}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* Discovered GitHub Repository Files Picker */}
                  {discoveredRepo && (
                    <div className="space-y-2 rounded-lg border border-[#0f766e]/30 bg-[#faf9f6] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold text-[#171717]">
                          已发现仓库核心文件：{discoveredRepo.owner}/{discoveredRepo.repo}@
                          {discoveredRepo.branch}（勾选 {selectedRepoPaths.length}/
                          {discoveredRepo.files.length} 份）
                        </div>
                        <button
                          type="button"
                          disabled={fetchingDoc || selectedRepoPaths.length === 0}
                          onClick={() =>
                            void handleFetchSelectedRepoFiles(discoveredRepo, selectedRepoPaths)
                          }
                          className="inline-flex items-center gap-1 rounded border border-[#0f766e] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/10 disabled:opacity-50"
                        >
                          <DownloadCloud className="h-3 w-3" />
                          <span>重新合并拉取已选文件</span>
                        </button>
                      </div>
                      <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                        {discoveredRepo.files.map((file) => {
                          const checked = selectedRepoPaths.includes(file.path);
                          return (
                            <label
                              key={file.path}
                              className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                                checked
                                  ? 'border-[#0f766e]/40 bg-white text-[#171717]'
                                  : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRepoFilePath(file.path)}
                                className="accent-[#0f766e]"
                              />
                              <span className="shrink-0 rounded bg-[#0f766e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                                {REPO_CATEGORY_LABELS[file.category]}
                              </span>
                              <span className="truncate font-mono text-[10px]" title={file.path}>
                                {file.path}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Distillation Mode & Subsystem Dimension Selectors */}
                  <div className="space-y-2.5 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-medium text-[#171717]">
                        <Layers className="h-3.5 w-3.5 text-[#0f766e]" />
                        <span>提炼模式</span>
                      </div>
                      <div className="inline-flex rounded-md border border-[#e5e5e0] bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setDistillMode('multi')}
                          className={`rounded px-2.5 py-1 font-medium transition-colors ${
                            distillMode === 'multi'
                              ? 'bg-[#0f766e] text-white'
                              : 'text-[#57534e] hover:text-[#171717]'
                          }`}
                        >
                          多专题拆解（一次生成 3-6 篇）
                        </button>
                        <button
                          type="button"
                          onClick={() => setDistillMode('single')}
                          className={`rounded px-2.5 py-1 font-medium transition-colors ${
                            distillMode === 'single'
                              ? 'bg-[#171717] text-white'
                              : 'text-[#57534e] hover:text-[#171717]'
                          }`}
                        >
                          单篇精准提炼（1 篇）
                        </button>
                      </div>
                    </div>

                    {distillMode === 'multi' && (
                      <div className="space-y-2 border-t border-[#e5e5e0] pt-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-[#57534e]">
                            目标拆解子系统维度（勾选期望覆盖的功能模块）：
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => setSelectedDimensions([...AGENT_DISTILL_DIMENSIONS])}
                              className="rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[#0f766e] hover:border-[#0f766e]"
                            >
                              Agent 框架 6 维
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedDimensions([...RAG_DISTILL_DIMENSIONS])}
                              className="rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[#0f766e] hover:border-[#0f766e]"
                            >
                              RAG 检索 5 维
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedDimensions([...RL_DISTILL_DIMENSIONS])}
                              className="rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[#0f766e] hover:border-[#0f766e]"
                            >
                              RL / 后训练 6 维
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            ...AGENT_DISTILL_DIMENSIONS,
                            ...RAG_DISTILL_DIMENSIONS,
                            ...RL_DISTILL_DIMENSIONS,
                          ].map((dim) => {
                            const active = selectedDimensions.includes(dim);
                            return (
                              <button
                                key={dim}
                                type="button"
                                onClick={() => toggleDimension(dim)}
                                className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                                  active
                                    ? 'border-[#0f766e] bg-[#0f766e]/10 font-medium text-[#0f766e]'
                                    : 'border-[#e5e5e0] bg-white text-[#57534e] hover:border-[#0f766e]/40'
                                }`}
                              >
                                {active ? '✓ ' : '+ '}
                                {dim}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-[#171717]">
                      提炼重点提示（可选）
                    </label>
                    <input
                      type="text"
                      value={focusHint}
                      onChange={(e) => setFocusHint(e.target.value)}
                      placeholder="例如：重点提取上下文压缩策略、工具延迟加载、记忆淘汰公式、多 Agent 协作边界和核心源码路径"
                      className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="font-medium text-[#171717]">
                        原始文档 / 源码正文（抓取或整仓合并后自动填充，也可直接手动粘贴）
                      </label>
                      <span className="font-mono text-[11px] text-[#57534e]">
                        {rawContent.length} 字符
                      </span>
                    </div>
                    <textarea
                      rows={8}
                      value={rawContent}
                      onChange={(e) => setRawContent(e.target.value)}
                      placeholder="粘贴 GitHub 仓库链接点击「扫描仓库并批量拉取」，或在此直接粘贴多段官方文档正文/源码片段..."
                      className="w-full rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3 font-mono text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {importFeedback && (
                    <div
                      role={importFeedback.tone === 'error' ? 'alert' : 'status'}
                      className={`flex items-start justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                        importFeedback.tone === 'error'
                          ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
                          : importFeedback.tone === 'success'
                            ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]'
                            : 'border-[#e5e5e0] bg-[#faf9f6] text-[#171717]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {importFeedback.tone === 'error' ? (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        ) : (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0f766e]" />
                        )}
                        <span className="leading-relaxed break-words">{importFeedback.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setImportFeedback(null)}
                        className="rounded p-0.5 opacity-70 hover:opacity-100"
                        aria-label="关闭提示"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="space-y-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      {!trimmedFrameworkName ? (
                        <span className="text-[#b45309]">
                          目标归属：请先填写上方「归属框架名称」（将新建独立 Skill 到左侧列表）
                        </span>
                      ) : matchedTargetSkill ? (
                        <span className="text-[#92400e]">
                          目标归属：将{saveMode === 'replace' ? '覆盖重建' : '追加到'}已有 Skill「
                          <strong>{matchedTargetSkill.name}</strong>
                          」（如需新建独立 Skill，请修改上方框架名称）
                        </span>
                      ) : (
                        <span className="text-[#047857]">
                          目标归属：将新建独立 Skill「<strong>{trimmedFrameworkName}</strong>
                          」并显示在左侧列表
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e5e0] pt-2">
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-medium text-[#171717]">写入策略：</span>
                        <div className="inline-flex rounded-md border border-[#e5e5e0] bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => setSaveMode('append')}
                            className={`rounded px-2 py-0.5 font-medium transition-colors ${
                              saveMode === 'append'
                                ? 'bg-[#0f766e] text-white'
                                : 'text-[#57534e] hover:text-[#171717]'
                            }`}
                          >
                            {matchedTargetSkill ? '追加新专题' : '新建 Skill'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSaveMode('replace')}
                            className={`rounded px-2 py-0.5 font-medium transition-colors ${
                              saveMode === 'replace'
                                ? 'bg-[#b45309] text-white'
                                : 'text-[#57534e] hover:text-[#171717]'
                            }`}
                          >
                            覆盖重建（清空旧自定义）
                          </button>
                        </div>
                      </div>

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
                        <span>
                          {distilling
                            ? distillMode === 'multi'
                              ? '正在按设计逻辑与公式拆解 Skill...'
                              : '正在提炼设计逻辑与公式 Skill...'
                            : !matchedTargetSkill
                              ? distillMode === 'multi'
                                ? 'AI 多专题拆解并新建 Skill（3-8 章）'
                                : 'AI 单篇提炼并新建 Skill'
                              : saveMode === 'replace'
                                ? distillMode === 'multi'
                                  ? 'AI 多专题拆解并覆盖重建（3-8 章）'
                                  : 'AI 单篇提炼并覆盖重建'
                                : distillMode === 'multi'
                                  ? 'AI 多专题拆解并追加（3-8 章）'
                                  : 'AI 单篇提炼并追加'}
                        </span>
                      </button>
                    </div>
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
