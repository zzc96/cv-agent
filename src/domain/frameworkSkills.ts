import { DEERFLOW_BUILTIN_SKILL } from './skills/deerflowSkill';
import { RAGFLOW_BUILTIN_SKILL } from './skills/ragflowSkill';
import { WEKNORA_BUILTIN_SKILL } from './skills/weknoraSkill';
import type {
  FrameworkKnowledgeTopic,
  FrameworkSkill,
  JobDescription,
  ProjectItem,
} from './types';

export { DEERFLOW_BUILTIN_SKILL, RAGFLOW_BUILTIN_SKILL, WEKNORA_BUILTIN_SKILL };

export interface FrameworkDocUrlPreset {
  frameworkId: string;
  frameworkName: string;
  label: string;
  url: string;
  hint: string;
  kind?: 'repo' | 'file' | 'docs';
}

export const AGENT_DISTILL_DIMENSIONS = [
  '整体架构与状态编排',
  '上下文工程与压缩',
  '工具调用 / MCP / Skills',
  '长期记忆与检索引擎',
  '多 Agent 协作与子智能体',
  '沙箱隔离与安全审批',
] as const;

export const RAG_DISTILL_DIMENSIONS = [
  '文档解析与版面识别',
  '切片策略与索引管道',
  '混合检索权重与重排',
  '引文溯源与查询改写',
  'Agentic RAG 与工作流',
] as const;

export const RL_DISTILL_DIMENSIONS = [
  '算法原理与损失函数（GRPO/DAPO/GSPO/PPO）',
  '奖励建模、优势估计与动态采样',
  '在线蒸馏与离线对齐（OPD/OPSD/DPO）',
  '多轮工具交互与推理环境（Search-R1/ReTool/ToolRL）',
  '训练稳定性、长度惩罚与裁剪策略',
  '分布式训练框架与工程实现',
] as const;

export const SUGGESTED_DOC_PRESETS: FrameworkDocUrlPreset[] = [
  {
    frameworkId: 'weknora',
    frameworkName: 'WeKnora',
    label: 'WeKnora 整仓扫描 · Tencent/WeKnora（docreader/RRF/Rerank/MMR/FAQ/Compaction）',
    url: 'https://github.com/Tencent/WeKnora',
    hint: 'GitHub 直连免代理：扫描 Tencent/WeKnora 文档与核心源码并按调研报告格式多专题拆解',
    kind: 'repo',
  },
  {
    frameworkId: 'agentic_rl_lab',
    frameworkName: 'Agentic RL Lab',
    label: 'Agentic RL Lab 整仓扫描 · GRPO/DAPO/GSPO/OPD/Search-R1/ReTool',
    url: 'https://github.com/datawhalechina/agentic-rl-lab',
    hint: 'GitHub 直连免代理：自动扫描全部 RL 算法与损失函数章节并按公式/设计逻辑拆解',
    kind: 'repo',
  },
  {
    frameworkId: 'deerflow',
    frameworkName: 'DeerFlow',
    label: 'DeerFlow 整仓扫描 · 多维度 Docs/源码（架构/上下文/记忆/工具/多Agent/沙箱）',
    url: 'https://github.com/bytedance/deer-flow',
    hint: '自动发现 docs/ARCHITECTURE.md + context/memory/skills/mcp/subagents/sandbox 批量抓取并拆解为多篇专题',
    kind: 'repo',
  },
  {
    frameworkId: 'eino',
    frameworkName: 'Eino',
    label: 'Eino 整仓扫描 · CloudWeGo Eino 编排/流式/ADK',
    url: 'https://github.com/cloudwego/eino',
    hint: '自动发现 Go 强类型 Chain/Graph/Workflow、Stream 与 Callback 核心文档/源码',
    kind: 'repo',
  },
  {
    frameworkId: 'langgraph',
    frameworkName: 'LangGraph',
    label: 'LangGraph 整仓扫描 · StateGraph / Checkpointer / Multi-Agent',
    url: 'https://github.com/langchain-ai/langgraph',
    hint: '自动发现状态图、Checkpointer、Interrupt 与多智能体协作核心文件',
    kind: 'repo',
  },
  {
    frameworkId: 'agentscope',
    frameworkName: 'AgentScope',
    label: 'AgentScope 整仓扫描 · MsgHub / 多智能体 / 工具与记忆',
    url: 'https://github.com/agentscope-ai/agentscope',
    hint: '自动发现消息路由、记忆、工具调用与分布式协作核心文档与源码',
    kind: 'repo',
  },
  {
    frameworkId: 'weknora',
    frameworkName: 'WeKnora',
    label: 'WeKnora 单源码 · 加权归一化 RRF 融合 (knowledgebase_search_fusion.go)',
    url: 'https://github.com/Tencent/WeKnora/blob/main/internal/application/service/knowledgebase_search_fusion.go',
    hint: 'GitHub 直连免代理：RRF 0.7/0.3 权重、maxRRF 归一化与无界 BM25 重标定',
    kind: 'file',
  },
  {
    frameworkId: 'deerflow',
    frameworkName: 'DeerFlow',
    label: 'DeerFlow 单源码 · DeerMem 混合淘汰公式 (eviction.py)',
    url: 'https://github.com/bytedance/deer-flow/blob/main/backend/packages/harness/deerflow/agents/memory/backends/deermem/deermem/core/eviction.py',
    hint: 'GitHub 直连免代理：hybrid-v1 65/25/10 权重、90d/30d 半衰期与 10% correction 保护槽',
    kind: 'file',
  },
  {
    frameworkId: 'deerflow',
    frameworkName: 'DeerFlow',
    label: 'DeerFlow 单源码 · Subagent Turn Budget 换算 (turn_budget.py)',
    url: 'https://github.com/bytedance/deer-flow/blob/main/backend/packages/harness/deerflow/subagents/turn_budget.py',
    hint: 'GitHub 直连免代理：中间件钩子数动态换算 LangGraph recursion_limit',
    kind: 'file',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 单源码 · 混合检索与 Rerank 归一化 (reranker.go)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
    hint: 'GitHub 直连免代理：RerankByModel / NormalizeRerankScores / 权重融合公式',
    kind: 'file',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 单源码 · Agentic RAG 证据判定 (decision_judge.go)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/agentic_rag/decision_judge.go',
    hint: 'GitHub 直连免代理：Step-Relevance 模板、0.30 阈值标定与熔断保护',
    kind: 'file',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 官网 · Dataset 配置与解析切片',
    url: 'https://ragflow.io/docs/dataset_configuration',
    hint: 'DeepDoc / General & Title Chunker / Extractor / Indexer（需本地代理或手动粘贴）',
    kind: 'docs',
  },
];

export const BUILTIN_FRAMEWORK_SKILLS: FrameworkSkill[] = [
  RAGFLOW_BUILTIN_SKILL,
  WEKNORA_BUILTIN_SKILL,
  DEERFLOW_BUILTIN_SKILL,
];

function canonicalSkillKey(id: string): string {
  return id.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

export function mergeFrameworkSkills(customSkills: FrameworkSkill[]): FrameworkSkill[] {
  const map = new Map<string, FrameworkSkill>();
  const canonicalToId = new Map<string, string>();
  for (const builtin of BUILTIN_FRAMEWORK_SKILLS) {
    map.set(builtin.id, {
      ...builtin,
      topics: [...builtin.topics],
    });
    canonicalToId.set(canonicalSkillKey(builtin.id), builtin.id);
    for (const alias of builtin.aliases) {
      const aliasKey = canonicalSkillKey(alias);
      if (aliasKey && !canonicalToId.has(aliasKey)) {
        canonicalToId.set(aliasKey, builtin.id);
      }
    }
  }

  for (const custom of customSkills) {
    const mappedId =
      (map.has(custom.id) ? custom.id : canonicalToId.get(canonicalSkillKey(custom.id))) ??
      canonicalToId.get(canonicalSkillKey(custom.name)) ??
      custom.id;
    const existing = map.get(mappedId);
    if (existing) {
      const existingTopicIds = new Set(existing.topics.map((t) => t.id));
      const mergedTopics = [
        ...existing.topics,
        ...custom.topics.filter((t) => !existingTopicIds.has(t.id)),
      ];
      const mergedAliases = Array.from(new Set([...existing.aliases, ...custom.aliases]));
      map.set(mappedId, {
        ...existing,
        aliases: mergedAliases,
        lastSyncedAt: custom.lastSyncedAt || existing.lastSyncedAt,
        topics: mergedTopics,
      });
    } else {
      map.set(custom.id, custom);
      canonicalToId.set(canonicalSkillKey(custom.id), custom.id);
    }
  }

  return Array.from(map.values());
}

export interface RetrievedSkillMatch {
  skill: FrameworkSkill;
  reason: 'pinned' | 'auto_matched';
  topics: FrameworkKnowledgeTopic[];
}

export interface RetrievedFrameworkContext {
  matches: RetrievedSkillMatch[];
  promptBlock: string;
}

function buildSearchCorpus(
  jd: JobDescription | null,
  project?: Pick<ProjectItem, 'name' | 'userHint' | 'originalText' | 'optimizedDraft'> | null,
  queryText = '',
): string {
  return [
    jd?.title ?? '',
    ...(jd?.mustHaveSkills ?? []),
    ...(jd?.niceToHaveSkills ?? []),
    ...(jd?.domainKeywords ?? []),
    ...(jd?.responsibilities ?? []),
    jd?.rawText ?? '',
    project?.name ?? '',
    project?.userHint ?? '',
    project?.originalText ?? '',
    project?.optimizedDraft?.background ?? '',
    project?.optimizedDraft?.architecture ?? '',
    ...(project?.optimizedDraft?.challenges ?? []),
    ...(project?.optimizedDraft?.techStack ?? []),
    queryText,
  ]
    .join('\n')
    .toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function skillMatchesCorpus(skill: FrameworkSkill, corpusLower: string): boolean {
  const candidates = [skill.name, ...skill.aliases]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  for (const alias of candidates) {
    if (/^[a-z0-9._-]+$/i.test(alias)) {
      const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(alias)}(?![a-z0-9])`, 'i');
      if (re.test(corpusLower)) return true;
    } else if (corpusLower.includes(alias)) {
      return true;
    }
  }
  return false;
}

function scoreTopic(topic: FrameworkKnowledgeTopic, corpusLower: string, index: number): number {
  let score = 0;
  for (const kw of topic.keywords) {
    const cleaned = kw.trim().toLowerCase();
    if (!cleaned) continue;
    if (corpusLower.includes(cleaned)) {
      score += cleaned.length >= 4 ? 3 : 2;
    }
  }
  for (const anchor of topic.codeOrConfigAnchors) {
    const token = anchor.split(/[\s(/（]/)[0]?.trim().toLowerCase();
    if (token && token.length >= 3 && corpusLower.includes(token)) {
      score += 2;
    }
  }
  // Small tie-breaker favoring foundational topics when query is broad
  return score + Math.max(0, 0.5 - index * 0.05);
}

export function retrieveFrameworkSkillContext(params: {
  skills: FrameworkSkill[];
  pinnedSkillIds: string[];
  disabledSkillIds: string[];
  jd: JobDescription | null;
  project?: Pick<ProjectItem, 'name' | 'userHint' | 'originalText' | 'optimizedDraft'> | null;
  queryText?: string;
  maxTopicsPerSkill?: number;
  maxTotalTopics?: number;
}): RetrievedFrameworkContext {
  const pinnedSet = new Set(params.pinnedSkillIds);
  const disabledSet = new Set(params.disabledSkillIds);
  const corpusLower = buildSearchCorpus(params.jd, params.project, params.queryText ?? '');
  const maxPerSkill = Math.max(1, params.maxTopicsPerSkill ?? 3);
  const maxTotal = Math.max(1, params.maxTotalTopics ?? 4);

  const pinnedEntries: Array<{ skill: FrameworkSkill; reason: 'pinned' }> = [];
  const autoEntries: Array<{ skill: FrameworkSkill; reason: 'auto_matched' }> = [];
  for (const skill of params.skills) {
    if (disabledSet.has(skill.id) || skill.topics.length === 0) continue;
    if (pinnedSet.has(skill.id)) {
      pinnedEntries.push({ skill, reason: 'pinned' });
    } else if (skillMatchesCorpus(skill, corpusLower)) {
      autoEntries.push({ skill, reason: 'auto_matched' });
    }
  }

  if (pinnedEntries.length === 0 && autoEntries.length === 0) {
    return { matches: [], promptBlock: '' };
  }

  const rankEntryTopics = (skill: FrameworkSkill): FrameworkKnowledgeTopic[] =>
    skill.topics
      .map((topic, index) => ({ topic, score: scoreTopic(topic, corpusLower, index) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, maxPerSkill)
      .map((item) => item.topic);

  // Guarantee at least 1 topic for every pinned skill, even when many skills are pinned.
  let remainingBudget = Math.max(maxTotal, pinnedEntries.length);

  const allocateRoundRobin = (
    entries: Array<{ skill: FrameworkSkill; reason: 'pinned' | 'auto_matched' }>,
  ): RetrievedSkillMatch[] => {
    if (entries.length === 0 || remainingBudget <= 0) return [];
    const prepared = entries.map((entry) => ({
      ...entry,
      ranked: rankEntryTopics(entry.skill),
      picked: [] as FrameworkKnowledgeTopic[],
    }));

    for (let round = 0; round < maxPerSkill && remainingBudget > 0; round += 1) {
      let progressed = false;
      for (const item of prepared) {
        if (remainingBudget <= 0) break;
        const topic = item.ranked[round];
        if (!topic) continue;
        item.picked.push(topic);
        remainingBudget -= 1;
        progressed = true;
      }
      if (!progressed) break;
    }

    return prepared
      .filter((item) => item.picked.length > 0)
      .map((item) => ({
        skill: item.skill,
        reason: item.reason,
        topics: item.picked,
      }));
  };

  // Pinned skills always take precedence over auto-matched skills.
  const matches: RetrievedSkillMatch[] = [
    ...allocateRoundRobin(pinnedEntries),
    ...allocateRoundRobin(autoEntries),
  ];

  if (matches.length === 0) {
    return { matches: [], promptBlock: '' };
  }

  const lines: string[] = [
    '已挂载的官方框架技术知识库（以下设计逻辑、算法公式与工程边界经官方文档与公开实现核实；仅当某专题与当前项目核心主线强相关时才自然吸收其设计思想，绝不把不相关的检索/编排链路硬塞进非对应项目，也不要生硬照搬私有权重常数如 0.7/0.3 或源码路径）：',
  ];

  for (const match of matches) {
    lines.push(
      `=== 框架知识库：${match.skill.name}（${match.skill.versionNote || '官方原理'} | ${match.skill.docsHomeUrl}）===`,
    );
    for (const topic of match.topics) {
      lines.push(`【${topic.title}】（来源：${topic.sourceUrl}）`);
      lines.push(`- 设计逻辑与算法原理：\n${topic.internalsSummary}`);
      if (topic.codeOrConfigAnchors.length > 0) {
        lines.push(`- 核心机制与关键参数：${topic.codeOrConfigAnchors.join('；')}`);
      }
      if (topic.resumeAngles.length > 0) {
        lines.push(`- 简历落地写法参考：${topic.resumeAngles[0]}`);
      }
      if (topic.interviewProbes.length > 0) {
        lines.push(`- 高频面试追问点：${topic.interviewProbes[0]}`);
      }
    }
  }

  return {
    matches,
    promptBlock: lines.join('\n'),
  };
}
