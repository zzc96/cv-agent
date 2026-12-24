import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Columns2,
  Compass,
  Database,
  ExternalLink,
  EyeOff,
  FileText,
  GitBranch,
  Layers,
  Link2,
  ListChecks,
  Loader2,
  MessageSquareText,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { detectMentionedFrameworks } from '../domain/depthRubric';
import {
  BUILTIN_FRAMEWORK_SKILLS,
  retrieveFrameworkSkillContext,
} from '../domain/frameworkSkills';
import { computeRealismScore } from '../domain/realismCheck';
import { projectBody } from '../domain/resumeContent';
import { TRACK_REGISTRY } from '../domain/tracks';
import type {
  GithubProjectAnalysisSummary,
  JobDescription,
  LlmSettings,
  ProjectAudit,
  ProjectBlueprint,
  ProjectItem,
  ProjectStructuredDraft,
  RealismRuleId,
  ResumeDoc,
  TargetTrackId,
  WorkspaceStep,
} from '../domain/types';
import {
  auditProjectsWithLlm,
  condenseProjectDraftWithLlm,
  countDraftCharacters,
  deepenProjectDraftWithLlm,
  expandProjectWithBlueprintLlm,
  expandProjectWithLlm,
  generateProjectFromGithubRepoWithLlm,
  type FrameworkSkillContextInput,
  type ProjectConcisenessMode,
  type ProjectEvidenceMode,
  type ProjectWritingStyle,
} from '../services/agentWorkflows';
import { parseGithubProjectUrl } from '../services/githubProjectImporter';
import { CoachMarkdown } from './LazyCoachMarkdown';

interface ProjectWorkbenchStepProps {
  projects: ProjectItem[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  resume: ResumeDoc | null;
  activeJd: JobDescription | null;
  targetTrack: TargetTrackId;
  settings: LlmSettings;
  skillContext: FrameworkSkillContextInput;
  onTogglePinSkill: (skillId: string) => void;
  onOpenKnowledgeBase: () => void;
  onAddProjectByName: (payload: {
    id?: string;
    name: string;
    companyOrContext?: string;
    period?: string;
    role?: string;
    userHint?: string;
    originalText?: string;
    repoUrl?: string;
    githubAnalysis?: GithubProjectAnalysisSummary | null;
  }) => void;
  onUpdateProjectMeta: (
    projectId: string,
    patch: Partial<
      Pick<
        ProjectItem,
        | 'name'
        | 'companyOrContext'
        | 'period'
        | 'role'
        | 'userHint'
        | 'originalText'
        | 'repoUrl'
        | 'githubAnalysis'
      >
    >,
  ) => void;
  onRemoveProject: (projectId: string) => void;
  onApplyAudits: (audits: Record<string, ProjectAudit>) => void;
  onSetDecision: (projectId: string, decision: 'keep' | 'drop') => void;
  onUpdateDraft: (
    projectId: string,
    draft: ProjectStructuredDraft,
    blueprint?: ProjectBlueprint | null,
  ) => void;
  onUpdateBlueprint: (projectId: string, blueprint: ProjectBlueprint | null) => void;
  onGoToInterview: (projectId: string) => void;
  onNavigate: (step: WorkspaceStep) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const RULE_LABELS: Record<RealismRuleId, string> = {
  buzzword_stacking: '热词堆砌',
  unverified_extreme_metric: '未核实极端指标',
  vague_verb: '空泛动词',
  missing_tradeoff: '缺少工程权衡',
  missing_grounding: '落地依据不足',
  shallow_abstraction: '深度不足/偏泛化',
  implausible_premise: '前提存疑/逻辑跳步',
};

const RECOMMENDATION_LABELS = {
  keep: { text: '建议保留', className: 'bg-[#ecfdf5] text-[#047857] border-[#a7f3d0]' },
  rewrite: { text: '建议深化重写', className: 'bg-[#0f766e]/10 text-[#0f766e] border-[#0f766e]/25' },
  drop_candidate: { text: '建议剔除', className: 'bg-[#fff1f2] text-[#be123c] border-[#fecdd3]' },
};

const VERIFY_TAG_REGEX = /[\[【]\s*待(?:核实|确认)[^\]】]*[\]】]/g;

function extractVerifyTags(text: string): string[] {
  const matches = text.match(VERIFY_TAG_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
}

function createEmptyResumeFallback(): ResumeDoc {
  return {
    profile: { name: '', contact: '', targetTitle: '', yearsOfExperience: '', summary: '' },
    education: [],
    skills: [],
    workExperiences: [],
    extraNotes: '',
    rawText: '',
  };
}

const GITHUB_FETCH_MODE_LABELS: Record<GithubProjectAnalysisSummary['fetchMode'], string> = {
  github_api: 'GitHub 公开 API',
  github_api_auth: 'GitHub Token 认证 API',
  companion_api: 'Companion 本地代理（API）',
  companion_zip: 'Companion 免限流源码包（ZIP）',
};

function resolveProjectRepoUrl(project: ProjectItem): string {
  if (project.repoUrl?.trim()) return project.repoUrl.trim();
  if (project.githubAnalysis?.repoUrl?.trim()) return project.githubAnalysis.repoUrl.trim();
  const match = project.originalText.match(
    /https?:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/(?:tree|blob)\/[^\s，。、)）]+)?/i,
  );
  if (!match) return '';
  return match[0].replace(/[.,;:)）]+$/, '');
}

function buildGithubFileBlobUrl(repoUrl: string, branch: string, filePath: string): string {
  const cleanRepo = repoUrl.replace(/\/+$/, '');
  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${cleanRepo}/blob/${encodeURIComponent(branch || 'main')}/${encodedPath}`;
}

function formatGithubPhaseLabel(
  phase: 'fetching' | 'auditing' | 'blueprint' | 'draft' | null,
): string {
  if (phase === 'fetching') return '第 1/4 步：拉取目录树与核心源码...';
  if (phase === 'auditing') return '第 2/4 步：深度审计源码与技术栈白名单...';
  if (phase === 'blueprint') return '第 3/4 步：基于代码事实提炼技术实施方案...';
  return '第 4/4 步：提炼高真实度简历...';
}

const STYLE_SHORT_LABELS: Record<ProjectWritingStyle, string> = {
  structured: '标准结构化',
  visiky: '大厂真人风',
  modular: '硬核模块风',
};

function detectDraftStyleMismatch(draft: ProjectStructuredDraft): string | null {
  const style: ProjectWritingStyle = draft.writingStyle ?? 'structured';
  const nonEmptyChallenges = draft.challenges.map((c) => c.trim()).filter(Boolean);
  if (style === 'modular') {
    const modularPrefixedCount = nonEmptyChallenges.filter((c) =>
      /^(?:[-•*▪]\s*)?(?:\*\*)?[^：:\n]{2,22}(?:\*\*)?[：:]\s*\S/.test(c),
    ).length;
    if (draft.architecture.trim()) {
      return '检测到正文中仍残留旧风格的「主要负责…」总领段，且尚未按「模块名：」重构';
    }
    if (nonEmptyChallenges.length > 0 && modularPrefixedCount < Math.ceil(nonEmptyChallenges.length * 0.6)) {
      return '检测到正文条目缺少「模块名：」加粗前缀（大概率还是之前其他风格的正文）';
    }
    if (/类似[^，。；;]{2,20}助手/.test(draft.background)) {
      return '检测到项目概述仍残留「大厂真人风」类比句式，尚未按硬核模块风重写';
    }
    return null;
  }
  if (style === 'visiky') {
    if (draft.outcomes.some((o) => o.trim())) {
      return '检测到正文仍拆分了独立的量化成果段落，尚未收口为「项目描述 + 主要工作」';
    }
    const modularPrefixedCount = nonEmptyChallenges.filter((c) =>
      /^(?:[-•*▪]\s*)?(?:\*\*)?[^：:\n]{2,16}(?:\*\*)?[：:]\s*\S/.test(c),
    ).length;
    if (nonEmptyChallenges.length > 0 && modularPrefixedCount >= Math.ceil(nonEmptyChallenges.length * 0.6)) {
      return '检测到正文仍带有「模块名：」结构，尚未重写为大厂真人风短句';
    }
    return null;
  }
  if (!draft.architecture.trim() && draft.outcomes.every((o) => !o.trim())) {
    return '检测到正文缺少「架构与选型权衡」与「工程与业务结果」段落，尚未按标准五段式重写';
  }
  return null;
}

export function ProjectWorkbenchStep({
  projects,
  selectedProjectId,
  onSelectProject,
  resume,
  activeJd,
  targetTrack,
  settings,
  skillContext,
  onTogglePinSkill,
  onOpenKnowledgeBase,
  onAddProjectByName,
  onUpdateProjectMeta,
  onRemoveProject,
  onApplyAudits,
  onSetDecision,
  onUpdateDraft,
  onUpdateBlueprint,
  onGoToInterview,
  onNavigate,
  onNotify,
}: ProjectWorkbenchStepProps) {
  const [quickAddMode, setQuickAddMode] = useState<'name' | 'github'>('name');
  const [quickName, setQuickName] = useState('');
  const [quickHint, setQuickHint] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [githubHint, setGithubHint] = useState('');
  const [githubGenerating, setGithubGenerating] = useState(false);
  const [rescanningGithubId, setRescanningGithubId] = useState<string | null>(null);
  const [githubPhase, setGithubPhase] = useState<
    'fetching' | 'auditing' | 'blueprint' | 'draft' | null
  >(null);
  const [showGithubAnalysisDetails, setShowGithubAnalysisDetails] = useState(false);
  const [conciseness, setConciseness] = useState<ProjectConcisenessMode>('standard');
  const [evidenceMode, setEvidenceMode] = useState<ProjectEvidenceMode>('metrics');
  const [writingStyle, setWritingStyle] = useState<ProjectWritingStyle>('structured');
  const [auditingAll, setAuditingAll] = useState(false);
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const [expandPhase, setExpandPhase] = useState<'blueprint' | 'draft' | null>(null);
  const [condensingId, setCondensingId] = useState<string | null>(null);
  const [deepeningId, setDeepeningId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'draft' | 'blueprint'>('draft');
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [showDroppedList, setShowDroppedList] = useState(true);
  const [newTechTag, setNewTechTag] = useState('');

  const latestProjects = useRef(projects);
  useEffect(() => {
    latestProjects.current = projects;
  }, [projects]);

  const generation = useRef(0);
  useEffect(() => () => {
    generation.current += 1;
  }, [targetTrack, activeJd]);

  function canApplyDraft(request: number, original: ProjectItem) {
    if (request !== generation.current) return false;
    const current = latestProjects.current.find((item) => item.id === original.id);
    if (!current) return false;
    if (current.optimizedDraft !== original.optimizedDraft || current.name !== original.name ||
        current.originalText !== original.originalText || current.userHint !== original.userHint ||
        current.role !== original.role || current.companyOrContext !== original.companyOrContext ||
        current.period !== original.period) {
      onNotify('生成期间项目内容有改动，已保留手动编辑的版本。');
      return false;
    }
    return true;
  }

  const pendingProjects = projects.filter((p) => p.decision === 'pending');
  const activeListProjects = projects.filter((p) => p.decision !== 'drop');
  const droppedProjects = projects.filter((p) => p.decision === 'drop');

  const selectedProject =
    projects.find((p) => p.id === selectedProjectId) ??
    activeListProjects[0] ??
    projects[0] ??
    null;

  const activeDetailTab: 'draft' | 'blueprint' =
    detailTab === 'blueprint' && selectedProject?.blueprint ? 'blueprint' : 'draft';

  const matchedSkillContext = useMemo(
    () =>
      retrieveFrameworkSkillContext({
        skills: skillContext.skills,
        pinnedSkillIds: skillContext.pinnedSkillIds,
        disabledSkillIds: skillContext.disabledSkillIds,
        jd: activeJd,
        project: selectedProject,
        queryText: `${quickName} ${quickHint}`,
      }),
    [skillContext, activeJd, selectedProject, quickName, quickHint],
  );

  const availableSkillSummaries = useMemo(() => {
    const builtinIds = new Set(BUILTIN_FRAMEWORK_SKILLS.map((s) => s.id));
    const disabledIds = new Set(skillContext.disabledSkillIds);
    const pinnedIds = new Set(skillContext.pinnedSkillIds);
    return skillContext.skills
      .filter((skill) => !disabledIds.has(skill.id) && skill.topics.length > 0)
      .map((skill) => ({
        id: skill.id,
        name: skill.name,
        topicCount: skill.topics.length,
        pinned: pinnedIds.has(skill.id),
        isCustom: !builtinIds.has(skill.id),
      }));
  }, [skillContext.skills, skillContext.pinnedSkillIds, skillContext.disabledSkillIds]);

  const previewMatchedTopics = useMemo(() => {
    const picked: Array<{ id: string; title: string; skillName: string }> = [];
    const maxPreview = Math.max(3, matchedSkillContext.matches.length);
    for (let round = 0; picked.length < maxPreview; round += 1) {
      let progressed = false;
      for (const match of matchedSkillContext.matches) {
        const topic = match.topics[round];
        if (!topic) continue;
        picked.push({ id: `${match.skill.id}:${topic.id}`, title: topic.title, skillName: match.skill.name });
        progressed = true;
        if (picked.length >= maxPreview) break;
      }
      if (!progressed) break;
    }
    return picked;
  }, [matchedSkillContext.matches]);

  const jdAnchorChips = useMemo(() => {
    if (!activeJd) return [];
    const rawItems = [
      ...detectMentionedFrameworks(activeJd),
      ...activeJd.mustHaveSkills.filter((s) => s.length <= 22),
      ...activeJd.niceToHaveSkills.filter((s) => s.length <= 22),
    ];
    const seen = new Set<string>();
    const chips: string[] = [];
    for (const item of rawItems) {
      const cleaned = item.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push(cleaned);
      if (chips.length >= 10) break;
    }
    return chips;
  }, [activeJd]);

  function appendChipToText(current: string, chip: string): string {
    const trimmed = current.trim();
    if (!trimmed) return chip;
    if (trimmed.toLowerCase().includes(chip.toLowerCase())) return trimmed;
    return `${trimmed}、${chip}`;
  }

  const detectedGithubInName = useMemo(
    () => (quickAddMode === 'name' ? parseGithubProjectUrl(quickName) : null),
    [quickAddMode, quickName],
  );

  async function handleGenerateFromGithub(overrideUrl?: string, overrideHint?: string) {
    const rawUrl = (overrideUrl ?? githubUrl).trim();
    if (!rawUrl) {
      onNotify('请先粘贴公开 GitHub 仓库链接，例如 https://github.com/owner/repo。', 'error');
      return;
    }
    if (!parseGithubProjectUrl(rawUrl)) {
      onNotify(
        '链接格式无法识别，请输入有效的 GitHub 仓库地址（如 https://github.com/owner/repo 或子目录 .../tree/main/subdir）。',
        'error',
      );
      return;
    }

    const trimmedHint = (overrideHint ?? githubHint).trim();
    const request = generation.current;
    setGithubGenerating(true);
    setGithubPhase('fetching');
    try {
      const result = await generateProjectFromGithubRepoWithLlm(settings, {
        repoUrl: rawUrl,
        userHint: trimmedHint,
        track: targetTrack,
        resume,
        jd: activeJd,
        conciseness,
        evidenceMode,
        writingStyle,
        skillContext,
        onPhase: (phase) => {
          if (request === generation.current) setGithubPhase(phase);
        },
      });
      if (request !== generation.current) return;

      const newId = `proj_gh_${Date.now().toString(36)}_${latestProjects.current.length + 1}`;
      onAddProjectByName({
        id: newId,
        name: result.suggestedName,
        companyOrContext: result.suggestedCompanyOrContext,
        period: result.suggestedPeriod,
        role: result.suggestedRole,
        userHint: trimmedHint,
        originalText: result.originalTextDigest,
        repoUrl: result.githubContext.repoUrl,
        githubAnalysis: result.githubAnalysis,
      });
      onUpdateDraft(newId, result.draft, result.blueprint);
      onSelectProject(newId);
      setDetailTab('draft');
      setShowGithubAnalysisDetails(true);
      setGithubUrl('');
      setGithubHint('');

      onNotify(
        `已深度解析「${result.githubContext.owner}/${result.githubContext.repo}」共 ${result.githubContext.fetchedFiles.length} 个文件（含 ${result.githubContext.sourceFileCount} 个源码文件）并锁定技术栈白名单，生成「${result.suggestedName}」（约 ${countDraftCharacters(result.draft)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '通过 GitHub 仓库生成简历项目失败。', 'error');
    } finally {
      setGithubGenerating(false);
      setGithubPhase(null);
    }
  }

  async function handleRescanGithubProject(project: ProjectItem, repoUrl: string) {
    const cleanUrl = repoUrl.trim();
    if (!cleanUrl || !parseGithubProjectUrl(cleanUrl)) {
      onNotify('未识别到有效的 GitHub 仓库链接，请检查仓库地址。', 'error');
      return;
    }
    const request = generation.current;
    setRescanningGithubId(project.id);
    setGithubPhase('fetching');
    try {
      const result = await generateProjectFromGithubRepoWithLlm(settings, {
        repoUrl: cleanUrl,
        userHint: project.userHint,
        role: project.role,
        track: targetTrack,
        resume,
        jd: activeJd,
        conciseness,
        evidenceMode,
        writingStyle,
        skillContext,
        onPhase: (phase) => {
          if (request === generation.current) setGithubPhase(phase);
        },
      });
      if (request !== generation.current) return;

      onUpdateProjectMeta(project.id, {
        companyOrContext: project.companyOrContext || result.suggestedCompanyOrContext,
        period: project.period || result.suggestedPeriod,
        role: project.role || result.suggestedRole,
        originalText: result.originalTextDigest,
        repoUrl: result.githubContext.repoUrl,
        githubAnalysis: result.githubAnalysis,
      });
      onUpdateDraft(project.id, result.draft, result.blueprint);
      setDetailTab('draft');
      setShowGithubAnalysisDetails(true);
      onNotify(
        `已重新深度扫描「${result.githubContext.owner}/${result.githubContext.repo}」共 ${result.githubContext.fetchedFiles.length} 个文件（含 ${result.githubContext.sourceFileCount} 个源码文件），并刷新源码分析凭证与简历正文（约 ${countDraftCharacters(result.draft)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '重新拉取 GitHub 源码失败。', 'error');
    } finally {
      setRescanningGithubId(null);
      setGithubPhase(null);
    }
  }

  async function handleQuickAdd(withAiExpand: boolean) {
    const trimmedName = quickName.trim();
    if (!trimmedName) {
      onNotify('请先填写项目名称。', 'error');
      return;
    }

    const newId = `proj_new_${Date.now().toString(36)}_${projects.length + 1}`;
    const trimmedHint = quickHint.trim();
    onAddProjectByName({
      id: newId,
      name: trimmedName,
      userHint: trimmedHint,
    });
    onSelectProject(newId);
    setQuickName('');
    setQuickHint('');

    if (!withAiExpand) {
      onNotify(`已添加新项目「${trimmedName}」。`, 'success');
      return;
    }

    const syntheticProject: ProjectItem = {
      id: newId,
      name: trimmedName,
      companyOrContext: '',
      period: '',
      role: '',
      source: 'added_by_name',
      userHint: trimmedHint,
      originalText: '',
      decision: 'keep',
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    await handleExpandSelected(syntheticProject);
  }

  async function handleAuditAll() {
    if (activeListProjects.length === 0) {
      onNotify('当前没有可审查的项目，请先导入简历或按名称添加项目。', 'error');
      return;
    }
    const request = generation.current;
    setAuditingAll(true);
    try {
      const audits = await auditProjectsWithLlm(settings, {
        track: targetTrack,
        resume: resume ?? createEmptyResumeFallback(),
        projects: activeListProjects,
        jd: activeJd,
      });
      if (request !== generation.current) return;
      onApplyAudits(audits);
      const dropSuggestions = activeListProjects.filter((project) =>
        !project.decisionConfirmed && audits[project.id]?.recommendation === 'drop_candidate',
      ).length;
      onNotify(
        dropSuggestions > 0
          ? `相关性审查完成，${dropSuggestions} 个项目建议移出简历，请确认去留。`
          : '相关性审查完成，请查看项目评分和改写建议。',
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '项目相关性审查失败。', 'error');
    } finally {
      setAuditingAll(false);
    }
  }

  async function handleExpandSelected(project: ProjectItem) {
    const request = generation.current;
    setExpandingId(project.id);
    setExpandPhase('blueprint');
    try {
      const { blueprint, draft } = await expandProjectWithBlueprintLlm(settings, {
        project,
        track: targetTrack,
        resume,
        jd: activeJd,
        conciseness,
        evidenceMode,
        writingStyle,
        skillContext,
        onPhase: (phase) => {
          if (request === generation.current) setExpandPhase(phase);
        },
      });
      if (!canApplyDraft(request, project)) return;
      onUpdateDraft(project.id, draft, blueprint);
      setDetailTab('draft');
      const modeLabel =
        writingStyle === 'visiky'
          ? conciseness === 'concise'
            ? '大厂真人风精炼版'
            : '大厂真人风（项目描述+主要工作）'
          : writingStyle === 'modular'
            ? conciseness === 'concise'
              ? '硬核模块风精炼版'
              : '硬核模块风（项目概述+分模块要点）'
            : evidenceMode === 'growth_comparison'
              ? conciseness === 'concise'
                ? '精炼对比成长版'
                : '解题对比与成长版'
              : conciseness === 'concise'
                ? '精炼紧凑版'
                : '深度主力版';
      onNotify(
        `已完成「${project.name}」双层生成：技术实施方案（${blueprint.evolutionStages.length} 阶段）+ ${modeLabel}简历正文（约 ${countDraftCharacters(draft)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '双层蓝图与项目重构失败。', 'error');
    } finally {
      setExpandingId(null);
      setExpandPhase(null);
    }
  }

  async function handleDistillFromBlueprint(project: ProjectItem) {
    if (!project.blueprint) return;
    const request = generation.current;
    setExpandingId(project.id);
    setExpandPhase('draft');
    try {
      const draft = await expandProjectWithLlm(settings, {
        project,
        track: targetTrack,
        resume,
        jd: activeJd,
        conciseness,
        evidenceMode,
        writingStyle,
        skillContext,
        blueprint: project.blueprint,
      });
      if (!canApplyDraft(request, project)) return;
      onUpdateDraft(project.id, draft);
      setDetailTab('draft');
      const modeLabel =
        writingStyle === 'visiky'
          ? conciseness === 'concise'
            ? '大厂真人风精炼版'
            : '大厂真人风（项目描述+主要工作）'
          : writingStyle === 'modular'
            ? conciseness === 'concise'
              ? '硬核模块风精炼版'
              : '硬核模块风（项目概述+分模块要点）'
            : evidenceMode === 'growth_comparison'
              ? conciseness === 'concise'
                ? '精炼对比成长版'
                : '解题对比与成长版'
              : conciseness === 'concise'
                ? '精炼紧凑版'
                : '深度主力版';
      onNotify(
        `已按当前技术实施方案重炼「${project.name}」的${modeLabel}简历正文（约 ${countDraftCharacters(draft)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '基于蓝图重炼简历正文失败。', 'error');
    } finally {
      setExpandingId(null);
      setExpandPhase(null);
    }
  }

  async function handleRewriteDraftInStyle(
    project: ProjectItem,
    targetStyle: ProjectWritingStyle,
  ) {
    setWritingStyle(targetStyle);
    const request = generation.current;
    setDeepeningId(project.id);
    try {
      const rewritten = project.blueprint
        ? await expandProjectWithLlm(settings, {
            project,
            track: targetTrack,
            resume,
            jd: activeJd,
            conciseness,
            evidenceMode,
            writingStyle: targetStyle,
            blueprint: project.blueprint,
            skillContext,
          })
        : project.optimizedDraft
          ? await deepenProjectDraftWithLlm(settings, {
              project,
              track: targetTrack,
              resume,
              jd: activeJd,
              draft: project.optimizedDraft,
              evidenceMode,
              writingStyle: targetStyle,
              blueprint: null,
              skillContext,
            })
          : await expandProjectWithLlm(settings, {
              project,
              track: targetTrack,
              resume,
              jd: activeJd,
              conciseness,
              evidenceMode,
              writingStyle: targetStyle,
              skillContext,
            });
      if (!canApplyDraft(request, project)) return;
      onUpdateDraft(project.id, rewritten);
      setDetailTab('draft');
      onNotify(
        `已按「${STYLE_SHORT_LABELS[targetStyle]}」重写「${project.name}」正文${project.githubAnalysis ? '（已锁定源码核心模块与算法细节）' : ''}（约 ${countDraftCharacters(rewritten)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(
        err instanceof Error ? err.message : `按「${STYLE_SHORT_LABELS[targetStyle]}」重写正文失败。`,
        'error',
      );
    } finally {
      setDeepeningId(null);
    }
  }

  async function handleDeepenSelected(project: ProjectItem) {
    if (!project.optimizedDraft) return;
    const request = generation.current;
    setDeepeningId(project.id);
    try {
      const deepened = await deepenProjectDraftWithLlm(settings, {
        project,
        track: targetTrack,
        resume,
        jd: activeJd,
        draft: project.optimizedDraft,
        evidenceMode,
        writingStyle,
        blueprint: project.blueprint ?? null,
        skillContext,
      });
      if (!canApplyDraft(request, project)) return;
      onUpdateDraft(project.id, deepened);
      onNotify(
        `已完成「${project.name}」${writingStyle === 'visiky' ? '大厂真人风重写与前提排雷' : writingStyle === 'modular' ? '硬核模块风重构与口径核对' : evidenceMode === 'growth_comparison' ? '解题对比深化与前提排雷' : '前提排雷与底层原理深化'}（约 ${countDraftCharacters(deepened)} 字）。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '前提排雷与深化失败。', 'error');
    } finally {
      setDeepeningId(null);
    }
  }

  async function handleCondenseSelected(project: ProjectItem) {
    if (!project.optimizedDraft) return;
    const beforeChars = countDraftCharacters(project.optimizedDraft);
    const request = generation.current;
    setCondensingId(project.id);
    try {
      const condensed = await condenseProjectDraftWithLlm(settings, {
        project,
        track: targetTrack,
        draft: project.optimizedDraft,
        evidenceMode,
        writingStyle: project.optimizedDraft.writingStyle ?? writingStyle,
      });
      if (!canApplyDraft(request, project)) return;
      onUpdateDraft(project.id, condensed);
      const afterChars = countDraftCharacters(condensed);
      onNotify(
        `已将「${project.name}」从约 ${beforeChars} 字精简至约 ${afterChars} 字。`,
        'success',
      );
    } catch (err) {
      if (request !== generation.current) return;
      onNotify(err instanceof Error ? err.message : '一键精简失败。', 'error');
    } finally {
      setCondensingId(null);
    }
  }

  function handleInitManualDraft(project: ProjectItem) {
    const initialDraft: ProjectStructuredDraft = {
      background: projectBody(project),
      architecture: '',
      challenges: [''],
      outcomes: [''],
      techStack: [],
      metricsToVerify: [],
    };
    onUpdateDraft(project.id, initialDraft);
  }

  function patchDraft(project: ProjectItem, patch: Partial<ProjectStructuredDraft>) {
    if (!project.optimizedDraft) return;
    onUpdateDraft(project.id, {
      ...project.optimizedDraft,
      ...patch,
    });
  }

  function updateListField(
    project: ProjectItem,
    field: 'challenges' | 'outcomes' | 'metricsToVerify',
    index: number,
    value: string,
  ) {
    if (!project.optimizedDraft) return;
    const next = [...project.optimizedDraft[field]];
    next[index] = value;
    patchDraft(project, { [field]: next });
  }

  function addListItem(
    project: ProjectItem,
    field: 'challenges' | 'outcomes' | 'metricsToVerify',
  ) {
    if (!project.optimizedDraft) return;
    patchDraft(project, { [field]: [...project.optimizedDraft[field], ''] });
  }

  function removeListItem(
    project: ProjectItem,
    field: 'challenges' | 'outcomes' | 'metricsToVerify',
    index: number,
  ) {
    if (!project.optimizedDraft) return;
    const next = project.optimizedDraft[field].filter((_, i) => i !== index);
    patchDraft(project, { [field]: next });
  }

  function handleAddTechTag(project: ProjectItem) {
    if (!project.optimizedDraft) return;
    const trimmed = newTechTag.trim();
    if (!trimmed) return;
    if (!project.optimizedDraft.techStack.includes(trimmed)) {
      patchDraft(project, { techStack: [...project.optimizedDraft.techStack, trimmed] });
    }
    setNewTechTag('');
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar: Quick-add by project name + Audit All */}
      <section className="rounded-xl border border-[#e5e5e0] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-0.5 text-xs"
                  role="tablist"
                  aria-label="新增项目方式"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quickAddMode === 'name'}
                    onClick={() => setQuickAddMode('name')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      quickAddMode === 'name'
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#0f766e]" />
                    <span>按项目名称补全</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quickAddMode === 'github'}
                    onClick={() => setQuickAddMode('github')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      quickAddMode === 'github'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5 text-[#0f766e]" />
                    <span>GitHub 链接一键生成</span>
                  </button>
                </div>
                <span className="rounded bg-[#faf9f6] px-2 py-0.5 text-[11px] text-[#57534e]">
                  {quickAddMode === 'github'
                    ? `直连读取 README / 依赖清单 / 核心源码 → 生成技术实施方案与简历（${TRACK_REGISTRY[targetTrack].shortLabel}）`
                    : `双层生成（${TRACK_REGISTRY[targetTrack].shortLabel}）：先构思核心技术实施方案与前提自审，再提炼层层递进简历正文`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5 text-[11px]"
                  role="radiogroup"
                  aria-label="项目写作风格"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={writingStyle === 'structured'}
                    onClick={() => setWritingStyle('structured')}
                    title="标准结构化五段式（项目背景 / 核心架构 / 核心难点 / 量化成果 / 技术栈）"
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      writingStyle === 'structured'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    标准结构化
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={writingStyle === 'visiky'}
                    onClick={() => setWritingStyle('visiky')}
                    title="借鉴大厂真人简历写法：只保留「项目描述 + 主要工作 (1./2./3.)」，克制短句、自然融入技术抓手，去掉五段八股腔"
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      writingStyle === 'visiky'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    大厂真人风（描述+主要工作）
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={writingStyle === 'modular'}
                    onClick={() => setWritingStyle('modular')}
                    title="借鉴 Adaptive-RAG 工程简历范式：1 句「项目概述」+ 4-6 个加粗技术模块要点（动作 + 具体技术/阈值 + 带口径前后对比结果），最适合硬核 AI/RAG/Agent 主力项目"
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      writingStyle === 'modular'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    硬核模块风（概述+分模块要点）
                  </button>
                </div>

                <div
                  className="inline-flex items-center rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5 text-[11px]"
                  role="radiogroup"
                  aria-label="项目写作证据策略"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={evidenceMode === 'metrics'}
                    onClick={() => setEvidenceMode('metrics')}
                    title="适合已有或可核对线上业务指标的项目，重点呈现相对基线的量化变化"
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      evidenceMode === 'metrics'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    量化指标优先
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={evidenceMode === 'growth_comparison'}
                    onClick={() => setEvidenceMode('growth_comparison')}
                    title="适合缺少显赫线上大数字的项目：不硬凑虚假 KPI，按「问题 → 常规做法局限 → 我的方案亮点 → 实施前后工程对比与沉淀」呈现论据"
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      evidenceMode === 'growth_comparison'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    无大数字 · 解题对比与成长
                  </button>
                </div>

                <div
                  className="inline-flex items-center rounded-md border border-[#e5e5e0] bg-[#faf9f6] p-0.5 text-[11px]"
                  role="radiogroup"
                  aria-label="项目补全篇幅"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={conciseness === 'standard'}
                    onClick={() => setConciseness('standard')}
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      conciseness === 'standard'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    深度主力版（约 380 字）
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={conciseness === 'concise'}
                    onClick={() => setConciseness('concise')}
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      conciseness === 'concise'
                        ? 'bg-white text-[#0f766e] shadow-xs'
                        : 'text-[#57534e] hover:text-[#171717]'
                    }`}
                  >
                    精炼紧凑版（约 250 字）
                  </button>
                </div>
              </div>
            </div>
            {writingStyle === 'visiky' && (
              <div className="rounded-lg border border-[#0f766e]/20 bg-[#0f766e]/[0.04] px-3 py-1.5 text-[11px] leading-relaxed text-[#115e59]">
                <strong className="font-semibold">大厂真人风项目写法：</strong>
                只输出「项目描述 + 主要工作（1. / 2. / 3.）」，用克制自然的短句把核心能力建设、顽疾攻克与技术抓手融在人话里，告别 AI 五段报告腔与技术栈墙。
              </div>
            )}
            {writingStyle === 'modular' && (
              <div className="rounded-lg border border-[#0f766e]/20 bg-[#0f766e]/[0.04] px-3 py-1.5 text-[11px] leading-relaxed text-[#115e59]">
                <strong className="font-semibold">硬核模块风（Adaptive-RAG 范式）：</strong>
                1 句「项目概述」+ 4-6 个按子系统拆分的加粗模块要点（如架构设计 / 检索优化 / 上下文压缩 / 兜底与护栏），每条遵循「动作 + 具体技术与阈值 + 带口径前后对比结果」，严守代码与模型名强一致底线。
              </div>
            )}
            {evidenceMode === 'growth_comparison' && (
              <div className="rounded-lg border border-[#0f766e]/20 bg-[#0f766e]/[0.04] px-3 py-1.5 text-[11px] leading-relaxed text-[#115e59]">
                <strong className="font-semibold">无大数字 · 解题对比与成长模式：</strong>
                不强凑虚假百分比或满屏 [待核实]，按「遇到什么问题 → 常规/别人做法局限 → 我的方案与最自豪细节 → 实施前后客观对比与沉淀」提供论据，把结论留给面试官。
              </div>
            )}
            {quickAddMode === 'github' ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    value={githubUrl}
                    onChange={(e) => setGithubUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && !githubGenerating && expandingId === null) {
                        e.preventDefault();
                        void handleGenerateFromGithub();
                      }
                    }}
                    placeholder="GitHub 仓库链接（必填，如：https://github.com/owner/repo 或 .../tree/main/subdir）"
                    className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={githubHint}
                    onChange={(e) => setGithubHint(e.target.value)}
                    placeholder="可选：你的角色、想重点突出的模块或对齐方向（如：核心作者，重点突出检索排序与离线评测）"
                    className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGenerateFromGithub()}
                      disabled={
                        !githubUrl.trim() ||
                        githubGenerating ||
                        rescanningGithubId !== null ||
                        expandingId !== null
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                    >
                      {githubGenerating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <GitBranch className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {githubGenerating
                          ? formatGithubPhaseLabel(githubPhase)
                          : '一键解析仓库并生成简历项目'}
                      </span>
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[#57534e]">
                  深度源码解析：拉取完整目录树并跨子系统读取 15–20 个核心源码（提取类/函数大纲与实现片段 + 实测 import 依赖），先做无 JD 偏置的代码事实审计锁定技术栈白名单，再生成蓝图与简历；若遇 GitHub 匿名限流，在「模型配置」填入 Token 或运行最新版 companion 代理即可免限流。
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="新项目名称（必填，如：多工具工单诊断 Agent 编排系统）"
                    className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={quickHint}
                    onChange={(e) => setQuickHint(e.target.value)}
                    placeholder={
                      evidenceMode === 'growth_comparison'
                        ? '可选：遇到什么棘手问题、常规做法卡在哪、你最想讲透的 1-2 个技术细节（无需大数字）'
                        : '可选：现实约束、数据/标注条件或框架线索（如：无专家标注，仅靠历史日志冷启动 + LightGBM）'
                    }
                    className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleQuickAdd(false)}
                      disabled={!quickName.trim() || expandingId !== null || githubGenerating}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6] disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>仅添加</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuickAdd(true)}
                      disabled={!quickName.trim() || expandingId !== null || githubGenerating}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>添加并 AI 补全工程细节</span>
                    </button>
                  </div>
                </div>
                {detectedGithubInName && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#0f766e]/25 bg-[#0f766e]/[0.04] px-2.5 py-1.5 text-[11px] text-[#115e59]">
                    <span>
                      检测到你输入了 GitHub 仓库链接（{detectedGithubInName.owner}/{detectedGithubInName.repo}），可直接读取真实源码与依赖清单生成！
                    </span>
                    <button
                      type="button"
                      disabled={githubGenerating || expandingId !== null}
                      onClick={() => {
                        const urlToRun = quickName.trim();
                        const hintToRun = quickHint.trim();
                        setQuickAddMode('github');
                        setGithubUrl(urlToRun);
                        setGithubHint(hintToRun);
                        setQuickName('');
                        setQuickHint('');
                        void handleGenerateFromGithub(urlToRun, hintToRun);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-[#0f766e] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                    >
                      <GitBranch className="h-3 w-3" />
                      <span>改用 GitHub 仓库一键解析</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            {jdAnchorChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] font-medium text-[#57534e]">
                  当前 JD 技术锚点（点击填入线索）：
                </span>
                {jdAnchorChips.map((chip) => {
                  const activeHint = quickAddMode === 'github' ? githubHint : quickHint;
                  const active = activeHint.toLowerCase().includes(chip.toLowerCase());
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        if (quickAddMode === 'github') {
                          setGithubHint((prev) => appendChipToText(prev, chip));
                        } else {
                          setQuickHint((prev) => appendChipToText(prev, chip));
                        }
                      }}
                      className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                        active
                          ? 'border-[#0f766e]/40 bg-[#0f766e]/10 font-medium text-[#0f766e]'
                          : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
                      }`}
                    >
                      + {chip}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Official Framework Knowledge Base / Skills Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                {matchedSkillContext.matches.length > 0 ? (
                  <>
                    <span className="font-semibold text-[#0f766e]">
                      已挂载技术知识库 Skill：
                      {matchedSkillContext.matches
                        .map(
                          (m) =>
                            `${m.skill.name}（${m.reason === 'pinned' ? '固定挂载' : '自动匹配'} · 命中 ${m.topics.length} 篇）`,
                        )
                        .join(' / ')}
                    </span>
                    {previewMatchedTopics.map((topic) => (
                      <span
                        key={topic.id}
                        className="max-w-[210px] truncate rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 text-[10px] text-[#115e59]"
                        title={`${topic.skillName} · ${topic.title}`}
                      >
                        {topic.title}
                      </span>
                    ))}
                  </>
                ) : availableSkillSummaries.length > 0 ? (
                  <span className="text-[#57534e]">
                    可用技术知识库：
                    <strong className="font-medium text-[#171717]">
                      {availableSkillSummaries.map((s) => `${s.name}(${s.topicCount}篇)`).join(' · ')}
                    </strong>
                    ，检测到 JD/项目提及对应框架时自动注入，也可手动固定挂载。
                  </span>
                ) : (
                  <span className="text-[#57534e]">
                    当前没有启用中的技术知识库，可在右侧「管理 / 扫描仓库 Docs」中启用或新建。
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {availableSkillSummaries.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTogglePinSkill(item.id)}
                    title={`${item.name}（${item.topicCount} 章原理${item.isCustom ? ' · 自定义导入' : ' · 内置'}）`}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      item.pinned
                        ? 'border-[#0f766e] bg-[#0f766e] text-white hover:bg-[#115e59]'
                        : 'border-[#e5e5e0] bg-white text-[#171717] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
                    }`}
                  >
                    {item.pinned ? (
                      <PinOff className="h-3 w-3" />
                    ) : (
                      <Pin className="h-3 w-3" />
                    )}
                    <span>{item.pinned ? `取消固定 ${item.name}` : `固定 ${item.name}`}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onOpenKnowledgeBase}
                  className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#57534e] transition-colors hover:border-[#0f766e]/40 hover:text-[#0f766e]"
                >
                  <span>管理 / 扫描仓库 Docs</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t border-[#f0efea] pt-3 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-4">
            <button
              type="button"
              onClick={handleAuditAll}
              disabled={auditingAll || activeListProjects.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#171717] bg-[#171717] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#292524] disabled:opacity-50"
            >
              {auditingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              <span>{auditingAll ? '正在审查相关性...' : 'AI 审查项目相关性'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Pending Confirmation Gate */}
      {pendingProjects.length > 0 && (
        <section
          className="rounded-xl border border-[#fde68a] bg-[#fffbeb] p-4 sm:p-5"
          aria-label="项目去留人工确认区"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" />
            <div className="flex-1 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#92400e]">
                  有 {pendingProjects.length} 个项目待你确认去留（未确认前不会擅自删除）
                </h3>
                <p className="mt-0.5 text-xs text-[#b45309]">
                  确认保留后，项目才会出现在导出的简历和面试备考中。
                </p>
              </div>

              <div className="space-y-2.5">
                {pendingProjects.map((project) => (
                  <div
                    key={project.id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-[#fde68a] bg-white p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#171717]">{project.name}</span>
                        {project.audit && (
                          <>
                            <span className="rounded border border-[#fecdd3] bg-[#fff1f2] px-1.5 py-0.5 text-[10px] font-semibold text-[#be123c]">
                              匹配度 {project.audit.fitScore}/100 · {RECOMMENDATION_LABELS[project.audit.recommendation].text}
                            </span>
                          </>
                        )}
                      </div>
                      {project.audit && (
                        <>
                          <p className="text-xs text-[#57534e]">
                            <span className="font-medium text-[#171717]">评估理由：</span>
                            {project.audit.rationale}
                          </p>
                          <p className="text-xs text-[#be123c]">
                            <span className="font-medium">保留风险：</span>
                            {project.audit.riskIfKept}
                          </p>
                        </>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSetDecision(project.id, 'drop');
                          onNotify(`已确认将「${project.name}」移出新版简历，可随时在左侧恢复。`, 'info');
                        }}
                        className="rounded-lg bg-[#be123c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#9f1239]"
                      >
                        确认不放入新简历
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSetDecision(project.id, 'keep');
                          onSelectProject(project.id);
                          onNotify(`已保留「${project.name}」，可继续定向重写。`, 'success');
                        }}
                        className="rounded-lg border border-[#0f766e] bg-white px-3 py-1.5 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/5"
                      >
                        保留并优化
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Two-Pane Workbench */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left List (4 cols) */}
        <aside className="min-w-0 space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-[#e5e5e0] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-[#57534e] uppercase">
                简历项目列表（{activeListProjects.length}）
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('export')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0f766e] hover:underline"
              >
                <span>去对比导出</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {activeListProjects.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#e5e5e0] p-4 text-xs text-[#57534e]">
                当前没有保留中的项目。请在上方输入项目名称添加，或从第 1 步导入原始简历。
              </p>
            ) : (
              <div className="space-y-2">
                {activeListProjects.map((project) => {
                  const selected = selectedProject?.id === project.id;
                  const score = project.optimizedDraft
                    ? computeRealismScore(project.realismFindings)
                    : null;
                  return (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#0f766e] bg-[#0f766e]/[0.05] ring-1 ring-[#0f766e]/40'
                          : 'border-[#e5e5e0] bg-[#faf9f6] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-[#171717]">{project.name}</span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            project.decision === 'pending'
                              ? 'bg-[#fffbeb] text-[#b45309]'
                              : 'bg-[#ecfdf5] text-[#047857]'
                          }`}
                        >
                          {project.decision === 'pending' ? '待确认' : '保留'}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {project.source === 'added_by_name' && (() => {
                          const hasRepo = Boolean(resolveProjectRepoUrl(project));
                          const srcCount = project.githubAnalysis?.sourceFiles.length ?? 0;
                          if (hasRepo && srcCount > 0) {
                            return (
                              <span className="rounded border border-[#0f766e]/30 bg-[#0f766e]/8 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                                GitHub · {srcCount}源码
                              </span>
                            );
                          }
                          if (hasRepo) {
                            return (
                              <span className="rounded border border-[#fde68a] bg-[#fffbeb] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]">
                                GitHub · 待重扫源码
                              </span>
                            );
                          }
                          return (
                            <span className="rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                              按名称新增
                            </span>
                          );
                        })()}
                        {project.audit?.recommendation === 'drop_candidate' && (
                          <span className="rounded bg-[#fff1f2] px-1.5 py-0.5 text-[10px] font-medium text-[#be123c]">
                            建议剔除 ({project.audit.fitScore})
                          </span>
                        )}
                        {project.audit && project.audit.recommendation !== 'drop_candidate' && (
                          <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-[#57534e]">
                            匹配 {project.audit.fitScore}
                          </span>
                        )}
                        {score !== null && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              score >= 90
                                ? 'bg-[#ecfdf5] text-[#047857]'
                                : score >= 70
                                  ? 'bg-[#fffbeb] text-[#b45309]'
                                  : 'bg-[#fff1f2] text-[#be123c]'
                            }`}
                          >
                            真实度 {score}
                          </span>
                        )}
                        {project.optimizedDraft?.writingStyle === 'visiky' && (
                          <span className="rounded border border-[#0f766e]/25 bg-[#0f766e]/8 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                            真人风
                          </span>
                        )}
                        {project.optimizedDraft?.writingStyle === 'modular' && (
                          <span className="rounded border border-[#0f766e]/25 bg-[#0f766e]/8 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                            模块风
                          </span>
                        )}
                        {project.blueprint && (
                          <span className="rounded bg-[#0f766e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
                            {project.blueprint.evidenceMode === 'growth_comparison'
                              ? '对比成长方案'
                              : '含实施方案'}
                          </span>
                        )}
                        {!project.optimizedDraft && (
                          <span className="rounded bg-[#f5f5f4] px-1.5 py-0.5 text-[10px] text-[#57534e]">
                            未结构化
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Collapsible Dropped Projects */}
          {droppedProjects.length > 0 && (
            <div className="rounded-xl border border-[#e5e5e0] bg-white p-4">
              <button
                type="button"
                onClick={() => setShowDroppedList((prev) => !prev)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[#57534e]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>已排除项目（{droppedProjects.length}，不导出）</span>
                </span>
                {showDroppedList ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showDroppedList && (
                <div className="mt-3 space-y-2">
                  {droppedProjects.map((project) => (
                    <div
                      key={project.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectProject(project.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-medium text-[#57534e] line-through">
                          {project.name}
                        </div>
                        {project.audit && (
                          <div className="text-[10px] text-[#57534e]">
                            匹配度 {project.audit.fitScore}/100
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSetDecision(project.id, 'keep');
                          onSelectProject(project.id);
                          onNotify(`已恢复「${project.name}」到新版简历。`, 'success');
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:border-[#0f766e] hover:text-[#0f766e]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>恢复到简历</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Right Detail Editor (8 cols) */}
        <section className="min-w-0 lg:col-span-8">
          {!selectedProject ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6d3cd] bg-white p-8 text-center">
              <p className="text-sm font-medium text-[#171717]">请选择左侧项目或在上方新增项目</p>
              <p className="mt-1 text-xs text-[#57534e]">
                支持基于原简历定向重写，或仅输入项目名称由 AI 补全工程架构、难点与待核实指标
              </p>
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-[#e5e5e0] bg-white p-5 sm:p-6">
              {/* Project Header & Primary Controls */}
              <div className="space-y-4 border-b border-[#f0efea] pb-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      value={selectedProject.name}
                      onChange={(e) =>
                        onUpdateProjectMeta(selectedProject.id, { name: e.target.value })
                      }
                      aria-label="项目名称"
                      className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-lg font-semibold text-[#171717] hover:border-[#e5e5e0] focus:border-[#0f766e] focus:bg-white focus:outline-none"
                    />
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={selectedProject.companyOrContext}
                        onChange={(e) =>
                          onUpdateProjectMeta(selectedProject.id, {
                            companyOrContext: e.target.value,
                          })
                        }
                        placeholder="所属公司 / 业务场景"
                        className="rounded-md border border-[#e5e5e0] px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={selectedProject.role}
                        onChange={(e) =>
                          onUpdateProjectMeta(selectedProject.id, { role: e.target.value })
                        }
                        placeholder="担任角色（如 核心算法研发）"
                        className="rounded-md border border-[#e5e5e0] px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={selectedProject.period}
                        onChange={(e) =>
                          onUpdateProjectMeta(selectedProject.id, { period: e.target.value })
                        }
                        placeholder="时间段（如 2024.01 - 至今）"
                        className="rounded-md border border-[#e5e5e0] px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                    </div>
                    {(() => {
                      const effectiveRepoUrl = resolveProjectRepoUrl(selectedProject);
                      if (!effectiveRepoUrl) return null;
                      const analysis = selectedProject.githubAnalysis;
                      const hasDeepSourceScan = Boolean(analysis && analysis.sourceFiles.length > 0);
                      const isRescanningThis = rescanningGithubId === selectedProject.id;
                      const isBusy =
                        isRescanningThis ||
                        githubGenerating ||
                        expandingId === selectedProject.id ||
                        condensingId === selectedProject.id ||
                        deepeningId === selectedProject.id;

                      return (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534e]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <GitBranch className="h-3.5 w-3.5 text-[#0f766e]" />
                              <span>溯源仓库：</span>
                              <a
                                href={effectiveRepoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-[#0f766e] hover:underline"
                              >
                                <span>{effectiveRepoUrl.replace(/^https?:\/\//i, '')}</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleRescanGithubProject(selectedProject, effectiveRepoUrl)
                              }
                              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                                hasDeepSourceScan
                                  ? 'border-[#0f766e]/35 bg-white text-[#0f766e] hover:bg-[#0f766e]/8'
                                  : 'border-[#d97706] bg-[#d97706] text-white hover:bg-[#b45309]'
                              }`}
                              title="重新拉取该 GitHub 仓库完整目录树与核心源码，做无 JD 偏置代码审计并原地刷新简历正文"
                            >
                              {isRescanningThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3 w-3" />
                              )}
                              <span>
                                {isRescanningThis
                                  ? formatGithubPhaseLabel(githubPhase)
                                  : `重新拉取源码（${STYLE_SHORT_LABELS[writingStyle]}）`}
                              </span>
                            </button>
                          </div>

                          {!hasDeepSourceScan ? (
                            <div className="flex items-start gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-[11px] leading-relaxed text-[#92400e]">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d97706]" />
                              <div>
                                <span className="font-semibold">
                                  当前项目尚无深度源码分析凭证（属早期仅读 README 的历史缓存卡片）：
                                </span>
                                点击下方的「双层生成」不会重新拉取 GitHub 仓库；请点击右侧橙色按钮「重新拉取源码并重生成」，实时拉取仓库源码、核实真实技术栈白名单并刷新对比原文与简历。
                              </div>
                            </div>
                          ) : (
                            analysis && (
                              <div className="rounded-lg border border-[#0f766e]/25 bg-[#0f766e]/[0.03] px-3 py-2 text-[11px]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[#115e59]">
                                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                                    <span className="font-semibold">GitHub 源码分析凭证：</span>
                                    <span>
                                      已深度读取{' '}
                                      <strong className="font-semibold text-[#0f766e]">
                                        {analysis.sourceFiles.length} 个源码文件
                                      </strong>
                                      {analysis.docFiles.length > 0
                                        ? ` + ${analysis.docFiles.length} 个文档/清单`
                                        : ''}
                                      （全仓 {analysis.totalRepoFiles} 文件 · 通道：
                                      {GITHUB_FETCH_MODE_LABELS[analysis.fetchMode]}）
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setShowGithubAnalysisDetails((prev) => !prev)}
                                    className="inline-flex items-center gap-1 rounded border border-[#0f766e]/25 bg-white px-2 py-0.5 text-[10px] font-medium text-[#0f766e] hover:bg-[#0f766e]/8"
                                  >
                                    <span>
                                      {showGithubAnalysisDetails
                                        ? '收起源码清单'
                                        : '查看已读源码与审计白名单'}
                                    </span>
                                    {showGithubAnalysisDetails ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>

                                {!showGithubAnalysisDetails &&
                                  analysis.verifiedTechStack.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                      <span className="text-[10px] text-[#57534e]">
                                        实测技术栈白名单：
                                      </span>
                                      {analysis.verifiedTechStack.slice(0, 10).map((tech) => (
                                        <span
                                          key={tech}
                                          className="rounded border border-[#0f766e]/20 bg-white px-1.5 py-0.5 text-[10px] text-[#115e59]"
                                        >
                                          {tech}
                                        </span>
                                      ))}
                                      {analysis.verifiedTechStack.length > 10 && (
                                        <span className="text-[10px] text-[#57534e]">
                                          +{analysis.verifiedTechStack.length - 10}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                {showGithubAnalysisDetails && (
                                  <div className="mt-2.5 space-y-2.5 border-t border-[#0f766e]/15 pt-2.5 text-[11px] text-[#44403c]">
                                    <div>
                                      <div className="mb-1 font-semibold text-[#171717]">
                                        已深度分析的源码文件（{analysis.sourceFiles.length} 个，点击可直达 GitHub 原文）：
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {analysis.sourceFiles.map((filePath) => (
                                          <a
                                            key={filePath}
                                            href={buildGithubFileBlobUrl(
                                              analysis.repoUrl,
                                              analysis.branch,
                                              filePath,
                                            )}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#0f766e] hover:bg-[#0f766e]/8 hover:underline"
                                          >
                                            <span>{filePath}</span>
                                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                          </a>
                                        ))}
                                      </div>
                                    </div>

                                    {analysis.docFiles.length > 0 && (
                                      <div>
                                        <div className="mb-1 font-semibold text-[#171717]">
                                          已读文档与依赖清单（{analysis.docFiles.length} 个）：
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                          {analysis.docFiles.map((filePath) => (
                                            <a
                                              key={filePath}
                                              href={buildGithubFileBlobUrl(
                                                analysis.repoUrl,
                                                analysis.branch,
                                                filePath,
                                              )}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]"
                                            >
                                              <span>{filePath}</span>
                                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                            </a>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {analysis.verifiedTechStack.length > 0 && (
                                      <div>
                                        <div className="mb-1 font-semibold text-[#171717]">
                                          源码审计锁定技术栈白名单（禁止模型凭 JD 脑补外部框架）：
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                          {analysis.verifiedTechStack.map((tech) => (
                                            <span
                                              key={tech}
                                              className="rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#115e59]"
                                            >
                                              {tech}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {analysis.coreModules.length > 0 && (
                                      <div>
                                        <div className="mb-1 font-semibold text-[#171717]">
                                          源码核心模块核查：
                                        </div>
                                        <ul className="space-y-1">
                                          {analysis.coreModules.map((mod) => (
                                            <li
                                              key={mod.module}
                                              className="rounded border border-[#e5e5e0] bg-white px-2 py-1"
                                            >
                                              <span className="font-semibold text-[#171717]">
                                                {mod.module}
                                              </span>
                                              {mod.files.length > 0 && (
                                                <span className="ml-1.5 font-mono text-[10px] text-[#0f766e]">
                                                  [{mod.files.join(', ')}]
                                                </span>
                                              )}
                                              {mod.summary && (
                                                <p className="mt-0.5 text-[11px] text-[#57534e]">
                                                  {mod.summary}
                                                </p>
                                              )}
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}

                                    {analysis.notImplementedBoundaries.length > 0 && (
                                      <div>
                                        <div className="mb-1 font-semibold text-[#92400e]">
                                          源码未实现边界（防幻觉护栏）：
                                        </div>
                                        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#78350f]">
                                          {analysis.notImplementedBoundaries.map((item, idx) => (
                                            <li key={`${idx}-${item}`}>{item}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="project-user-hint"
                    className="mb-1 block text-[11px] font-medium text-[#57534e]"
                  >
                    重写提示 / 真实约束补充（AI 重构或深化时将严格遵循）
                  </label>
                  <input
                    id="project-user-hint"
                    type="text"
                    value={selectedProject.userHint}
                    onChange={(e) =>
                      onUpdateProjectMeta(selectedProject.id, { userHint: e.target.value })
                    }
                    placeholder="例如：用 LangGraph State+Checkpointer 编排；BGE-M3+BM25+RRF 调权；不要写多智能体..."
                    className="w-full rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:bg-white focus:outline-none"
                  />
                  {jdAnchorChips.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-[#57534e]">快填 JD 锚点：</span>
                      {jdAnchorChips.map((chip) => {
                        const active = selectedProject.userHint
                          .toLowerCase()
                          .includes(chip.toLowerCase());
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() =>
                              onUpdateProjectMeta(selectedProject.id, {
                                userHint: appendChipToText(selectedProject.userHint, chip),
                              })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                              active
                                ? 'border-[#0f766e]/40 bg-[#0f766e]/10 font-medium text-[#0f766e]'
                                : 'border-[#e5e5e0] bg-white text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
                            }`}
                          >
                            + {chip}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      expandingId === selectedProject.id ||
                      condensingId === selectedProject.id ||
                      deepeningId === selectedProject.id ||
                      rescanningGithubId === selectedProject.id
                    }
                    onClick={() => void handleExpandSelected(selectedProject)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115e59] disabled:opacity-60"
                  >
                    {expandingId === selectedProject.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {expandingId === selectedProject.id
                        ? expandPhase === 'blueprint'
                          ? '第 1/2 步：构思技术实施方案与前提自审...'
                          : '第 2/2 步：基于方案提炼简历正文...'
                        : writingStyle === 'visiky'
                          ? conciseness === 'concise'
                            ? '双层生成：方案 + 精炼真人风'
                            : '双层生成：方案 + 大厂真人风'
                          : writingStyle === 'modular'
                            ? conciseness === 'concise'
                              ? '双层生成：方案 + 精炼模块风'
                              : '双层生成：方案 + 硬核模块风'
                            : evidenceMode === 'growth_comparison'
                            ? conciseness === 'concise'
                              ? '双层生成：方案 + 精炼对比版'
                              : '双层生成：方案 + 对比成长版'
                            : conciseness === 'concise'
                              ? '双层生成：方案 + 精炼简历'
                              : '双层生成：方案 + 深度简历'}
                    </span>
                  </button>

                  {selectedProject.optimizedDraft && (
                    <>
                      <button
                        type="button"
                        disabled={
                          deepeningId === selectedProject.id ||
                          expandingId === selectedProject.id ||
                          condensingId === selectedProject.id ||
                          rescanningGithubId === selectedProject.id
                        }
                        onClick={() => void handleDeepenSelected(selectedProject)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f766e]/40 bg-[#0f766e]/8 px-3 py-2 text-xs font-medium text-[#0f766e] transition-colors hover:bg-[#0f766e]/15 disabled:opacity-60"
                        title="排查不现实标注/数据前提与逻辑跳步，重构为 v0→v1→v2 因果演进与底层机制细节"
                      >
                        {deepeningId === selectedProject.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Layers className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {deepeningId === selectedProject.id ? '排雷深化中...' : '前提排雷与深化'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={
                          condensingId === selectedProject.id ||
                          expandingId === selectedProject.id ||
                          deepeningId === selectedProject.id ||
                          rescanningGithubId === selectedProject.id
                        }
                        onClick={() => void handleCondenseSelected(selectedProject)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-2 text-xs font-medium text-[#171717] transition-colors hover:border-[#0f766e]/40 hover:text-[#0f766e] disabled:opacity-60"
                        title="在保留具体底层机制与权衡的前提下，压缩字数至约 180-250 字"
                      >
                        {condensingId === selectedProject.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Scissors className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {condensingId === selectedProject.id ? '精简中...' : '一键精简'}
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#57534e]">
                          {countDraftCharacters(selectedProject.optimizedDraft)}字
                        </span>
                      </button>
                    </>
                  )}

                  {selectedProject.optimizedDraft && (
                    <button
                      type="button"
                      onClick={() => setShowOriginalCompare((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        showOriginalCompare
                          ? 'border-[#0f766e] bg-[#0f766e]/8 text-[#0f766e]'
                          : 'border-[#e5e5e0] bg-white text-[#171717] hover:bg-[#faf9f6]'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      <span>{showOriginalCompare ? '隐藏原文对照' : '对比原文'}</span>
                    </button>
                  )}

                  {selectedProject.decision === 'keep' && (
                    <button
                      type="button"
                      onClick={() => onGoToInterview(selectedProject.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:border-[#0f766e] hover:text-[#0f766e]"
                    >
                      <MessageSquareText className="h-3.5 w-3.5 text-[#0f766e]" />
                      <span>去准备该项目面试题</span>
                    </button>
                  )}

                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSetDecision(
                          selectedProject.id,
                          selectedProject.decision === 'drop' ? 'keep' : 'drop',
                        )
                      }
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        selectedProject.decision === 'drop'
                          ? 'border-[#047857] bg-[#ecfdf5] text-[#047857]'
                          : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:border-[#fecdd3] hover:text-[#be123c]'
                      }`}
                    >
                      {selectedProject.decision === 'drop' ? '恢复到简历' : '移出新简历'}
                    </button>

                    {selectedProject.source === 'added_by_name' && (
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveProject(selectedProject.id);
                          onSelectProject(null);
                          onNotify(`已删除新增项目「${selectedProject.name}」。`, 'info');
                        }}
                        className="rounded-lg border border-[#e5e5e0] p-2 text-[#57534e] hover:border-[#fecdd3] hover:text-[#be123c]"
                        aria-label="删除该项目"
                        title="彻底删除该项目"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Audit Insight Box */}
              {selectedProject.audit && (
                <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#171717]">项目相关性审查结论</span>
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                          RECOMMENDATION_LABELS[selectedProject.audit.recommendation].className
                        }`}
                      >
                        {RECOMMENDATION_LABELS[selectedProject.audit.recommendation].text}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#171717]">
                      岗位匹配度 {selectedProject.audit.fitScore} / 100
                    </span>
                  </div>
                  <div className="mt-2.5 grid gap-2 text-xs leading-relaxed text-[#57534e]">
                    <p>
                      <span className="font-medium text-[#171717]">评估理由：</span>
                      {selectedProject.audit.rationale}
                    </p>
                    <p>
                      <span className="font-medium text-[#0f766e]">建议切入点：</span>
                      {selectedProject.audit.suggestedAngle}
                    </p>
                    <p>
                      <span className="font-medium text-[#b45309]">面试追问风险：</span>
                      {selectedProject.audit.riskIfKept}
                    </p>
                  </div>
                </div>
              )}

              {/* Dual-Layer Content Switcher: Deep Resume Draft vs. Reproducible Blueprint */}
              {(selectedProject.optimizedDraft || selectedProject.blueprint) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5e5e0] bg-[#faf9f6] p-1.5">
                  <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="项目内容视图切换">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeDetailTab === 'draft'}
                      onClick={() => setDetailTab('draft')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        activeDetailTab === 'draft'
                          ? 'bg-white text-[#0f766e] shadow-xs ring-1 ring-[#0f766e]/25'
                          : 'text-[#57534e] hover:text-[#171717]'
                      }`}
                    >
                      <span>深度简历正文</span>
                      <span className="rounded bg-[#0f766e]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#0f766e]">
                        {selectedProject.optimizedDraft
                          ? `将导出 · ${countDraftCharacters(selectedProject.optimizedDraft)}字`
                          : '未生成'}
                      </span>
                    </button>

                    {selectedProject.blueprint && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeDetailTab === 'blueprint'}
                        onClick={() => setDetailTab('blueprint')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          activeDetailTab === 'blueprint'
                            ? 'bg-white text-[#0f766e] shadow-xs ring-1 ring-[#0f766e]/25'
                            : 'text-[#57534e] hover:text-[#171717]'
                        }`}
                      >
                        <Compass className="h-3.5 w-3.5" />
                        <span>技术实施方案</span>
                        <span className="rounded bg-[#f0efea] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#57534e]">
                          {selectedProject.blueprint.evolutionStages.length}阶段 · 不导出
                        </span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate('export')}
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-[#0f766e] transition-colors hover:bg-white"
                  >
                    <span>去第 4 步预览整份简历</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              )}

              {/* Tab 2: Full Reproducible Engineering Blueprint Panel */}
              {activeDetailTab === 'blueprint' && selectedProject.blueprint ? (
                <ProjectBlueprintPanel
                  blueprint={selectedProject.blueprint}
                  busy={
                    expandingId === selectedProject.id ||
                    deepeningId === selectedProject.id ||
                    condensingId === selectedProject.id
                  }
                  conciseness={conciseness}
                  evidenceMode={evidenceMode}
                  writingStyle={writingStyle}
                  onBackToDraft={() => setDetailTab('draft')}
                  onRedistill={() => void handleDistillFromBlueprint(selectedProject)}
                  onRebuild={() => void handleExpandSelected(selectedProject)}
                  onClear={() => {
                    onUpdateBlueprint(selectedProject.id, null);
                    setDetailTab('draft');
                    onNotify('已清除该项目的技术实施方案（保留当前简历正文）。', 'info');
                  }}
                  onCopyGuide={(text) => {
                    void navigator.clipboard
                      .writeText(text)
                      .then(() => onNotify('已复制项目技术实施方案（Markdown）到剪贴板。', 'success'))
                      .catch(() => onNotify('复制失败，请手动选中文本复制。', 'error'));
                  }}
                />
              ) : (
                <>
                  {/* Compact Story-Arc Companion Strip when Blueprint is ready */}
                  {selectedProject.blueprint && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0f766e]/20 bg-[#0f766e]/[0.04] px-3.5 py-2 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                        <Compass className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                        <span className="line-clamp-1 text-[11px] text-[#292524]" title={selectedProject.blueprint.storyArc}>
                          <strong className="font-semibold text-[#0f766e]">已同步生成技术实施方案：</strong>
                          {selectedProject.blueprint.storyArc}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDetailTab('blueprint')}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#0f766e]/30 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] hover:bg-[#0f766e]/8"
                      >
                        <span>查看核心技术方案</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  {/* Realism Linter Panel */}
                  {selectedProject.optimizedDraft && (
                    <RealismLinterPanel findings={selectedProject.realismFindings} />
                  )}

                  {/* Original Text Comparison Drawer */}
                  {selectedProject.optimizedDraft && showOriginalCompare && (
                    <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-4">
                      <div className="mb-1.5 text-xs font-semibold text-[#57534e]">原简历项目文本</div>
                      <textarea
                        rows={4}
                        value={selectedProject.originalText}
                        onChange={(e) =>
                          onUpdateProjectMeta(selectedProject.id, { originalText: e.target.value })
                        }
                        placeholder="（该项目为按名称新增，原简历无原文；你可以在此补充原始笔记）"
                        className="w-full rounded-md border border-[#e5e5e0] bg-white p-2.5 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Structured Editable Draft OR Empty Draft Prompt */}
                  {selectedProject.optimizedDraft ? (
                    <div className="space-y-5">
                      {(() => {
                        const draftStyle: ProjectWritingStyle =
                          selectedProject.optimizedDraft.writingStyle ?? 'structured';
                        const isVisikyDraft = draftStyle === 'visiky';
                        const isModularDraft = draftStyle === 'modular';
                        const styleMismatch = detectDraftStyleMismatch(selectedProject.optimizedDraft);
                        const isRewritingDraft =
                          deepeningId === selectedProject.id ||
                          expandingId === selectedProject.id ||
                          condensingId === selectedProject.id ||
                          rescanningGithubId === selectedProject.id;
                        return (
                          <>
                            {/* Draft format switcher (synced with top toolbar + 1-click rewrite) */}
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-2 text-[11px]">
                                <span className="text-[#57534e]">
                                  当前草稿呈现格式：
                                  <strong className="font-semibold text-[#171717]">
                                    {isVisikyDraft
                                      ? '大厂真人风（项目描述 + 主要工作 1./2./3.）'
                                      : isModularDraft
                                        ? '硬核模块风（项目概述 + 分模块加粗要点）'
                                        : '标准结构化五段式'}
                                  </strong>
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <div className="inline-flex items-center gap-1">
                                    {(
                                      [
                                        { id: 'structured', label: '标准五段' },
                                        { id: 'visiky', label: '大厂真人风' },
                                        { id: 'modular', label: '硬核模块风' },
                                      ] as const
                                    ).map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                          setWritingStyle(opt.id);
                                          patchDraft(selectedProject, { writingStyle: opt.id });
                                        }}
                                        className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                          draftStyle === opt.id
                                            ? 'border-[#0f766e] bg-[#0f766e] text-white'
                                            : 'border-[#e5e5e0] bg-white text-[#57534e] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isRewritingDraft}
                                    onClick={() =>
                                      void handleRewriteDraftInStyle(selectedProject, draftStyle)
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-[#0f766e]/40 bg-white px-2 py-0.5 text-[11px] font-medium text-[#0f766e] transition-colors hover:bg-[#0f766e]/8 disabled:opacity-50"
                                    title="基于当前项目蓝图与已保存源码审计事实卡，直接按所选风格重写正文（无需重新拉取 GitHub）"
                                  >
                                    {deepeningId === selectedProject.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Sparkles className="h-3 w-3" />
                                    )}
                                    <span>
                                      {deepeningId === selectedProject.id
                                        ? '正在重写...'
                                        : `按「${STYLE_SHORT_LABELS[draftStyle]}」重写正文`}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {styleMismatch && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-[11px] text-[#92400e]">
                                  <div className="flex items-start gap-1.5">
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d97706]" />
                                    <span>
                                      <strong className="font-semibold">{styleMismatch}：</strong>
                                      切换标签只改排版壳，不会自动改写正文；点击右侧按钮立即用「
                                      {STYLE_SHORT_LABELS[draftStyle]}」重写
                                      {selectedProject.githubAnalysis
                                        ? '（自动保留全部已审计源码算法细节，无需重拉仓库）'
                                        : ''}
                                      。
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isRewritingDraft}
                                    onClick={() =>
                                      void handleRewriteDraftInStyle(selectedProject, draftStyle)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#0f766e] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                                  >
                                    {deepeningId === selectedProject.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Sparkles className="h-3 w-3" />
                                    )}
                                    <span>一键按「{STYLE_SHORT_LABELS[draftStyle]}」重写正文</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Background / 项目描述 / 项目概述 */}
                            <div>
                              <label
                                htmlFor="draft-background"
                                className="mb-1.5 block text-xs font-semibold text-[#171717]"
                              >
                                {isVisikyDraft
                                  ? '项目描述（1-2 句平实大白话）'
                                  : isModularDraft
                                    ? '项目概述（1 句直击痛点与系统定位）'
                                    : '业务背景与约束'}
                              </label>
                              <textarea
                                id="draft-background"
                                rows={3}
                                value={selectedProject.optimizedDraft.background}
                                onChange={(e) =>
                                  patchDraft(selectedProject, { background: e.target.value })
                                }
                                placeholder={
                                  isVisikyDraft
                                    ? '面向谁、做什么产品/系统、核心功能是什么，可用一句熟知产品类比让人秒懂...'
                                    : isModularDraft
                                      ? '针对传统方案的痛点 A 与痛点 B，设计并实现了基于 XXX 的 YYY 系统...'
                                      : undefined
                                }
                                className="w-full rounded-lg border border-[#e5e5e0] p-3 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                              />
                            </div>

                            {/* Architecture / 主要工作总领 (hidden when empty in modular mode) */}
                            {(!isModularDraft || selectedProject.optimizedDraft.architecture.trim()) && (
                              <div>
                                <label
                                  htmlFor="draft-architecture"
                                  className="mb-1.5 block text-xs font-semibold text-[#171717]"
                                >
                                  {isVisikyDraft
                                    ? '主要工作总领（可选，1 句定调职责）'
                                    : isModularDraft
                                      ? '补充首条模块（导出时排在分模块要点首位，留空即可）'
                                      : '架构与选型权衡'}
                                </label>
                                <textarea
                                  id="draft-architecture"
                                  rows={isVisikyDraft || isModularDraft ? 2 : 4}
                                  value={selectedProject.optimizedDraft.architecture}
                                  onChange={(e) =>
                                    patchDraft(selectedProject, { architecture: e.target.value })
                                  }
                                  placeholder={
                                    isVisikyDraft
                                      ? '可选，例如：在该项目中主要负责混合检索建设以及离线评测治理'
                                      : undefined
                                  }
                                  className="w-full rounded-lg border border-[#e5e5e0] p-3 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                                />
                              </div>
                            )}

                            {/* Challenges / 主要工作分条 / 分技术模块要点 */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-[#171717]">
                                  {isVisikyDraft
                                    ? '主要工作分条（导出时自动编号为 1. / 2. / 3.）'
                                    : isModularDraft
                                      ? '核心技术模块要点（以「模块名：」开头，导出自动加粗模块标题）'
                                      : '核心工程难点与解法'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => addListItem(selectedProject, 'challenges')}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0f766e] hover:underline"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>
                                    {isVisikyDraft
                                      ? '添加一条主要工作'
                                      : isModularDraft
                                        ? '添加一个技术模块'
                                        : '添加一条难点'}
                                  </span>
                                </button>
                              </div>
                              <div className="space-y-2.5">
                                {selectedProject.optimizedDraft.challenges.map((item, idx) => {
                                  const tags = extractVerifyTags(item);
                                  return (
                                    <div key={`ch-${idx}`} className="space-y-1">
                                      <div className="flex items-start gap-2">
                                        {isVisikyDraft && (
                                          <span className="mt-2.5 shrink-0 font-mono text-xs font-semibold text-[#0f766e]">
                                            {idx + 1}.
                                          </span>
                                        )}
                                        <textarea
                                          rows={isVisikyDraft ? 2 : 3}
                                          value={item}
                                          onChange={(e) =>
                                            updateListField(selectedProject, 'challenges', idx, e.target.value)
                                          }
                                          placeholder={
                                            isVisikyDraft
                                              ? '主导搭建什么能力 / 攻克什么具体顽疾 / 建立了什么机制并带来什么落地变化...'
                                              : isModularDraft
                                                ? '模块名：动作 + 具体技术/模型/参数阈值 + 前后量化对比与口径（如 检索优化：实现 BM25 + bge-small 混合检索与 RRF 融合...）'
                                                : '问题现象 -> 定位过程 -> 工程解法与权衡...'
                                          }
                                          className="flex-1 rounded-lg border border-[#e5e5e0] p-2.5 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => removeListItem(selectedProject, 'challenges', idx)}
                                          className="mt-1 rounded p-1.5 text-[#57534e] hover:text-[#be123c]"
                                          aria-label={
                                            isVisikyDraft
                                              ? '删除该条工作'
                                              : isModularDraft
                                                ? '删除该技术模块'
                                                : '删除该条难点'
                                          }
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                      {tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pl-1">
                                          {tags.map((tag) => (
                                            <span
                                              key={tag}
                                              className="inline-flex items-center gap-1 rounded border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-medium text-[#b45309]"
                                            >
                                              <AlertCircle className="h-3 w-3" />
                                              {tag}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Outcomes (hidden when empty in Visiky & Modular styles) */}
                            {((!isVisikyDraft && !isModularDraft) ||
                              selectedProject.optimizedDraft.outcomes.some((o) => o.trim())) && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-semibold text-[#171717]">
                                    {isVisikyDraft
                                      ? '补充成效要点（导出时将顺延接在主要工作后编号）'
                                      : isModularDraft
                                        ? '补充模块要点（导出时将顺延附在模块列表末尾）'
                                        : '工程与业务结果（量化变化或实施前后对比）'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => addListItem(selectedProject, 'outcomes')}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0f766e] hover:underline"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>添加一条结果</span>
                                  </button>
                                </div>
                                <div className="space-y-2.5">
                                  {selectedProject.optimizedDraft.outcomes.map((item, idx) => {
                                    const tags = extractVerifyTags(item);
                                    return (
                                      <div key={`out-${idx}`} className="space-y-1">
                                        <div className="flex items-start gap-2">
                                          <textarea
                                            rows={3}
                                            value={item}
                                            onChange={(e) =>
                                              updateListField(selectedProject, 'outcomes', idx, e.target.value)
                                            }
                                            placeholder="带基线的量化变化，或实施前后的工程对比、消除的故障与团队复用事实..."
                                            className="flex-1 rounded-lg border border-[#e5e5e0] p-2.5 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => removeListItem(selectedProject, 'outcomes', idx)}
                                            className="mt-1 rounded p-1.5 text-[#57534e] hover:text-[#be123c]"
                                            aria-label="删除该条结果"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                        {tags.length > 0 && (
                                          <div className="flex flex-wrap gap-1.5 pl-1">
                                            {tags.map((tag) => (
                                              <span
                                                key={tag}
                                                className="inline-flex items-center gap-1 rounded border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-medium text-[#b45309]"
                                              >
                                                <AlertCircle className="h-3 w-3" />
                                                {tag}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Tech Stack */}
                            <div className="space-y-2">
                              <span className="block text-xs font-semibold text-[#171717]">
                                {isVisikyDraft
                                  ? '项目技术栈（大厂真人风下仅供面试备考与匹配，导出简历不单列技术栈墙）'
                                  : isModularDraft
                                    ? '项目技术栈（硬核模块风下组件已融入各模块条目，此处仅供面试备考与匹配，导出简历不单列）'
                                    : '项目技术栈'}
                              </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedProject.optimizedDraft.techStack.map((tech, idx) => (
                        <span
                          key={`${tech}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#171717]"
                        >
                          <span>{tech}</span>
                          <button
                            type="button"
                            onClick={() =>
                              patchDraft(selectedProject, {
                                techStack: selectedProject.optimizedDraft!.techStack.filter(
                                  (_, i) => i !== idx,
                                ),
                              })
                            }
                            className="text-[#57534e] hover:text-[#be123c]"
                            aria-label={`移除技术 ${tech}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newTechTag}
                        onChange={(e) => setNewTechTag(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleAddTechTag(selectedProject);
                          }
                        }}
                        placeholder="添加技术标签后回车..."
                        className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddTechTag(selectedProject)}
                        className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-white"
                      >
                        添加
                      </button>
                    </div>
                  </div>

                  {/* Metrics to Verify Checklist */}
                  <div className="space-y-2 rounded-lg border border-[#fde68a] bg-[#fffbeb]/60 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#92400e]">
                        面试前待核实指标清单（{selectedProject.optimizedDraft.metricsToVerify.length}）
                      </span>
                      <button
                        type="button"
                        onClick={() => addListItem(selectedProject, 'metricsToVerify')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#b45309] hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>添加核实项</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[#b45309]">
                      导出简历和参加面试前，请逐项核对真实业务数据与评测口径，把正文中的 [待核实] 替换为准确数字。
                    </p>
                    <div className="space-y-2">
                      {selectedProject.optimizedDraft.metricsToVerify.map((metric, idx) => (
                        <div key={`mv-${idx}`} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={metric}
                            onChange={(e) =>
                              updateListField(selectedProject, 'metricsToVerify', idx, e.target.value)
                            }
                            className="flex-1 rounded-md border border-[#fde68a] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#b45309] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeListItem(selectedProject, 'metricsToVerify', idx)}
                            className="rounded p-1 text-[#b45309] hover:text-[#be123c]"
                            aria-label="标记完成并移除"
                            title="核实完毕，从清单移除"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                      {selectedProject.optimizedDraft.metricsToVerify.length === 0 && (
                        <p className="text-xs text-[#047857]">当前没有待核实的占位指标。</p>
                      )}
                    </div>
                  </div>
                          </>
                        );
                      })()}
                    </div>
                  ) : (
                <div className="space-y-4 rounded-lg border border-dashed border-[#d6d3cd] bg-[#faf9f6] p-5">
                  <div>
                    <div className="text-xs font-semibold text-[#171717]">原项目内容</div>
                    <textarea
                      rows={5}
                      value={selectedProject.originalText}
                      onChange={(e) =>
                        onUpdateProjectMeta(selectedProject.id, { originalText: e.target.value })
                      }
                      placeholder="填写准备写入简历的真实经历。可用上方 AI 按目标岗位改写，或手动创建草稿。"
                      className="mt-2 w-full rounded-lg border border-[#e5e5e0] bg-white p-3 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleInitManualDraft(selectedProject)}
                      className="rounded-lg border border-[#e5e5e0] bg-white px-4 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
                    >
                      手动创建结构化草稿
                    </button>
                  </div>
                </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function RealismLinterPanel({ findings }: { findings: ProjectItem['realismFindings'] }) {
  const score = computeRealismScore(findings);

  if (findings.length === 0) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-2.5 text-xs text-[#047857]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            <strong className="font-semibold">真实性与深度体检通过</strong> · 未检测到热词堆砌、不现实前提、偏浅口号、空泛动词或未核实极端指标。
          </span>
        </div>
        <span className="shrink-0 font-mono font-semibold">{score} / 100</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-[#fde68a] bg-[#fffbeb]/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#b45309]" />
          <span className="text-xs font-semibold text-[#92400e]">
            真实性与技术深度体检（发现 {findings.length} 项改进点）
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${
              score >= 70
                ? 'bg-[#fef3c7] text-[#b45309]'
                : 'bg-[#fff1f2] text-[#be123c]'
            }`}
          >
            真实度 {score} / 100
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {findings.map((finding, idx) => (
          <div
            key={`${finding.ruleId}-${idx}`}
            className={`rounded-md border p-3 text-xs ${
              finding.severity === 'error'
                ? 'border-[#fecdd3] bg-[#fff1f2]'
                : 'border-[#fde68a] bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  finding.severity === 'error'
                    ? 'bg-[#be123c] text-white'
                    : 'bg-[#b45309] text-white'
                }`}
              >
                {RULE_LABELS[finding.ruleId]}
              </span>
              <span className="font-medium text-[#171717]">{finding.message}</span>
            </div>
            {finding.excerpt && (
              <div className="mt-1 truncate font-mono text-[11px] text-[#57534e]">
                命中片段：{finding.excerpt}
              </div>
            )}
            <div className="mt-1 text-[11px] text-[#0f766e]">修改建议：{finding.suggestion}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function buildBlueprintMarkdownExport(blueprint: ProjectBlueprint): string {
  const parts: string[] = [
    `## 方案演进主线\n\n${blueprint.storyArc}`,
    blueprint.problemAndConstraints ? `## 现实约束与职责边界\n\n${blueprint.problemAndConstraints}` : '',
    blueprint.reproducibleGuideMarkdown
      ? `## 核心技术实施方案详述\n\n${blueprint.reproducibleGuideMarkdown}`
      : [
          '## 数据处理与冷启动策略',
          blueprint.dataGrounding.rawDataSources.length
            ? `- 原始数据源：${blueprint.dataGrounding.rawDataSources.join('；')}`
            : '',
          blueprint.dataGrounding.labelOrEvalStrategy
            ? `- 标签/真值策略：${blueprint.dataGrounding.labelOrEvalStrategy}`
            : '',
          blueprint.dataGrounding.coldStartPath
            ? `- Day-1 冷启动：${blueprint.dataGrounding.coldStartPath}`
            : '',
          blueprint.reproducibility.inputOutputContract
            ? `## 核心数据流\n\n${blueprint.reproducibility.inputOutputContract}`
            : '',
          blueprint.reproducibility.keySteps.length
            ? `## 核心技术实施链路\n\n${blueprint.reproducibility.keySteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
  ];
  return parts.filter(Boolean).join('\n\n');
}

function ProjectBlueprintPanel({
  blueprint,
  busy,
  conciseness,
  evidenceMode,
  writingStyle,
  onBackToDraft,
  onRedistill,
  onRebuild,
  onClear,
  onCopyGuide,
}: {
  blueprint: ProjectBlueprint;
  busy: boolean;
  conciseness: ProjectConcisenessMode;
  evidenceMode: ProjectEvidenceMode;
  writingStyle: ProjectWritingStyle;
  onBackToDraft: () => void;
  onRedistill: () => void;
  onRebuild: () => void;
  onClear: () => void;
  onCopyGuide: (markdown: string) => void;
}) {
  return (
    <section className="rounded-xl border border-[#0f766e]/25 bg-[#faf9f6] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Compass className="h-4 w-4 shrink-0 text-[#0f766e]" />
          <span className="text-xs font-semibold text-[#171717]">
            技术实施方案蓝图（演进逻辑与核心方案详述）
          </span>
          {blueprint.evidenceMode === 'growth_comparison' && (
            <span className="rounded border border-[#0f766e]/30 bg-[#0f766e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
              无大数字 · 解题对比与成长
            </span>
          )}
          <span className="rounded border border-[#0f766e]/25 bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#0f766e]">
            聚焦核心算法/数据/模型/Agent·RAG 逻辑 · 省略安装部署 · 不导出
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCopyGuide(buildBlueprintMarkdownExport(blueprint))}
            className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-white px-2 py-1 text-[11px] font-medium text-[#57534e] transition-colors hover:border-[#0f766e]/40 hover:text-[#0f766e]"
            title="复制整份技术实施方案（Markdown）"
          >
            <ClipboardCopy className="h-3 w-3" />
            <span>复制方案</span>
          </button>
          <button
            type="button"
            onClick={onBackToDraft}
            className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171717] transition-colors hover:border-[#0f766e]/40 hover:text-[#0f766e]"
          >
            <span>查看深度简历正文</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRedistill}
            className="inline-flex items-center gap-1 rounded-md border border-[#0f766e]/35 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f766e] transition-colors hover:bg-[#0f766e]/8 disabled:opacity-50"
            title="保留当前技术实施方案，按上方所选模式与篇幅重新提炼简历正文"
          >
            <Sparkles className="h-3 w-3" />
            <span>
              按方案重炼
              {writingStyle === 'visiky'
                ? conciseness === 'concise'
                  ? '精炼真人风'
                  : '大厂真人风'
                : writingStyle === 'modular'
                  ? conciseness === 'concise'
                    ? '精炼模块风'
                    : '硬核模块风'
                  : evidenceMode === 'growth_comparison'
                  ? conciseness === 'concise'
                    ? '精炼对比版'
                    : '对比成长版'
                  : conciseness === 'concise'
                    ? '精炼简历'
                    : '深度简历'}
            </span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRebuild}
            className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-white px-2 py-1 text-[11px] font-medium text-[#57534e] transition-colors hover:border-[#0f766e]/40 hover:text-[#0f766e] disabled:opacity-50"
            title="结合最新提示与 JD 重新构思技术实施方案并生成简历正文"
          >
            <RefreshCw className="h-3 w-3" />
            <span>重构方案</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClear}
            className="rounded-md p-1 text-[#57534e] hover:bg-white hover:text-[#be123c] disabled:opacity-50"
            aria-label="清除技术实施方案"
            title="清除技术实施方案（保留下方简历正文）"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-3.5 space-y-4 border-t border-[#e5e5e0] pt-3.5 text-xs">
          {/* 1. Story Arc & Real Constraints */}
          <div className="space-y-2 rounded-lg border-l-2 border-[#0f766e] bg-white p-3.5">
            <div className="text-[11px] font-semibold tracking-wide text-[#0f766e]">
              讲故事主线（因果演进全景）
            </div>
            <p className="leading-relaxed text-[#171717]">{blueprint.storyArc}</p>
            {blueprint.problemAndConstraints && (
              <p className="border-t border-[#f0efea] pt-2 text-[11px] leading-relaxed text-[#57534e]">
                <strong className="font-medium text-[#171717]">现实约束与职责边界：</strong>
                {blueprint.problemAndConstraints}
              </p>
            )}
          </div>

          {/* 2. Data & Cold-Start Grounding */}
          <div className="space-y-2 rounded-lg border border-[#e5e5e0] bg-white p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
              <Database className="h-3.5 w-3.5 text-[#0f766e]" />
              <span>真实数据来源、低成本标签与冷启动路径</span>
            </div>
            {blueprint.dataGrounding.rawDataSources.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {blueprint.dataGrounding.rawDataSources.map((src, idx) => (
                  <span
                    key={`${idx}-${src.slice(0, 16)}`}
                    className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[11px] text-[#292524]"
                  >
                    {src}
                  </span>
                ))}
              </div>
            )}
            {blueprint.dataGrounding.labelOrEvalStrategy && (
              <p className="leading-relaxed text-[#292524]">
                <strong className="font-medium text-[#171717]">标签 / 真值获取策略：</strong>
                {blueprint.dataGrounding.labelOrEvalStrategy}
              </p>
            )}
            {blueprint.dataGrounding.coldStartPath && (
              <p className="leading-relaxed text-[#292524]">
                <strong className="font-medium text-[#171717]">Day-1 冷启动路径：</strong>
                {blueprint.dataGrounding.coldStartPath}
              </p>
            )}
          </div>

          {/* 3. v0 -> v1 -> v2 Causal Evolution Stages */}
          {blueprint.evolutionStages.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
                <GitBranch className="h-3.5 w-3.5 text-[#0f766e]" />
                <span>
                  {blueprint.evidenceMode === 'growth_comparison'
                    ? '常规做法局限 → 核心破局方案 → 实施前后对比与沉淀'
                    : 'v0 → v1 → v2 因果演进链（每一步都被前一步瓶颈逼出来）'}
                </span>
              </div>
              <div className="space-y-2">
                {blueprint.evolutionStages.map((stage, idx) => (
                  <div
                    key={`${idx}-${stage.stage}`}
                    className="rounded-lg border border-[#e5e5e0] bg-white p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0f766e] px-1.5 font-mono text-[10px] font-semibold text-white">
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-[#171717]">{stage.stage}</span>
                    </div>
                    <div className="mt-2 space-y-1.5 pl-7 leading-relaxed">
                      {stage.triggerBottleneck && (
                        <p className="text-[11px] text-[#92400e]">
                          <strong className="font-semibold">触发瓶颈：</strong>
                          {stage.triggerBottleneck}
                        </p>
                      )}
                      {stage.solutionDesign && (
                        <p className="text-[#171717]">
                          <strong className="font-medium">核心方案：</strong>
                          {stage.solutionDesign}
                        </p>
                      )}
                      {stage.tradeoffAndGuardrail && (
                        <p className="text-[11px] text-[#57534e]">
                          <strong className="font-medium text-[#292524]">权衡与兜底：</strong>
                          {stage.tradeoffAndGuardrail}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Core Technical Flow & Implementation Logic */}
          <div className="space-y-2 rounded-lg border border-[#e5e5e0] bg-white p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
              <ListChecks className="h-3.5 w-3.5 text-[#0f766e]" />
              <span>核心技术链路（数据流 · 实施逻辑 · 评测协议）</span>
            </div>
            {blueprint.reproducibility.inputOutputContract && (
              <div className="rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-3 py-2 text-[11px] leading-relaxed text-[#292524]">
                {blueprint.reproducibility.inputOutputContract}
              </div>
            )}
            {blueprint.reproducibility.keySteps.length > 0 && (
              <ol className="list-decimal space-y-1 pl-4 leading-relaxed text-[#171717]">
                {blueprint.reproducibility.keySteps.map((step, idx) => (
                  <li key={`${idx}-${step.slice(0, 16)}`}>{step}</li>
                ))}
              </ol>
            )}
            {blueprint.reproducibility.verificationProtocol && (
              <p className="border-t border-[#f0efea] pt-2 text-[11px] leading-relaxed text-[#57534e]">
                <strong className="font-medium text-[#171717]">验证与 Badcase 归因协议：</strong>
                {blueprint.reproducibility.verificationProtocol}
              </p>
            )}
          </div>

          {/* 4.5 Detailed Technical Solution Handbook */}
          {blueprint.reproducibleGuideMarkdown && (
            <div className="space-y-2.5 rounded-lg border border-[#0f766e]/25 bg-white p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#f0efea] pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0f766e]">
                  <FileText className="h-3.5 w-3.5" />
                  <span>核心技术实施方案详述（架构数据流 · 数据加工 · 算法/模型/Agent·RAG 设计 · 评测归因）</span>
                </div>
              </div>
              <CoachMarkdown content={blueprint.reproducibleGuideMarkdown} />
            </div>
          )}

          {/* 5. Red-Team Plausibility Sanity Checks */}
          {blueprint.sanityChecks.length > 0 && (
            <div className="space-y-2 rounded-lg border border-[#fde68a] bg-[#fffbeb]/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#92400e]">
                <ShieldAlert className="h-3.5 w-3.5 text-[#b45309]" />
                <span>红队前提自审（行家最可能挑刺的点与本方案排雷）</span>
              </div>
              <div className="space-y-2">
                {blueprint.sanityChecks.map((check, idx) => (
                  <div
                    key={`${idx}-${check.assumption.slice(0, 16)}`}
                    className="rounded-md border border-[#fde68a]/80 bg-white p-2.5 text-[11px] leading-relaxed"
                  >
                    <div className="font-semibold text-[#171717]">质疑前提：{check.assumption}</div>
                    {check.realityRisk && (
                      <div className="mt-1 text-[#b45309]">现实风险：{check.realityRisk}</div>
                    )}
                    {check.mitigation && (
                      <div className="mt-1 text-[#0f766e]">本方案破解：{check.mitigation}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
      </div>
    </section>
  );
}
