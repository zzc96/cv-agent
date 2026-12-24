import { detectMentionedFrameworks, selectRelevantDepthGuidance } from '../domain/depthRubric';
import {
  BUILTIN_FRAMEWORK_SKILLS,
  retrieveFrameworkSkillContext,
} from '../domain/frameworkSkills';
import { projectBody, selectResumeContent } from '../domain/resumeContent';
import { TRACK_REGISTRY } from '../domain/tracks';
import type {
  AuditRecommendation,
  BlueprintEvolutionStage,
  BlueprintSanityCheck,
  CoachMessage,
  CoachMode,
  EducationEntry,
  FrameworkKnowledgeTopic,
  FrameworkSkill,
  GithubProjectAnalysisSummary,
  InterviewCategory,
  InterviewQA,
  JobDescription,
  LlmSettings,
  ProjectAudit,
  ProjectBlueprint,
  ProjectEvidenceMode,
  ProjectItem,
  ProjectSpokenPitch,
  ProjectStructuredDraft,
  ProjectWritingStyle,
  ResumeDoc,
  TailoredSummaryDiff,
  TargetTrackId,
  WorkEntry,
} from '../domain/types';
import { detectPlatformFromUrl } from './jdExtractor';
import {
  fetchGithubProjectContext,
  type GithubProjectContext,
} from './githubProjectImporter';
import {
  chatCompletion,
  chatCompletionJson,
  chatCompletionStream,
  salvageTruncatedJsonObjects,
  type ChatMessage,
} from './llmClient';

export interface FrameworkSkillContextInput {
  skills: FrameworkSkill[];
  pinnedSkillIds: string[];
  disabledSkillIds: string[];
}

function buildFrameworkSkillPromptBlock(
  skillContext: FrameworkSkillContextInput | undefined,
  jd: JobDescription | null,
  project?: Pick<ProjectItem, 'name' | 'userHint' | 'originalText' | 'optimizedDraft'> | null,
  queryText = '',
): string {
  const ctx = skillContext ?? {
    skills: BUILTIN_FRAMEWORK_SKILLS,
    pinnedSkillIds: [],
    disabledSkillIds: [],
  };
  return retrieveFrameworkSkillContext({
    skills: ctx.skills,
    pinnedSkillIds: ctx.pinnedSkillIds,
    disabledSkillIds: ctx.disabledSkillIds,
    jd,
    project,
    queryText,
  }).promptBlock;
}

const VALID_TRACKS = new Set<TargetTrackId>(['ml_dm', 'nlp', 'agent', 'llm_app']);
const VALID_RECOMMENDATIONS = new Set<AuditRecommendation>(['keep', 'rewrite', 'drop_candidate']);
const VALID_INTERVIEW_CATEGORIES = new Set<InterviewCategory>([
  'architecture_tradeoff',
  'engineering_production',
  'evaluation_badcase',
  'algorithm_internals',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function makeId(prefix: string, index: number): string {
  return `${prefix}_${Date.now().toString(36)}_${index}`;
}

function buildTrackGuardrails(track: TargetTrackId): string {
  const spec = TRACK_REGISTRY[track];
  return [
    `目标方向：${spec.label}（${spec.tagline}）`,
    `该方向核心考察点：\n- ${spec.coreFocus.join('\n- ')}`,
    `强工程真实感信号：\n- ${spec.engineeringSignals.join('\n- ')}`,
    `必须回避的简历雷区：\n- ${spec.antiPatterns.join('\n- ')}`,
    '通用反浮夸与深度硬性规则：',
    '1. 严禁无依据堆砌热词（如把普通业务强行包装成多智能体+知识图谱+强化学习+多模态）；一个项目只聚焦 1 条清晰连贯的核心主线写透，绝不把两套无关系统硬揉成一团。',
    '2. 必须体现真实工程权衡（基线对比、延迟/TTFT、成本/Token、召回与精度取舍、异常降级与兜底、数据边界）。',
    '3. 用户未提供的具体量化数字（提升幅度、P99 耗时、QPS、样本量等）严禁编造，仅在缺失具体数值处使用简短 [待核实] 占位（单个项目正文通常只需 2-4 处，集中在成果与关键规模指标上），并把具体核对口径写入 metricsToVerify；严禁把 [待核实] 贴在普通职责、架构方案或每句话末尾破坏阅读连贯性。',
    '4. 【提供论据、把论点留给面试官，点到为止绝不自夸】杜绝“负责开发”“参与优化”“取得了良好效果”“极大提升了个人能力”“显著赋能”等空泛动词和自我评价式结论，也禁止电报体缩写堆砌、生硬的“v0/v1/v2 倒逼”模板腔或抽象口号串烧；直接用自然流畅的中文工程人话摆出问题现场、方案对比、底层机制与实施前后变化，把“工程能力强/成长快”的结论留给面试官自己得出。',
    '5. 技术栈必须写具体工程组件名（如 LightGBM、LangGraph、Qdrant、BGE-M3、bge-reranker-v2-m3、vLLM、Redis），禁止写“向量数据库”“大模型”“RAG”“Agent”等宽泛统称。',
    '6. 只有候选人提供的经历可作为已核实事实。JD、知识库和示例仅作思路参考；若是按名称新建或扩写草稿，先把真实可落地的单主线工程方案写通写顺，并把待候选人确认的职责边界、数据口径与上线指标统一列在 metricsToVerify 中供面试前核对，不要在正文里满屏贴 [待核实]。',
  ].join('\n');
}

function buildVisikyTrackGuardrails(track: TargetTrackId): string {
  const spec = TRACK_REGISTRY[track];
  return [
    `目标方向：${spec.label}（${spec.tagline}）`,
    '大厂真人风硬性原则：',
    '1. 只聚焦 1 条清晰连贯的核心业务主线，绝不无依据堆砌热词，也不把两套无关系统硬揉成一团。',
    '2. 严禁编造用户未提供的虚假百分比或线上大数字；同时严禁在简历正文末尾硬贴 `[待核实]` 填空尾巴（如“成功率为[待核实]”），未提供的数字一律放进 `metricsToVerify` 供面试前核对，正文中用客观的工程落地、治理变化或对比验证自然收尾。',
    '3. 杜绝“负责开发”“参与优化”“取得良好效果”“圆满完成”等空泛词与自夸套话，提供扎实事实让面试官自己判断。',
    '4. 只有候选人（或真实 GitHub 仓库）提供的经历属于已核实事实；技术栈 `techStack` 仅列出主线真实用到的具体组件名（仅供后台编辑与面试备考，不写入简历正文）。',
  ].join('\n');
}

function formatJdContext(jd: JobDescription | null): string {
  if (!jd) return '当前未指定目标 JD（请仅按目标方向通用高标准执行）。';
  const rawExcerpt = jd.rawText.trim().slice(0, 1400);
  return [
    `目标职位：${jd.title || '未命名岗位'} @ ${jd.company || '未注明公司'}`,
    jd.mustHaveSkills.length ? `必备技能：${jd.mustHaveSkills.join('、')}` : '',
    jd.niceToHaveSkills.length ? `加分技能：${jd.niceToHaveSkills.join('、')}` : '',
    jd.domainKeywords.length ? `领域关键词：${jd.domainKeywords.join('、')}` : '',
    jd.responsibilities.length ? `核心职责：\n- ${jd.responsibilities.join('\n- ')}` : '',
    rawExcerpt ? `JD 原文要求摘录（务必核对其中具体框架、底层优化与加分要求）：\n${rawExcerpt}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatResumeContext(resume: ResumeDoc | null): string {
  if (!resume) return '暂无完整原简历上下文。';
  return [
    `候选人：${resume.profile.name || '未填'} | 意向：${resume.profile.targetTitle || '未填'} | 经验：${resume.profile.yearsOfExperience || '未填'}`,
    resume.profile.summary ? `个人总结：${resume.profile.summary}` : '',
    resume.skills.length ? `技能栈：${resume.skills.join('、')}` : '',
    resume.workExperiences.length
      ? `工作经历：\n${resume.workExperiences
          .map((w) => `- ${w.company} | ${w.role} (${w.period}): ${w.summary.slice(0, 200)}`)
          .join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

interface RawParsedResume {
  profile: Record<string, unknown>;
  education?: unknown[];
  skills?: unknown[];
  workExperiences?: unknown[];
  projects?: unknown[];
  extraNotes?: unknown;
}

function isRawParsedResume(val: unknown): val is RawParsedResume {
  return isRecord(val) && isRecord(val.profile);
}

export async function parseResumeWithLlm(
  settings: LlmSettings,
  rawText: string,
): Promise<{ resume: ResumeDoc; projects: ProjectItem[] }> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一个高精度的中英文技术简历结构化解析器。',
        '严格保留原简历事实，不要脑补或扩写任何未出现的经历与数据。',
        '请只返回一个合法 JSON 对象，字段结构如下：',
        '{',
        '  "profile": { "name": "", "contact": "", "targetTitle": "", "yearsOfExperience": "", "summary": "" },',
        '  "education": [{ "school": "", "degree": "", "major": "", "period": "", "highlights": "" }],',
        '  "skills": ["技能1", "技能2"],',
        '  "workExperiences": [{ "company": "", "role": "", "period": "", "summary": "" }],',
        '  "projects": [{ "name": "", "companyOrContext": "", "period": "", "role": "", "originalText": "该项目在原简历中的完整原文" }],',
        '  "extraNotes": "论文、奖项、开源等补充信息"',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `请结构化解析以下简历原文：\n\n${rawText.slice(0, 18000)}`,
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawParsedResume, '简历结构化解析', {
    temperature: 0.1,
  });

  const education: EducationEntry[] = Array.isArray(parsed.education)
    ? parsed.education.filter(isRecord).map((e, i) => ({
        id: makeId('edu', i + 1),
        school: asString(e.school),
        degree: asString(e.degree),
        major: asString(e.major),
        period: asString(e.period),
        highlights: asString(e.highlights),
      }))
    : [];

  const workExperiences: WorkEntry[] = Array.isArray(parsed.workExperiences)
    ? parsed.workExperiences.filter(isRecord).map((w, i) => ({
        id: makeId('work', i + 1),
        company: asString(w.company),
        role: asString(w.role),
        period: asString(w.period),
        summary: asString(w.summary),
      }))
    : [];

  const projects: ProjectItem[] = Array.isArray(parsed.projects)
    ? parsed.projects
        .filter(isRecord)
        .map((p, i) => ({
          id: makeId('proj', i + 1),
          name: asString(p.name, `项目 ${i + 1}`),
          companyOrContext: asString(p.companyOrContext),
          period: asString(p.period),
          role: asString(p.role),
          source: 'original' as const,
          userHint: '',
          originalText: asString(p.originalText),
          decision: 'keep' as const,
          audit: null,
          optimizedDraft: null,
          realismFindings: [],
          interviewQAs: [],
        }))
        .filter((p) => p.name || p.originalText)
    : [];

  const resume: ResumeDoc = {
    profile: {
      name: asString(parsed.profile.name),
      contact: asString(parsed.profile.contact),
      targetTitle: asString(parsed.profile.targetTitle),
      yearsOfExperience: asString(parsed.profile.yearsOfExperience),
      summary: asString(parsed.profile.summary),
    },
    education,
    skills: asStringArray(parsed.skills),
    workExperiences,
    extraNotes: asString(parsed.extraNotes),
    rawText: rawText.trim(),
  };

  return { resume, projects };
}

interface RawStructuredJd {
  title?: unknown;
  company?: unknown;
  salary?: unknown;
  location?: unknown;
  mustHaveSkills?: unknown;
  niceToHaveSkills?: unknown;
  domainKeywords?: unknown;
  responsibilities?: unknown;
  suggestedTrack?: unknown;
}

function isRawStructuredJd(val: unknown): val is RawStructuredJd {
  return isRecord(val);
}

export async function structureJdWithLlm(
  settings: LlmSettings,
  rawText: string,
  meta: Partial<JobDescription> = {},
): Promise<JobDescription> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一个精准的 AI/算法岗位 JD 结构化解析助手。',
        '请从职位描述中提取结构化字段，并判断最匹配的目标方向 suggestedTrack（仅限 "ml_dm" | "nlp" | "agent" | "llm_app" | null）。',
        '只返回一个合法 JSON 对象：',
        '{',
        '  "title": "",',
        '  "company": "",',
        '  "salary": "",',
        '  "location": "",',
        '  "mustHaveSkills": ["必备技能"],',
        '  "niceToHaveSkills": ["加分技能"],',
        '  "domainKeywords": ["业务/技术关键词"],',
        '  "responsibilities": ["核心职责1", "核心职责2"],',
        '  "suggestedTrack": "agent"',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        meta.title ? `已知岗位名：${meta.title}` : '',
        meta.company ? `已知公司：${meta.company}` : '',
        meta.salary ? `已知薪资：${meta.salary}` : '',
        meta.location ? `已知地点：${meta.location}` : '',
        `JD 原文：\n${rawText.slice(0, 12000)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawStructuredJd, 'JD 结构化解析', {
    temperature: 0.1,
  });

  const rawTrack = parsed.suggestedTrack;
  const suggestedTrack: TargetTrackId | null =
    typeof rawTrack === 'string' && VALID_TRACKS.has(rawTrack as TargetTrackId)
      ? (rawTrack as TargetTrackId)
      : null;

  const sourceUrl = meta.sourceUrl ?? '';
  return {
    id: meta.id ?? makeId('jd', 1),
    title: asString(parsed.title) || meta.title || '未命名岗位',
    company: asString(parsed.company) || meta.company || '',
    salary: asString(parsed.salary) || meta.salary || '',
    location: asString(parsed.location) || meta.location || '',
    platform: meta.platform ?? detectPlatformFromUrl(sourceUrl),
    source: meta.source ?? 'manual',
    sourceUrl,
    rawText: rawText.trim(),
    mustHaveSkills: asStringArray(parsed.mustHaveSkills),
    niceToHaveSkills: asStringArray(parsed.niceToHaveSkills),
    domainKeywords: asStringArray(parsed.domainKeywords),
    responsibilities: asStringArray(parsed.responsibilities),
    suggestedTrack,
    createdAt: meta.createdAt ?? new Date().toISOString(),
  };
}

interface RawAuditPayload {
  audits: Array<Record<string, unknown>>;
}

function isRawAuditPayload(val: unknown): val is RawAuditPayload {
  return isRecord(val) && Array.isArray(val.audits);
}

export async function auditProjectsWithLlm(
  settings: LlmSettings,
  params: {
    track: TargetTrackId;
    resume: ResumeDoc;
    projects: ProjectItem[];
    jd: JobDescription | null;
  },
): Promise<Record<string, ProjectAudit>> {
  if (params.projects.length === 0) return {};

  const projectSummary = params.projects.map((p) => ({
    projectId: p.id,
    name: p.name,
    companyOrContext: p.companyOrContext,
    period: p.period,
    role: p.role,
    source: p.source,
    userHint: p.userHint,
    originalText: p.originalText.slice(0, 1500),
    optimizedDraft: p.optimizedDraft,
  }));

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一线大厂 AI/算法技术招聘负责人，正在帮候选人筛选与评估简历项目。',
        buildTrackGuardrails(params.track),
        '任务：逐一评估候选人的每个项目，给出保留(keep)、重写深化(rewrite)或建议剔除(drop_candidate)的明确建议。',
        '注意：对于与目标方向弱相关、过时 CRUD 课设、或容易拉低专业度的项目，请果断给出 "drop_candidate"，并写清留着它为什么会减分（riskIfKept）。',
        '只返回合法 JSON 对象：',
        '{',
        '  "audits": [',
        '    {',
        '      "projectId": "原样返回输入的 projectId",',
        '      "recommendation": "keep" | "rewrite" | "drop_candidate",',
        '      "fitScore": 0-100 整数,',
        '      "rationale": "评估理由（指出与目标岗位/方向的契合点或差距）",',
        '      "riskIfKept": "如果原样保留该项目在面试中的风险（若为强项目可说明需注意防备的追问点）",',
        '      "suggestedAngle": "若保留或重写，最应该突出的工程切入点"',
        '    }',
        '  ]',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatResumeContext(params.resume),
        '',
        formatJdContext(params.jd),
        '',
        `待评估项目列表（JSON）：\n${JSON.stringify(projectSummary, null, 2)}`,
      ].join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawAuditPayload, '项目相关性诊断', {
    temperature: 0.2,
  });

  const byId = new Map(params.projects.map((p) => [p.id, p]));
  const byName = new Map(params.projects.map((p) => [p.name.trim().toLowerCase(), p.id]));
  const result: Record<string, ProjectAudit> = {};

  for (const item of parsed.audits) {
    if (!isRecord(item)) continue;
    const rawId = asString(item.projectId);
    const rawName = asString(item.name).toLowerCase();
    const matchedId = byId.has(rawId) ? rawId : byName.get(rawId.toLowerCase()) ?? byName.get(rawName);
    if (!matchedId) continue;

    const rawRec = asString(item.recommendation);
    const recommendation: AuditRecommendation = VALID_RECOMMENDATIONS.has(rawRec as AuditRecommendation)
      ? (rawRec as AuditRecommendation)
      : 'rewrite';

    const numScore = typeof item.fitScore === 'number' ? item.fitScore : Number(item.fitScore);
    const fitScore = Number.isFinite(numScore) ? Math.max(0, Math.min(100, Math.round(numScore))) : 60;

    result[matchedId] = {
      recommendation,
      fitScore,
      rationale: asString(item.rationale, '建议结合目标岗位要求补充工程细节。'),
      riskIfKept: asString(item.riskIfKept, '如缺少基线与难点细节，面试易被追问到底层边界。'),
      suggestedAngle: asString(item.suggestedAngle, '聚焦核心架构取舍与可验证的线上收益。'),
    };
  }

  return result;
}

function isRawProjectDraft(val: unknown): val is Record<string, unknown> {
  return (
    isRecord(val) &&
    typeof val.background === 'string' &&
    typeof val.architecture === 'string' &&
    Array.isArray(val.challenges) &&
    Array.isArray(val.outcomes)
  );
}

export type ProjectConcisenessMode = 'concise' | 'standard';
export type { ProjectEvidenceMode, ProjectWritingStyle };

export function countDraftCharacters(draft: ProjectStructuredDraft): number {
  const omitTechStackWall = draft.writingStyle === 'visiky' || draft.writingStyle === 'modular';
  const parts = [
    draft.background.trim(),
    draft.architecture.trim(),
    ...draft.challenges.map((c) => c.trim()),
    ...draft.outcomes.map((o) => o.trim()),
    ...(omitTechStackWall ? [] : [draft.techStack.join(' / ').trim()]),
  ];
  return parts.filter(Boolean).join('').length;
}

const DEPTH_CONTRAST_EXAMPLE = [
  '写法风格与质量对比（务必对齐【理想正例】，彻底杜绝以下 3 类反例）：',
  '- 反例 1（假大空前提）：收集大规模专家标注样本，用 LR 和 LightGBM 进行预测并调参对比特征重要性，最终提升了预测准确率 [待核实]。',
  '- 反例 2（电报体黑话压缩 + 满屏[待核实] + 两套系统硬拼）：项目背景：无闭环工单，缺少确认标签；个人职责边界[待核实]。核心方案：v0以规则+向量输出根因[待核实]；长尾误报倒逼v1以变更造银标，对照LR/LightGBM[待核实]；异型号倒逼RAGFlow按0.7×词重叠+0.3×余弦精排[待核实]；v2统一Spark/FastAPI对账[待核实]。',
  '- 反例 3（浅层口号串烧）：采用关键词与向量混合检索及重排；显式状态机编排，工具调用通过 Schema 校验、幂等键、限时重试兜底；按告警类型统计任务完成率 [待核实]。技术栈：RAG / 向量数据库 / 大模型',
  '- 理想正例（单主线聚焦 + 自然人话讲故事 + 层层递进 + 仅在缺失数字处标[待核实]）：',
  '  · 项目背景：面向机房网络设备告警风暴频发、值班人员难以从海量误报中识别真实故障的场景，在缺乏闭环工单和大规模专家标注的约束下，负责告警根因优先级预测与线上实时打分链路搭建。',
  '  · 核心架构：初期先基于设备运维手册规则和简单聚合策略上线兜底，快速验证值班排障流程。针对规则在告警风暴合并和长尾组合场景下误报率高的问题，改用变更单与巡检确认记录构建正样本，并取等待窗口结束后持续稳定的正常区间作为负样本，避开将未处置告警误标为负例的偏差；特征侧按预测时刻严格截断风暴计数、拓扑传播深度与近期变更记录，按风暴事件分组做跨时间窗口（OOT）验证，最终用 LightGBM 替代线性 LR 基线以捕获非线性交互，并在放量阶段通过统一 Spark 离线与 FastAPI 在线窗口配置及 Redis 版本化特征快照保障一致性、超时自动回退规则兜底。',
  '  · 核心难点：1) 右删失与样本失衡导致离线指标虚高：放弃随机切分，按风暴 ID 分组并仅对模型输出高不确定性的边界样本做少量专家抽检校准，以跨期 PR-AUC 替代全局准确率对齐真实排障收益。2) 离线批特征与在线滑窗口径漂移引发误报波动：抽离统一窗口计算配置并在上线前逐特征对账，异常缺失时降级至规则分值防止错漏报。',
  '  · 量化成果：跨期 OOT 验证 PR-AUC 较 LR 基线提升 [待核实]；线上影子评估阶段高优告警误报率较纯规则基线下降 [待核实]。',
  '  · 技术栈：Python / LightGBM / Spark / FastAPI / Redis / SQL',
].join('\n');

const GROWTH_COMPARISON_RULES = [
  '【无大数字场景 · 解题对比与成长写法（核心策略，务必严格执行）】',
  '当前项目缺少显赫的线上大数字（如亿级流量、经过完整 A/B 验证的营收大涨或大业务 KPI）。严禁为了撑场面强凑虚假百分比或塞满 `[待核实]` 占位！改用更能打动技术面试官的「解题对比 + 主动埋技术钩子 + 成长证据」写法：',
  '1. 【五步对比叙事骨架】围绕 1-2 个真实棘手痛点讲透：① 遇到什么具体问题 → ② 别人/常规做法或原系统是怎么解决的、局限在哪 → ③ 我改用了什么方案（聚焦最自豪、最值得面试深挖的 1-2 个底层技术细节，主动给面试官埋追问钩子） → ④ 我的方案为什么更好（权衡取舍） → ⑤ 实施前后的可验证工程对比与实际效果。',
  '2. 【提供论据，把论点留给面试官，点到为止绝不自夸】严禁写“体现了很强的学习能力”“大幅提升工程素养”“效果显著”“获得一致好评”等自夸式结论；直接呈现硬核论据（如：消除哪类具体错检/故障、从人工盲调演进为可重复回放评测、把一次性脚本沉淀为团队复用的模块或排查规范、实施前后在准确性/稳定性/可维护性上的客观对比），让阅读简历的人自己得出判断。',
  '3. 【拒绝硬凑 KPI 模板】`outcomes` 禁止套用“提升 [待核实]、下降 [待核实]”的空模板凑数！请用实施前后的客观工程对比、消除的典型问题类别、可复现的评测/工具资产沉淀或团队内部采纳复用事实来写结果；仅当文中确实写出某个具体但未核实的数字时才使用简短 `[待核实]`（允许整个项目正文 0-1 处 `[待核实]`）。',
].join('\n');

const GROWTH_CONTRAST_EXAMPLE = [
  '无大数字场景写法对比（务必对齐【理想正例】，彻底杜绝以下 2 类反例）：',
  '- 反例 1（硬凑虚假 KPI 占位 + 空泛自夸）：通过引入混合检索与状态机大幅提升了研发效率，离线 Recall@5 提升 [待核实]，工单耗时缩短 [待核实]，个人架构设计与学习能力得到显著成长。',
  '- 反例 2（只写过程流水账、无常规方案对比）：使用 Python 和 FastAPI 搭建了内部文档问答工具，完成文档切分、向量入库与接口联调，系统运行稳定，得到同事和领导好评。',
  '- 理想正例（无显赫大数字，靠「常规做法局限 vs 我的方案亮点」+ 实施前后客观对比 + 复用论据让面试官自己得出结论）：',
  '  · 项目背景：面向研发与支持团队跨多版本手册查参难、项目初期无大规模线上流量与现成评测集的内部工具场景，独立负责文档结构化解析与混合检索链路搭建。',
  '  · 核心架构：常规做法直接按固定字符长度切分文档并走单路向量检索，容易在跨页参数表处截断表头且精确报错码频繁漏检。我改用 Markdown AST 标题树与表格结构化抽取自动补全父级章节和跨页表头，结合 BM25 与 BGE-M3 双路召回及 bge-reranker-v2-m3 精排；精排得分低于阈值时直接提示缺失章节并降级回原文关键词定位，在有限本地算力下兼顾精确码匹配与语义排障。',
  '  · 核心难点：1) 跨页参数表切片失真：原固定滑窗切分把表体与列名拆散，检索常混淆不同型号参数；改用版面解析自动补全每页表头并建立父子块回溯，对比固定切片在本地真实排障样题上消除了跨页参数错配。2) 缺少线上流量指标导致调优全靠体感：主动从历史排障记录沉淀出可重复运行的本地回归评测集与分步诊断脚本，每次调整切分粒度或融合权重都对比 Top-5 命中与误报切片，替代原先凭经验盲调。',
  '  · 工程结果：对比原固定切片与人工逐页翻查流程，消除了跨页表头丢失和精确报错码漏检两类高频问题，解析与检索模块已沉淀为团队内部可复用组件并在多个文档库落地复用。 / 从零搭建起可复现的离线回归评测与复现手册，使后续同学接入新版本手册时可直接运行脚本验证改动，替代人工逐条抽查。',
  '  · 技术栈：Python / Qdrant / BM25 / BGE-M3 / bge-reranker-v2-m3 / FastAPI',
].join('\n');

const GITHUB_REPO_GROUNDING_RULES = [
  '【GitHub 真实仓库源码溯源与白名单锁定硬规则（最高优先级，严禁越界）】',
  '1. 【严格技术栈白名单锁定】方案、蓝图与 `techStack` 中提到的每一个框架、数据库、中间件和算法机制，必须来自「已核实代码事实卡」或仓库真实依赖清单/源码 `import`；哪怕目标 JD 里写了某个热门框架（如 LangGraph、Qdrant、Kafka、vLLM），只要本仓库代码里没用，就绝对禁止写进简历或蓝图！',
  '2. 【严格尊重未实现边界】凡在「已核实代码事实卡」中标明仓库未实现的能力（如无线上集群指标、无某类编排框架、无分布式调度），严禁凭空补写。',
  '3. 【源码翻译为工程叙事】把仓库真实的类、模块划分、算法流程与容错降级设计“翻译”成简历级自然中文叙事，不要在正文里堆砌 `.py`/`.go` 文件名或代码变量名。',
  '4. 【客观对待指标】仅当仓库 README/评测脚本/元数据中给出真实指标、测试规模或 Star 数时才引用；若仓库无线上大流量 KPI，严禁编造虚假并发或百分比收益，并将待确认的个人贡献边界或待补充实测数据写入 `metricsToVerify`。',
].join('\n');

export interface GithubCodebaseAudit {
  projectPurpose: string;
  verifiedTechStack: string[];
  coreModules: Array<{
    module: string;
    files: string[];
    actualImplementation: string;
  }>;
  engineeringHighlights: string[];
  verifiedMetrics?: string[];
  notImplementedBoundaries: string[];
  evidenceSummary: string;
}

function isRawGithubCodebaseAudit(val: unknown): val is Record<string, unknown> {
  return (
    isRecord(val) &&
    typeof val.projectPurpose === 'string' &&
    Array.isArray(val.verifiedTechStack) &&
    Array.isArray(val.coreModules)
  );
}

export function formatGithubAuditForPrompt(audit: GithubCodebaseAudit): string {
  const lines: string[] = [
    '=== 已核实源码事实卡与技术栈白名单（严格锁定，严禁引入白名单外框架或越界脑补！） ===',
    `【仓库真实定位】${audit.projectPurpose}`,
    audit.verifiedTechStack.length > 0
      ? `【已核实技术栈白名单（仅允许从中或源码实际出现的技术选用）】${audit.verifiedTechStack.join(' / ')}`
      : '',
  ];

  if (audit.coreModules.length > 0) {
    lines.push('【代码真实核心模块与实现机制】');
    for (const mod of audit.coreModules) {
      const fileNote = mod.files.length > 0 ? `（源码：${mod.files.join('、')}）` : '';
      lines.push(`- ${mod.module}${fileNote}：${mod.actualImplementation}`);
    }
  }

  if (audit.engineeringHighlights.length > 0) {
    lines.push(`【源码中真实存在的工程亮点与容错设计】\n- ${audit.engineeringHighlights.join('\n- ')}`);
  }

  if (audit.verifiedMetrics && audit.verifiedMetrics.length > 0) {
    lines.push(
      `【仓库实测评测报告指标与口径（严格按此口径引用，禁止把区间误读为提升幅度）】\n- ${audit.verifiedMetrics.join('\n- ')}`,
    );
  }

  if (audit.notImplementedBoundaries.length > 0) {
    lines.push(
      `【仓库明确未实现/不存在的边界（严禁写进蓝图或简历！）】\n- ${audit.notImplementedBoundaries.join('\n- ')}`,
    );
  }

  return lines.filter(Boolean).join('\n');
}

export function formatPersistedGithubAnalysisForPrompt(
  analysis: GithubProjectAnalysisSummary,
): string {
  const lines: string[] = [
    '=== 已持久化 GitHub 源码审计事实卡与技术栈白名单（严格锁定，必须完整保留已核实算法与机制名，严禁引入白名单外框架！） ===',
    `【溯源仓库】${analysis.repoUrl}（已深度分析 ${analysis.sourceFiles.length} 个核心源码 + ${analysis.docFiles.length} 个文档清单）`,
    analysis.verifiedTechStack.length > 0
      ? `【已核实技术栈白名单（仅允许从中或源码实际出现的技术选用）】${analysis.verifiedTechStack.join(' / ')}`
      : '',
  ];

  if (analysis.coreModules.length > 0) {
    lines.push(
      '【代码真实核心模块与实现机制（硬核模块风下请逐模块映射为加粗分条，务必保留其中的具体算法名、统计方法、数据结构、参数/规则数与组件名！）】',
    );
    for (const mod of analysis.coreModules) {
      const fileNote = mod.files.length > 0 ? `（源码：${mod.files.join('、')}）` : '';
      lines.push(`- ${mod.module}${fileNote}：${mod.summary}`);
    }
  }

  if (analysis.notImplementedBoundaries.length > 0) {
    lines.push(
      `【仓库明确未实现/不存在的边界（严禁写进蓝图或简历，严禁编造虚假线上百分比！）】\n- ${analysis.notImplementedBoundaries.join('\n- ')}`,
    );
  }

  return lines.filter(Boolean).join('\n');
}

export async function analyzeGithubCodebaseWithLlm(
  settings: LlmSettings,
  params: {
    githubContext: GithubProjectContext;
    userHint?: string;
    signal?: AbortSignal;
  },
): Promise<GithubCodebaseAudit> {
  // Intentionally omit target JD & track bias here so the audit is 100% faithful to the actual source code.
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名极其严谨的代码审计专家兼资深系统架构师。',
        '你的唯一任务是仔细通读给定 GitHub 仓库的目录树、依赖清单、README、实测评测报告（如 eval/MEASURED.md）和全部已抓取的核心源码（类/函数大纲与实现片段），输出一份 100% 忠实于真实代码的「源码事实审计卡」。',
        '严苛事实红线：',
        '1. 只能记录你在目录树、依赖清单或源码摘录里亲眼看到的模块、算法、框架和容错机制；绝对禁止猜测、拔高或塞入源码里没有出现的流行框架或商业 API（例如代码是本地 bge-reranker-base 就绝不能写成 Cohere；代码是自研 EventBus 就绝不能说成 LangGraph）。',
        '2. `verifiedTechStack` 必须只包含依赖清单或源码 `import` 中真实出现过的具体语言、框架与核心库（6-14 项）。',
        '3. `coreModules` 按仓库实际子系统拆出 3-6 个核心模块，每个模块写出对应的真实源码路径与代码里具体是怎么实现的。',
        '4. `verifiedMetrics`：如果仓库文档/评测报告（如 MEASURED.md）给出了真实离线/端到端评测数字，务必带完整口径提取（包含基线 → 提升后数值、数据集规模、裁判模型或限制条件，严禁把波动区间误读成提升前后）；若仓库没有评测数字，返回空数组 `[]`。',
        '5. `notImplementedBoundaries` 务必显式写出该仓库代码里【明确没有】的东西（例如：未接入某商业 API/框架、无线上真实大流量指标、评测集规模偏小或仅单机演示等），用于防止后续写简历时越界编造。',
        '请只返回一个严格合法的 JSON 对象：',
        '{',
        '  "projectPurpose": "1-2 句基于真实代码的项目核心功能与目标用户定位",',
        '  "verifiedTechStack": ["真实存在的具体技术组件名1", "组件2"],',
        '  "coreModules": [',
        '    {',
        '      "module": "真实子系统/模块名称",',
        '      "files": ["对应源码路径1", "路径2"],',
        '      "actualImplementation": "60-130 字：代码里真实如何实现、核心类/算法逻辑、关键权衡或降级机制"',
        '    }',
        '  ],',
        '  "engineeringHighlights": ["3-5 条源码中真实可考证的工程亮点、容错降级、多引擎适配或评测脚本事实"],',
        '  "verifiedMetrics": ["可选：带完整口径的真实评测指标（例如：Hybrid + bge-reranker-base Precision@1 76.9%→89.2%，Recall@3 90.0%→97.7%，65 条检索评测集）；无则返回空数组"],',
        '  "notImplementedBoundaries": ["2-4 条代码中明确不存在的能力/框架/线上数据边界，防止后续脑补"],',
        '  "evidenceSummary": "120-200 字精炼中文代码事实摘要，概括该仓库真实架构与核心模块供人工快速核对"',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        params.userHint?.trim()
          ? `用户补充关注重点（仅在源码中确实存在对应模块时重点核查，切勿凭空迎合）：${params.userHint.trim()}`
          : '',
        params.githubContext.promptBlock,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    isRawGithubCodebaseAudit,
    'GitHub 源码事实深度审计',
    { temperature: 0.1, signal: params.signal },
  );

  const coreModules = Array.isArray(parsed.coreModules)
    ? parsed.coreModules
        .filter(isRecord)
        .map((item) => ({
          module: asString(item.module),
          files: asStringArray(item.files).slice(0, 6),
          actualImplementation: asString(item.actualImplementation),
        }))
        .filter((m) => m.module && m.actualImplementation)
        .slice(0, 6)
    : [];

  return {
    projectPurpose: asString(parsed.projectPurpose),
    verifiedTechStack: asStringArray(parsed.verifiedTechStack).slice(0, 16),
    coreModules,
    engineeringHighlights: asStringArray(parsed.engineeringHighlights).slice(0, 6),
    verifiedMetrics: asStringArray(parsed.verifiedMetrics).slice(0, 6),
    notImplementedBoundaries: asStringArray(parsed.notImplementedBoundaries).slice(0, 5),
    evidenceSummary: asString(parsed.evidenceSummary),
  };
}

const VISIKY_PROJECT_STYLE_RULES = [
  '【大厂真人风项目写法（极简两段式：项目描述 + 主要工作，务必严格遵守）】',
  '目标观感：像一线大厂资深工程师自己亲手写出来的简历——视角往上一层抽象，松弛、克制、句句人话、一眼扫清你扛起了什么事，绝不写成压缩版代码设计文档！',
  '1. 【结构极简为两段】简历正文只由 `background`（项目描述）和 `architecture` + `challenges`（主要工作）构成：',
  '   - `background`（项目描述，45-80 字）：1-2 句平实大方的话讲清这是什么产品/系统、服务谁、解决什么核心问题，可用一句行业熟知产品类比让人 3 秒看懂；不要自贬成“原型/Demo/小工具”（除非用户明确强调）。',
  '   - `architecture`（主要工作总领，15-35 字，可选）：用自然中文 1 句话定调你的主责版图（如“在该项目中主要负责告警诊断编排、执行安全治理与效果评测体系建设”），避免“Python 模型与算法侧”这类生硬拼接词；若不需要总领可留空字符串 ""。',
  '   - `challenges`（主要工作核心分条，严格 3 条，精炼版 2-3 条，每条 45-75 字，不要自带“1.”编号前缀）：',
  '     · 【一条只讲一件事】例如：第 1 条写从 0 到 1 搭建核心主链路与关键能力；第 2 条写攻克具体顽疾与稳定性/安全/体验/成本治理；第 3 条写评测闭环、能力沉淀或业务落地。严禁把 4-5 个零散机制硬塞进同一条！',
  '     · 【每条最多自然带 1-2 个主流框架/组件名】（如 LangGraph、Alertmanager、Qdrant、BM25、BGE-M3、LightGBM、FastAPI、vLLM），让面试官既觉得是真人手写、又能顺着钩子深挖。',
  '   - `outcomes`：必须返回空数组 `[]`（真实落地结果、对比变化或已有规模自然融进主要工作分条里，不单独拆“量化成果”段落）。',
  '2. 【严格禁用代码变量名、生造压缩黑话与填空尾巴】',
  '   - 严禁把底层变量/数据结构名倒进简历正文（禁止出现 TypedDict、State、Checkpointer、Reducer、plan_hash、Pydantic、Observation、Schema、Payload、唯一账本、字段级回注 等细节——这些全部留在演进蓝图里留待面试官追问时再讲！）。',
  '   - 严禁电报体压缩黑话与生硬措辞（禁止出现“中断续跑”“外置”“限次回注”“不盲重试”“步数触顶转只读”“有界规划”“须验证恢复”“值班人”“v0/v1/v2”“倒逼”等非人类自然表达）。',
  '   - 严禁在正文里出现 `[待核实]` 填空尾巴（如“成功率与 Token 预算为[待核实]”）；没给数字就不强写数字句，把需要核对的数据口径统一放入 `metricsToVerify`。',
].join('\n');

const VISIKY_PROJECT_CONTRAST_EXAMPLE = [
  '大厂真人风写法对照（务必对齐【理想正例】，彻底杜绝以下 2 类反例）：',
  '- 反例 1（压缩代码设计文档腔 + 黑话堆砌 + [待核实] 尾巴 — 极差！）：',
  '  · 项目描述：面向 Kubernetes 告警的安全自愈原型，接收 Alertmanager 事件……',
  '  · 主要工作：主要负责 Python 模型与算法侧的状态编排和轨迹评测设计。1. 设计 LangGraph 显式状态图，用 TypedDict State 保存证据引用，执行前通过 Checkpointer 中断续跑…… 2. 证据原文外置、State 只留引用；工具参数经 Pydantic 校验并限次回注错误，写操作绑定 plan_hash 和唯一账本，不盲重试，步数触顶转只读。 3. 基于自然结案回放对比有界规划，成功须验证恢复且观察窗内不复发，成功率与 Token 预算为[待核实]。',
  '- 反例 2（空泛敷衍、看不出任何技术抓手 — 极差！）：',
  '  · 项目描述：公司内部运维问答系统。主要工作：1. 负责后端开发与日常维护 2. 参与系统优化，提升了性能 3. 配合团队完成上线，取得良好效果。',
  '- 理想正例（高一层抽象 + 大厂真人克制口吻 + 一条只讲一件事 + 零代码变量堆砌与零 [待核实] 尾巴）：',
  '  · background（项目描述）：面向 Kubernetes 线上告警的智能排障与安全自愈系统，接入 Alertmanager 告警事件，为值班工程师提供根因定位、可审批修复方案与恢复验证，定位类似带人工把关的智能运维值班助手。',
  '  · architecture（主要工作总领）：在该项目中主要负责告警诊断编排、执行安全治理与效果评测体系建设',
  '  · challenges（主要工作分条，自动编号为 1. / 2. / 3.）：',
  '    - 独立负责告警诊断与自愈链路从 0 到 1 搭建，基于 LangGraph 将故障排查、方案审批与恢复验证拆解为可控状态流，变更前支持人工审批把关，缺少手册依据或越权操作自动转人工处理',
  '    - 攻克大模型在运维场景下误操作与长上下文顽疾，收敛模型决策边界并引入参数校验与防重复执行机制，异常超限时自动降级为只读排查，保障线上操作安全可控',
  '    - 结合历史告警与预发故障回放建立离线评测闭环，系统对比规则手册、自由规划与受控编排方案的排障效果与调用成本，支撑核心链路持续迭代落地',
  '  · outcomes：[]',
  '  · techStack（仅作后台编辑与面试备考标签，导出简历不单列）：["Python", "LangGraph", "Kubernetes", "Alertmanager", "FastAPI", "Redis"]',
].join('\n');

const MODULAR_PROJECT_STYLE_RULES = [
  '【硬核模块风项目写法（项目概述 + 分技术模块要点，借鉴 Adaptive-RAG 工程简历范式，务必严格遵守）】',
  '目标观感：面向 AI / 算法 / RAG / Agent 主力项目的高信息密度简历写法——先用 1 句话定调项目定位，再按真实子系统拆出 4-6 个加粗模块条目，每条严格遵守「动作 + 具体算法/模型/参数阈值 + 可量化对比或带口径结果」，让面试官 5 秒扫清全链路技术深度且每条都经得起逐行源码追问！',
  '1. 【固定两段式结构】',
  '   - `background`（项目概述，1 句 45-85 字）：严格采用「针对传统方案的痛点 A 与痛点 B，设计并实现了基于 XXX 的 YYY 系统」的紧凑句式，直击业务场景与核心问题；**严禁出现“类似……助手”等类比句**！',
  '   - `architecture`：必须返回空字符串 `""`（全部技术方案按模块拆进 `challenges`，**严禁写“主要负责……”总领段**）。',
  '   - `challenges`（核心技术模块分条，标准版 4-6 条、精炼版 3-4 条，每条 65-115 字）：',
  '     · 每条必须以 **`模块名：`** 开头（严禁带 `-`、`1.` 或 `**` 符号，渲染层会自动加粗模块名），例如：`架构设计：`、`状态机与事件编排：`、`时序异常检测与告警收敛：`、`知识图谱与根因推理：`、`检索优化：`、`上下文压缩与记忆管理：`、`分级自愈与安全护栏：`、`变更风险评分与审批审计：`；',
  '     · 若输入材料（如源码审计事实卡）列出了 4-6 个真实核心模块，请**直接一一对应拆条**，不要把多个硬核模块合并压扁成 3 句泛化话；',
  '     · 每条内部遵循 **「动词动作 + 具体算法/模型/数据结构/参数或规则策略 + 前后量化对比与口径（或明确的工程防错/回放验证结果）」**。',
  '   - `outcomes`：必须返回空数组 `[]`（量化结果与验证口径直接融入对应技术模块条目末尾，不再单独拆「量化成果」段落）。',
  '2. 【严禁把具体算法与机制稀释成空话（最高优先级）】',
  '   - 凡源码审计、蓝图或原文中已经核实的具体算法名、统计方法、数据结构、规则维度与组件名（例如 `3-Sigma`、`EWMA`、`孤立森林投票集成`、`MD5 指纹去重`、`图 BFS + 贝叶斯根因推理`、`Playbook 分级自愈 + 熔断护栏`、`五因子风险加权评分`、`自研 Orchestrator 状态机 + EventBus`、`BM25 + RRF + bge-reranker-base`、`128k 预算 50%~70% / >85% 三层压缩`），**必须原汁原味写进对应的 `模块名：` 条目里**！绝不允许把它们稀释成“多维评分”“串联四个环节”“引入集成方法”等丢失硬核含金量的概括句。',
  '3. 【三条硬核真实性底线（绝对不可突破）】',
  '   - 【底线一：数字必须带口径，无实测时不造假】有实测数据时写清基线 → 提升后数值与条件（如 `Precision@1 由 76.9% 提升至 89.2%（65 条评测集）`、`同模型裁判`、`含规则覆盖层`），严禁写“大幅提升”或无口径百分比，更严禁把波动区间误写成提升幅度；若项目/仓库本身不含真实线上大流量或公开评测百分比，以具体算法参数、防错/熔断阈值、本地故障回放或单测覆盖作为收尾论据，绝不编造虚假线上百分比。',
  '   - 【底线二：模型名/方法名 100% 与代码或真实方案一致】绝不张冠李戴（例如实际用本地 `bge-reranker-base` 绝不能写成 `Cohere`；实际用自研 Orchestrator / EventBus 绝不能写成 LangGraph）。',
  '   - 【底线三：只写核心技术与算法落地逻辑，不写安装部署流水账】。',
].join('\n');

const MODULAR_PROJECT_CONTRAST_EXAMPLE = [
  '硬核模块风写法对照（务必对齐【理想正例】，彻底杜绝以下 2 类反例）：',
  '- 反例 1（空话连篇、数字无口径、模型名张冠李戴 — 极差！）：',
  '  · 项目概述：开发了一个大模型智能客服系统，效果显著。',
  '  · 架构设计：负责系统开发与优化，接入了大模型和向量库，大幅提升了回复准确率。',
  '  · 检索优化：做了混合检索并调用 Cohere 重排序（实际代码是本地 bge-reranker），准确率达到 99.9%。',
  '- 反例 2（把硬核算法稀释成泛化大厂真人腔、只写 3 条且无模块前缀 — 不符合模块风！）：',
  '  · 项目概述：面向微服务告警处置的开源智能运维系统，类似带安全把关的智能排障助手。',
  '  · 主要负责故障诊断算法、状态机编排与自愈安全治理。1. 用自研状态机串联四个环节… 2. 引入孤立森林收敛信号并做贝叶斯排序… 3. 建立多维风险评分与审批机制…（把 3-Sigma/EWMA/MD5/图BFS/Playbook/五因子评分/EventBus 全扔掉了！）',
  '- 理想正例（1 句痛点式项目概述 + 4-6 个加粗技术模块 + 原汁原味算法/阈值 + 带口径结果或真实边界）：',
  '  · background（项目概述）：针对传统 FAQ 客服长尾问题命中率低、人工介入成本高，以及常规 RAG 多跳推理弱、幻觉率高的痛点，设计并实现了基于 Adaptive-RAG 的多智能体电商客服系统。',
  '  · architecture：""',
  '  · challenges（渲染时自动加粗模块名）：',
  '    - 架构设计：基于 LangGraph 搭建状态机、规划器与执行器，统一接入业务工具层并实现流式输出与指数退避重试；构建复杂度路由按意图分流 Direct / Single / Multi / Agent 四条路径，在 100 条测试集上（含歧义覆盖层）意图识别准确率达 97%。',
  '    - 检索优化：实现 BM25 与本地 bge-small-zh-v1.5 混合检索并通过 RRF 融合，接入本地 Cross-Encoder（bge-reranker-base）精排，在 65 条评测集 / 39 篇文档上将 Precision@1 由 76.9% 提升至 89.2%，Recall@3 由 90.0% 提升至 97.7%。',
  '    - 上下文压缩与记忆管理：开发 128k Token 预算管理（滑动窗口 + 动态摘要）与三层压缩流水线，在上下文利用率达 50%~70% 时自动收紧工具输出体积，超过 85% 时触发全量压缩，避免长会话上下文膨胀。',
  '    - 工具权限与兜底护栏：为退款、取消订单等写操作在服务端设计待确认动作、确认令牌与幂等指纹防止越权执行；结合 Self-RAG 自纠错与忠实度校验，在同模型裁判评测集上将无检索基线 20% 的幻觉率压降至 4% 以下。',
  '  · outcomes：[]',
  '  · techStack（后台编辑与面试备考标签，导出简历不单列）：["Python", "LangGraph", "BM25", "bge-small-zh-v1.5", "bge-reranker-base", "FastAPI", "Redis"]',
].join('\n');

const BLUEPRINT_SOLUTION_GRANULARITY_RULES = [
  '【方案粒度硬边界（核心实施方案视角，务必严格遵守）】',
  '1. 定位为「技术解决方案 / 核心实施方案」，面向技术评审与资深面试官，只聚焦真正决定效果与技术深度的逻辑层：',
  '   - 数据处理与样本/特征/知识加工（清洗、切分/解析、正负样本与银标构造、特征工程、防穿越/去偏策略）；',
  '   - 核心算法、模型选型、训练与调优（建模范式对比、损失/打分/融合/重排逻辑、微调或训练策略、超参与阈值权衡）；',
  '   - Agent / RAG 核心架构与控制流设计（检索与重排链路、路由与状态编排、上下文与记忆管理、工具边界与安全护栏、降级兜底逻辑）；',
  '   - 方案演进取舍与离线/回放评测归因口径。',
  '2. 【明确省略低价值工程操作细节】严禁在任何字段（包括 keySteps 与 reproducibleGuideMarkdown）中写入：环境安装（pip/conda/npm/依赖安装）、Docker/K8s/服务器部署、服务启动命令、端口/环境变量配置、API 路由脚手架、逐字段 JSON/DDL 建表样例、日志运维接入或本地调试排错步骤！',
].join('\n');

const PLAUSIBILITY_AND_STORY_RULES = [
  '真实前提、单主线故事与可复现硬红线（必须严格遵守）：',
  '1. 【杜绝假大空数据/标注前提】严禁凭空假设“天然拥有大规模专家精标样本”或“完美黄金数据集”。凡涉及预测/分类/排序/微调/RL/评测，必须先讲清现实可落地的样本与标签来源（如：业务自然闭环结果如违约/流失/变更确认/巡检结案/用户点击日志、等待窗稳定正常区间负例、规则冷启动，或仅对高不确定性边界样本做少量专家抽检校准），并明确规避右删失、标注延迟与特征穿越。',
  '2. 【单主线聚焦，拒绝两套系统硬拼】一个项目只围绕 1 条清晰、真实、自洽的核心业务主线展开（例如：要么聚焦时序/表格预测建模，要么聚焦文档检索与 Agent 编排；若确实存在辅助模块，只作为自然衔接点轻描淡写，绝不为了凑 JD 或已挂载知识库把两套毫不相干的系统各占一半硬揉在一起）。',
  '3. 【自然人话讲故事，禁止电报体和机械词】简历正文必须先说清“这是什么业务系统、服务谁、输入什么解决什么问题”，再用通顺自然的中文工程叙事把「起点基线 → 遇到什么具体卡点 → 为什么这样拆解落地 → 放量时怎么兜底」层层讲顺。严禁在简历正文里写 `v0`/`v1`/`v2`、`倒逼`、`仅作参考` 等机器腔，也严禁用一长串分号堆叠电报体缩写！',
  '4. 【收敛 [待核实] 位置】`[待核实]` 只允许出现在缺失的具体量化数字或业务规模处（整个项目正文控制在 2-4 处），严禁贴在职责、架构方案、技术选型或每句话末尾；所有需要候选人面试前核对的口径、角色边界与指标集中写入 `metricsToVerify`。',
].join('\n');

function isRawProjectBlueprint(val: unknown): val is Record<string, unknown> {
  return (
    isRecord(val) &&
    typeof val.storyArc === 'string' &&
    isRecord(val.dataGrounding) &&
    Array.isArray(val.evolutionStages) &&
    val.evolutionStages.length > 0 &&
    isRecord(val.reproducibility)
  );
}

function normalizeProjectBlueprint(
  raw: Record<string, unknown>,
  evidenceMode?: ProjectEvidenceMode,
): ProjectBlueprint {
  const rawData = isRecord(raw.dataGrounding) ? raw.dataGrounding : {};
  const rawRepro = isRecord(raw.reproducibility) ? raw.reproducibility : {};

  const evolutionStages: BlueprintEvolutionStage[] = Array.isArray(raw.evolutionStages)
    ? raw.evolutionStages
        .filter(isRecord)
        .map((item, idx) => ({
          stage: asString(item.stage, `阶段 v${idx}`),
          triggerBottleneck: asString(item.triggerBottleneck),
          solutionDesign: asString(item.solutionDesign),
          tradeoffAndGuardrail: asString(item.tradeoffAndGuardrail),
        }))
        .filter((s) => s.solutionDesign || s.triggerBottleneck)
        .slice(0, 4)
    : [];

  const sanityChecks: BlueprintSanityCheck[] = Array.isArray(raw.sanityChecks)
    ? raw.sanityChecks
        .filter(isRecord)
        .map((item) => ({
          assumption: asString(item.assumption),
          realityRisk: asString(item.realityRisk),
          mitigation: asString(item.mitigation),
        }))
        .filter((s) => s.assumption && (s.realityRisk || s.mitigation))
        .slice(0, 4)
    : [];

  return {
    storyArc: asString(raw.storyArc),
    problemAndConstraints: asString(raw.problemAndConstraints),
    dataGrounding: {
      rawDataSources: asStringArray(rawData.rawDataSources).slice(0, 5),
      labelOrEvalStrategy: asString(rawData.labelOrEvalStrategy),
      coldStartPath: asString(rawData.coldStartPath),
    },
    evolutionStages,
    reproducibility: {
      inputOutputContract: asString(rawRepro.inputOutputContract),
      keySteps: asStringArray(rawRepro.keySteps).slice(0, 7),
      verificationProtocol: asString(rawRepro.verificationProtocol),
    },
    sanityChecks,
    ...(asString(raw.reproducibleGuideMarkdown)
      ? { reproducibleGuideMarkdown: asString(raw.reproducibleGuideMarkdown) }
      : {}),
    ...(evidenceMode ? { evidenceMode } : {}),
    generatedAt: new Date().toISOString(),
  };
}

export function formatBlueprintForVisikyPrompt(blueprint: ProjectBlueprint): string {
  const lines: string[] = [
    '=== 项目技术实施方案高层摘要（仅用于对齐业务主线与真实前提；底层算法逻辑、数据处理与实施方案详述已保存在技术方案手册供面试追问，写简历正文时请务必往上提一层抽象，绝不要把微观实现细节压缩堆进简历！） ===',
    `【核心主线】${blueprint.storyArc}`,
    blueprint.problemAndConstraints ? `【业务场景与约束】${blueprint.problemAndConstraints}` : '',
    ...(blueprint.evolutionStages.length > 0
      ? [
          '【阶段主旨（仅作抽象参考，请改写为自然人话）】',
          ...blueprint.evolutionStages.map(
            (s, i) => `- 阶段 ${i + 1}（${s.stage}）：解决「${s.triggerBottleneck || '核心痛点'}」`,
          ),
        ]
      : []),
  ];
  return lines.filter(Boolean).join('\n');
}

export function formatBlueprintForPrompt(blueprint: ProjectBlueprint): string {
  const lines: string[] = [
    '=== 项目技术实施方案蓝图（严格以此为叙事主线与技术底座，禁止偏离或编造方案外未出现的组件） ===',
    ...(blueprint.evidenceMode === 'growth_comparison'
      ? [
          '【叙事证据策略】无大数字 · 解题对比与成长导向（侧重常规/别人做法局限对比、1-2 个最值得深挖的技术细节钩子与实施前后可验证工程变化，不强凑虚假 KPI 百分比）',
        ]
      : []),
    `【讲故事主线】${blueprint.storyArc}`,
    blueprint.problemAndConstraints ? `【业务现场与硬约束】${blueprint.problemAndConstraints}` : '',
    '【真实数据与冷启动落地】',
    blueprint.dataGrounding.rawDataSources.length > 0
      ? `- 原始数据来源：${blueprint.dataGrounding.rawDataSources.join('；')}`
      : '',
    blueprint.dataGrounding.labelOrEvalStrategy
      ? `- 标签/真值与评测策略：${blueprint.dataGrounding.labelOrEvalStrategy}`
      : '',
    blueprint.dataGrounding.coldStartPath
      ? `- Day-1 冷启动路径：${blueprint.dataGrounding.coldStartPath}`
      : '',
  ];

  if (blueprint.evolutionStages.length > 0) {
    lines.push('【v0 → v1 → v2 因果演进链】');
    for (const stage of blueprint.evolutionStages) {
      lines.push(`- ${stage.stage}`);
      if (stage.triggerBottleneck) lines.push(`  · 触发瓶颈：${stage.triggerBottleneck}`);
      if (stage.solutionDesign) lines.push(`  · 核心技术方案：${stage.solutionDesign}`);
      if (stage.tradeoffAndGuardrail) lines.push(`  · 权衡与兜底：${stage.tradeoffAndGuardrail}`);
    }
  }

  lines.push('【核心数据流与技术实施链路】');
  if (blueprint.reproducibility.inputOutputContract) {
    lines.push(`- 核心数据流定义：${blueprint.reproducibility.inputOutputContract}`);
  }
  if (blueprint.reproducibility.keySteps.length > 0) {
    lines.push(
      `- 核心技术实施链路：\n${blueprint.reproducibility.keySteps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`,
    );
  }
  if (blueprint.reproducibility.verificationProtocol) {
    lines.push(`- 验证与归因协议：${blueprint.reproducibility.verificationProtocol}`);
  }

  if (blueprint.sanityChecks.length > 0) {
    lines.push('【红队前提自审（已排雷点）】');
    for (const check of blueprint.sanityChecks) {
      lines.push(`- 前提「${check.assumption}」：风险=${check.realityRisk}；破解=${check.mitigation}`);
    }
  }

  return lines.filter(Boolean).join('\n');
}

export async function generateProjectBlueprintWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    evidenceMode?: ProjectEvidenceMode;
    githubContext?: GithubProjectContext | null;
    githubAudit?: GithubCodebaseAudit | null;
    skillContext?: FrameworkSkillContextInput;
    signal?: AbortSignal;
  },
): Promise<ProjectBlueprint> {
  const evidenceMode: ProjectEvidenceMode = params.evidenceMode ?? 'metrics';
  const isGrowthMode = evidenceMode === 'growth_comparison';
  const githubContext = params.githubContext ?? null;
  const githubAudit = params.githubAudit ?? null;
  const persistedGithub = !githubAudit ? (params.project.githubAnalysis ?? null) : null;
  const hasGithubGrounding = Boolean(githubContext || githubAudit || persistedGithub);
  const isNameOnly =
    !githubContext && params.project.source === 'added_by_name' && !params.project.originalText.trim();
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, params.project);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    params.project,
  );

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名在一线互联网与 AI 团队带过多个生产系统的 Principal 架构师兼严苛的技术评审官。',
        '你的任务不是直接写一段简历，也不是写流水账式的部署操作手册，而是先为候选人的这个项目构思一份「像讲故事一样层层递进、前提完全经得起推敲、聚焦核心算法/数据处理/模型训练调优/Agent 与 RAG 设计逻辑」的技术解决方案与实施方案蓝图（Project Solution Blueprint）。',
        buildTrackGuardrails(params.track),
        '',
        BLUEPRINT_SOLUTION_GRANULARITY_RULES,
        '',
        PLAUSIBILITY_AND_STORY_RULES,
        ...(isGrowthMode ? ['', GROWTH_COMPARISON_RULES] : []),
        ...(hasGithubGrounding ? ['', GITHUB_REPO_GROUNDING_RULES] : []),
        '',
        ...(hasGithubGrounding
          ? []
          : [depthGuidance.promptBlock, ...(skillPromptBlock ? ['', skillPromptBlock] : [])]),
        '',
        hasGithubGrounding
          ? '当前场景（GitHub 真实仓库源码深度解析）：系统已完整读取该仓库的目录树、依赖清单与核心源码，并先完成了一份无 JD 偏置的「已核实源码事实卡」。请你 100% 严格基于源码事实卡与真实代码模块，提炼出一份经得起面试官深挖的项目技术实施方案（聚焦核心算法、数据处理、模型或 Agent/RAG 设计逻辑，省略环境安装、依赖配置、服务启动与部署调试）；绝不允许为了迎合目标 JD 往方案里塞入仓库没用到的外部框架（如 LangGraph 等）！'
          : isNameOnly
            ? '当前场景：用户仅提供了项目名称与少量线索。你必须主动替候选人把关现实可行性——绝不默认“拥有大规模专家标注/现成高质量训练集/无限算力”，而是从真实世界最苛刻的冷启动约束出发，聚焦 1 条清晰连贯的核心主线（绝不把两套无关系统硬揉进一个项目），设计一份方案粒度精准、省去安装部署与调试杂项、把数据处理、核心算法/模型训练调优或 Agent/RAG 架构逻辑讲透的技术实施方案。'
            : '当前场景：用户提供了原简历项目文本。严格以原文本事实为锚点，不篡改已有真实经历与数字，帮其补全背后的因果演进链、真实数据/标签来源逻辑与核心技术实施方案详述（省略安装部署与调试细节），并把原表述中可能被面试官质疑的前提漏洞在 sanityChecks 里显式排雷。',
        '',
        '请只返回一个严格合法的 JSON 对象，结构如下：',
        '{',
        isGrowthMode
          ? '  "storyArc": "120-200 字的通顺人话讲故事主线：先交代业务现场与无大流量/无现成指标的硬约束 -> 别人/常规做法或初版是怎么做的、在什么具体场景下失灵 -> 我改用什么方案切入（点出 1-2 个最自豪的技术细节钩子） -> 实施前后能客观验证到什么工程变化与个人成长（提供论据、不自夸、禁止电报体）",'
          : '  "storyArc": "120-200 字的通顺人话讲故事主线：先交代这是什么业务系统与现场约束 -> 为什么先从务实基线起步 -> 实际运行中暴露了什么痛点 -> 如何构造真实数据/核心机制逐步破局 -> 最终线上怎么兜底收敛（禁止电报体，读起来要像给同行讲一个完整的真实项目故事）",',
        '  "problemAndConstraints": "80-160 字：真实业务痛点、输入输出对象、线上硬约束（无大规模专家标注/标注延迟/权限只读/P95 延迟/成本预算/样本偏置等）与个人职责边界",',
        '  "dataGrounding": {',
        '    "rawDataSources": ["2-4 条真实可获取的原始数据源（如业务库快照、历史工单表、变更/巡检日志、非结构化文档等）"],',
        '    "labelOrEvalStrategy": "100-180 字：明确说明训练标签或评测真值如何低成本获取（自然回流/隐式反馈/观察期与表现期/等待窗稳定负例/规则银标/少量边界样本抽检），严禁空口假设大规模专家精标，并说明如何防止样本泄露、右删失或偏置",',
        '    "coldStartPath": "70-130 字：Day-1 样本极少或零标注时怎么先上线跑通并形成数据飞轮"',
        '  },',
        '  "evolutionStages": [',
        '    {',
        isGrowthMode
          ? '      "stage": "第一阶段：常规做法 / 初始基线（写清别人通常怎么做）",'
          : '      "stage": "第一阶段：冷启动基线（写清核心做法名称）",',
        '      "triggerBottleneck": "为什么要先做这个最简版本（冷启动/零标注/验证业务闭环约束）",',
        '      "solutionDesign": "90-150 字：聚焦该阶段的核心技术方案设计（数据处理、基线算法/模型/规则或基础 RAG/Agent 逻辑，省略安装部署细节）",',
        isGrowthMode
          ? '      "tradeoffAndGuardrail": "50-90 字：该常规做法在具体场景下暴露出的明显局限与踩坑证据（为下一阶段对比做铺垫）"'
          : '      "tradeoffAndGuardrail": "50-90 字：该阶段的明显局限、兜底边界以及暴露出的下一阶段瓶颈"',
        '    },',
        '    {',
        isGrowthMode
          ? '      "stage": "第二阶段：核心破局方案（我的改动与最自豪的技术细节）",'
          : '      "stage": "第二阶段：核心瓶颈破局（写清引入的新机制）",',
        '      "triggerBottleneck": "第一阶段暴露的哪类具体 Badcase / 误杀 / 召回缺失 / 特征瓶颈促成了这一步升级",',
        '      "solutionDesign": "90-150 字：聚焦核心数据加工、特征工程、模型训练/调优、检索重排或 Agent 编排控制流改造逻辑",',
        isGrowthMode
          ? '      "tradeoffAndGuardrail": "50-90 字：对比常规方案具体好在哪里、付出了什么代价/权衡，以及最值得面试追问的技术钩子"'
          : '      "tradeoffAndGuardrail": "50-90 字：为什么选它而非替代方案，以及成本/延迟/偏差权衡"',
        '    },',
        '    {',
        isGrowthMode
          ? '      "stage": "第三阶段：实施前后对比验证与能力沉淀",'
          : '      "stage": "第三阶段：效果调优、评测闭环与边界兜底",',
        '      "triggerBottleneck": "第二阶段放量或长尾场景下暴露的新矛盾（延迟/成本/漂移/幻觉/特征一致性/缺乏回归验证）",',
        '      "solutionDesign": "90-150 字：聚焦策略调优、上下文/推理优化、离线回放评测与异常降级熔断逻辑（不写运维部署细节）",',
        isGrowthMode
          ? '      "tradeoffAndGuardrail": "50-90 字：不靠编造大数字，如何客观验证实施前后差异（消除的故障类/回放对比/团队复用边界）"'
          : '      "tradeoffAndGuardrail": "50-90 字：核心监控指标、拒答/降级阈值与已知边界"',
        '    }',
        '  ],',
        '  "reproducibility": {',
        '    "inputOutputContract": "80-150 字：核心技术链路的数据流与输入输出定义（业务输入形态 -> 关键数据加工/算法推理/检索或编排模块 -> 决策输出与约束边界；严禁写接口 URL 或逐字段 JSON 样例）",',
        '    "keySteps": ["4-6 条核心技术实施链路（按数据处理与样本/特征构造 -> 基线设计 -> 核心算法/模型训练调优或 RAG/Agent 核心逻辑 -> 离线评测与降级策略的逻辑顺序编写；严禁出现安装依赖、配置环境、启动服务、部署或联调调试步骤）"],',
        isGrowthMode
          ? '    "verificationProtocol": "70-130 字：在没有大流量 A/B 指标的前提下，如何用离线回放评测集、Badcase 切片对照与实施前后效果/故障对比来客观证明本方案优于常规做法"'
          : '    "verificationProtocol": "70-130 字：如何验证每一版真的比上一版好（跨期 OOT / 离线黄金集 / Badcase 切片 / 影子评估与灰度 A/B 口径）"',
        '  },',
        '  "sanityChecks": [',
        '    {',
        '      "assumption": "行家/面试官最可能质疑的 1 个隐含前提（如：样本标签从哪来？为什么不用更简单方案？线上线下特征如何对齐？）",',
        '      "realityRisk": "如果按粗糙做法，为什么在真实生产中会翻车",',
        '      "mitigation": "本方案是如何务实破解该风险的（若涉及候选人真实口径，注明需核实点）"',
        '    }',
        '  ],',
        isGrowthMode
          ? '  "reproducibleGuideMarkdown": "850-1500 字的技术实施方案详述（Markdown 格式，JSON 内用 \\n 换行，禁止未转义双引号；严格保持方案级粒度，省略所有环境安装、依赖配置、服务启动、部署运维、调试命令与逐字段 JSON 样例），按以下 4 个 ### 小节展开：### 1. 整体技术方案与核心数据流（用清晰逻辑梳理端到端输入、核心模块划分、数据流转与业务约束边界）\\n### 2. 常规方案局限 vs 本方案核心改动对比（用 Markdown 对比表讲清常规/原做法在算法、数据或 RAG/Agent 逻辑上的瓶颈，以及本方案最核心的 1-2 个设计改动与权衡）\\n### 3. 核心算法 / 数据处理 / 模型调优与 Agent·RAG 设计逻辑（按本项目实际方向展开核心数据加工与样本构造、特征/模型训练与调优、或 RAG 检索重排与 Agent 路由/状态编排/安全护栏逻辑，涉及公式或权重可用 LaTeX 或表格表达）\\n### 4. 实施前后效果验证与 Badcase 归因逻辑（不靠编造大流量 KPI，给出离线回放评测维度、分层 Badcase 切片排查路径与异常降级策略）"'
          : '  "reproducibleGuideMarkdown": "850-1500 字的技术实施方案详述（Markdown 格式，JSON 内用 \\n 换行，禁止未转义双引号；严格保持方案级粒度，省略所有环境安装、依赖配置、服务启动、部署运维、调试命令与逐字段 JSON 样例），按以下 4 个 ### 小节展开：### 1. 整体技术架构与核心数据流（讲清端到端模块划分、输入输出形态与关键控制流边界）\\n### 2. 数据处理、样本构造与特征/知识加工（用 Markdown 表格或规则讲清原始数据清洗、文档切分/解析、正负样本与银标定义、特征工程及防穿越/去偏设计）\\n### 3. 核心算法 / 模型训练调优 / RAG 与 Agent 逻辑设计（按本项目实际方向讲透核心算法、模型选型与训练调优策略、或 RAG 混合检索/重排融合公式、Agent 路由/状态编排/上下文与工具护栏设计，涉及打分/损失/权重可用 LaTeX 写清逻辑）\\n### 4. 离线评测体系、Badcase 归因与降级兜底（给出基线对比指标表、切片评测与 Badcase 定位逻辑以及模型/检索异常时的降级回退策略）"',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatResumeContext(params.resume),
        '',
        githubContext
          ? `（以下目标 JD 仅用于调整真实亮点的表达侧重点，严禁为迎合 JD 编造源码事实卡中未出现的框架、算法或指标！）\n${formatJdContext(params.jd)}`
          : formatJdContext(params.jd),
        '',
        `目标项目名称：${params.project.name}`,
        params.project.companyOrContext ? `所属公司/场景：${params.project.companyOrContext}` : '',
        params.project.role ? `担任角色：${params.project.role}` : '',
        params.project.period ? `时间段：${params.project.period}` : '',
        params.project.userHint
          ? `用户补充线索与现实约束（务必优先遵循）：${params.project.userHint}`
          : '',
        params.project.audit?.suggestedAngle ? `诊断建议切入点：${params.project.audit.suggestedAngle}` : '',
        ...(githubAudit ? ['', formatGithubAuditForPrompt(githubAudit), ''] : []),
        ...(persistedGithub ? ['', formatPersistedGithubAnalysisForPrompt(persistedGithub), ''] : []),
        githubContext
          ? githubContext.promptBlock
          : params.project.originalText.trim()
            ? `原简历项目文本：\n${params.project.originalText}`
            : isGrowthMode
              ? '（该项目仅提供项目名称，且无显赫大数字指标。请从真实业务与数据约束出发，聚焦核心算法、数据处理、模型调优或 Agent/RAG 设计逻辑，省略安装部署与调试细节，重点构思「常规做法局限 → 我的核心方案破局 → 实施前后对比验证」的技术实施方案。）'
              : '（该项目仅提供项目名称，请严格从真实冷启动约束出发，省略安装部署与调试细节，聚焦数据处理、核心算法/模型训练调优或 Agent/RAG 架构设计，构思一条逻辑闭环、经得起行家深挖的技术实施方案。）',
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    isRawProjectBlueprint,
    '项目技术实施方案构思',
    { temperature: 0.3, signal: params.signal },
  );

  return normalizeProjectBlueprint(parsed, evidenceMode);
}

function buildConcisenessRules(
  mode: ProjectConcisenessMode,
  evidenceMode: ProjectEvidenceMode = 'metrics',
  writingStyle: ProjectWritingStyle = 'structured',
): string[] {
  const isGrowthMode = evidenceMode === 'growth_comparison';
  if (writingStyle === 'visiky') {
    const isConcise = mode === 'concise';
    return [
      `篇幅与叙事约束（大厂真人风 · 项目描述 + 主要工作 · ${isConcise ? '精炼版 160-230 字' : '标准版 220-320 字'}）：像一线大厂资深工程师亲手写简历一样自然克制，视角往上一层抽象，只输出「项目描述」和「主要工作」，每条只讲 1 件完整的事，绝不把微观代码变量名、生造压缩黑话或 [待核实] 尾巴写进正文。`,
      '请只返回一个合法 JSON 对象：',
      '{',
      `  "background": "项目描述（${isConcise ? '35-60 字，1 句' : '45-80 字，1-2 句'}）：用平实大方的大白话讲清这是什么产品/系统、服务谁、核心功能是什么，可用一句熟知产品类比让人秒懂（不要自贬为原型，不要塞技术术语，不要贴 [待核实]）",`,
      '  "architecture": "主要工作总领句（可选，15-35 字，例如：在该项目中主要负责……编排、安全治理与效果评测建设；若不需要总领可直接填空字符串 \\"\\"）",',
      `  "challenges": ["主要工作分条，严格 ${isConcise ? '2-3' : '3'} 条，每条 ${isConcise ? '38-62' : '48-75'} 字（严禁自带 1./2. 序号前缀，渲染时会自动编号）：每条只讲 1 件实打实主导搭建、攻克顽疾、稳定性治理或评测落地的事，最多自然带 1-2 个主流组件名，严禁出现 TypedDict/State/Checkpointer/Pydantic/plan_hash 等代码变量名、压缩黑话或 [待核实] 尾巴"],`,
      '  "outcomes": [],',
      `  "techStack": ["${isConcise ? '4-6' : '4-7'} 项主线实际用到的具体工程组件名（仅供后台编辑与面试备考使用，导出简历不单列；严禁写 向量数据库/大模型/RAG 等大类统称）"],`,
      '  "metricsToVerify": ["面试前需要候选人核对的个人职责边界、真实规模或具体量化口径（只列在这里，绝不把 [待核实] 写进简历正文）"]',
      '}',
    ];
  }

  if (writingStyle === 'modular') {
    const isConcise = mode === 'concise';
    return [
      `篇幅与叙事约束（硬核模块风 · 项目概述 + 分模块加粗要点 · ${isConcise ? '精炼版 280-390 字，3-4 个模块' : '主力版 400-580 字，4-6 个模块'}）：高信息密度、按真实技术子系统一一拆分，每条严格遵循「模块名：动作 + 原汁原味具体算法/模型/参数阈值 + 带口径对比或工程防错/验证结果」，严禁稀释具体算法名。`,
      '请只返回一个合法 JSON 对象：',
      '{',
      '  "background": "项目概述（1 句 45-85 字）：针对传统方案的核心痛点，设计并实现了基于 XXX 的 YYY 系统（严禁写 类似……助手 类比）",',
      '  "architecture": "",',
      `  "challenges": ["严格 ${isConcise ? '3-4' : '4-6'} 条技术模块分条，每条 ${isConcise ? '60-90' : '65-115'} 字，必须以「模块名：」开头（严禁带 - 或 ** 或数字编号），完整保留源码/方案中已核实的具体算法名、数据结构、参数阈值与组件名，并以带口径前后对比结果或明确的防错/熔断/回放验证机制收尾（严禁模型名与源码不符、严禁无口径百分比或大幅提升）"],`,
      '  "outcomes": [],',
      `  "techStack": ["${isConcise ? '5-6' : '5-8'} 项具体工程组件/模型名（后台编辑与面试备考用，导出简历不单列；严禁写 向量数据库/大模型/RAG 等大类统称）"],`,
      '  "metricsToVerify": ["面试前需逐项核对的指标口径（数据集规模、基线数值、裁判模型或模型版本一致性清单）"]',
      '}',
    ];
  }

  if (mode === 'standard') {
    if (isGrowthMode) {
      return [
        '篇幅与叙事约束（无大数字 · 解题对比与成长 · 深度主力版）：建议总字数 320-440 字（讲清对比与细节时可自然舒展至约 480 字，绝不压成晦涩电报体）。只聚焦 1 条清晰主线，提供硬核论据、把结论留给面试官自己得出，绝不自夸，严禁硬凑虚假百分比或满屏 `[待核实]`。',
        '请只返回一个合法 JSON 对象：',
        '{',
        '  "background": "1-2 句通顺完整的话（50-85 字）：说清这是什么业务/工具场景、面对什么真实约束（如无现成评测集/无大流量指标/冷启动限制）以及个人独立或核心负责边界",',
        '  "architecture": "2-3 句自然连贯的对比叙事（130-190 字）：先点出常规/别人做法或原方案怎么做及其局限，再讲清你换用了什么底层方案、重点展开 1-2 个最值得面试深挖的技术细节（主动埋钩子），以及兜底与权衡取舍（拒绝分号堆砌和机械 `v0/v1 倒逼` 腔）",',
        '  "challenges": ["严格 2-3 条，每条 65-100 字，严格按「棘手问题 -> 别人/常规做法局限 -> 我的解法与优势 -> 实施前后客观对比」写透（不写空洞自夸，也不要在非数字处贴 [待核实]）"],',
        '  "outcomes": ["严格 2 条，每条 35-65 字，用【实施前后工程对比 / 消除的典型故障类别 / 沉淀的可复用组件或评测资产 / 团队采纳事实】证明方案价值与个人成长；禁止套用“提升 [待核实]”硬凑大数字（仅在文中确实提及具体未确认数字时才用 [待核实]，允许 0 处）"],',
        '  "techStack": ["5-8 项主线真正用到的具体工程组件名（如 Qdrant、BM25、BGE-M3、bge-reranker-v2-m3、LightGBM、FastAPI），严禁出现 向量数据库/大模型/RAG/Agent 等大类统称"],',
        '  "metricsToVerify": ["列出面试前候选人需确认的个人职责边界、团队复用范围或本地回放样本口径（无需强行补凑线上大数字）"]',
        '}',
      ];
    }

    return [
      '篇幅与叙事约束（深度主力版）：建议总字数 320-440 字（讲清完整因果故事时可自然舒展至约 480 字，绝不为了硬凑字数上限把正常句子压缩成晦涩的电报体！）。只聚焦 1 条清晰主线，用高级工程师亲手写简历的自然中文口吻层层递进，严禁出现 `v0`/`v1`/`v2`、`倒逼` 等机械词，严禁满屏贴 `[待核实]`。',
      '请只返回一个合法 JSON 对象：',
      '{',
      '  "background": "1-2 句通顺完整的话（50-85 字）：必须先说清这是什么业务系统、服务谁、解决什么痛点，再交代核心现实约束（如无大规模专家标注/冷启动/权限/延迟）与个人负责模块（不要在这句末尾贴 [待核实]）",',
      '  "architecture": "2-3 句自然连贯的递进叙事（130-190 字）：按时间与因果顺序把方案讲顺——初期如何以务实基线跑通，针对暴露的哪类具体瓶颈如何设计真实数据/标签或核心底层机制去破局，以及放量阶段如何保障一致性与异常兜底。句子完整好读，拒绝分号堆砌和无关系统硬拼（不要在非数字句末尾贴 [待核实]）",',
      '  "challenges": ["严格 2-3 条，每条 65-100 字，每条围绕主线里的 1 个真实难点写清：具体现象与踩坑根因 -> 我们如何一步步拆解并落地（让同行看了能理解怎么复现） -> 工程取舍与边界（不要在非数字处贴 [待核实]）"],',
      '  "outcomes": ["严格 2 条，每条 30-55 字，写成【相对基线的结果变化】句式，只在缺失具体数值的位置使用简短 [待核实]（如：跨期 OOT 验证 PR-AUC 较线性基线提升 [待核实]，高优误报率较纯规则下降 [待核实]），严禁写成监控/统计计划"],',
      '  "techStack": ["5-8 项主线真正用到的具体工程组件名（如 LightGBM、Spark、FastAPI、Redis、LangGraph、Qdrant），严禁出现 向量数据库/大模型/RAG/Agent 等大类统称，也不要列主线没用到的无关框架"],',
      '  "metricsToVerify": ["集中列出面试前需要候选人核实或按自身经历确认的职责边界、数据规模与量化口径（不放入简历正文）"]',
      '}',
    ];
  }

  if (isGrowthMode) {
    return [
      '篇幅与叙事约束（无大数字 · 解题对比与成长 · 精炼紧凑版）：全项正文控制在 210-290 字内，用自然人话讲透“痛点约束 → 常规做法局限 vs 我的方案亮点 → 实施前后对比与沉淀”，绝不自夸、绝不硬凑虚假百分比或满屏 `[待核实]`。',
      '请只返回一个合法 JSON 对象：',
      '{',
      '  "background": "严格 1 句完整的话（35-55 字），交代清场景约束与个人负责范围",',
      '  "architecture": "1-2 句流畅对比短句（75-115 字），写清常规做法局限、我的方案改动与最核心的 1 个技术细节及权衡",',
      '  "challenges": ["严格 2 条，每条 45-70 字，写清 痛点 -> 常规做法为何失灵 -> 我的解法与实施前后变化"],',
      '  "outcomes": ["严格 1-2 条，每条 30-50 字，写清实施前后客观对比、消除的问题类或团队复用沉淀，禁止强凑 [待核实] 百分比"],',
      '  "techStack": ["4-6 项主线实际用到的具体工程组件名，严禁写 向量数据库/大模型/RAG 等大类统称"],',
      '  "metricsToVerify": ["列出需核实的职责边界、复用范围或本地样本口径"]',
      '}',
    ];
  }

  return [
    '篇幅与叙事约束（精炼紧凑版）：全项正文控制在 210-290 字内，聚焦 1 条主线用通顺自然的人话写清“业务场景与约束 → 从基线演进的核心机制 → 关键破局与结果”，绝不退化成电报体缩写、机械 `v0/v1 倒逼` 腔或满屏 `[待核实]`。',
    '请只返回一个合法 JSON 对象：',
    '{',
    '  "background": "严格 1 句完整的话（35-55 字），交代清业务系统对象、现实约束与个人职责",',
    '  "architecture": "1-2 句流畅递进短句（75-115 字），写清从务实基线演进到核心底层机制的因果与权衡",',
    '  "challenges": ["严格 2 条，每条 45-70 字，写清 真实瓶颈根因 -> 可复现的底层机制改造与权衡"],',
    '  "outcomes": ["严格 1-2 条，每条 25-45 字，写清相对基线的变化结果，仅在缺失具体数字处标简短 [待核实]"],',
    '  "techStack": ["4-6 项主线实际用到的具体工程组件名，严禁写 向量数据库/大模型/RAG 等大类统称"],',
    '  "metricsToVerify": ["把需要候选人面试前核对的职责边界、样本口径与数字集中列在这里（不写入简历正文）"]',
    '}',
  ];
}

function stripLeadingListNumber(text: string): string {
  return text.replace(/^(?:\d+\s*[.、)）]|[(（]\d+[)）])\s*/, '').trim();
}

async function expandProjectWithLlmInternal(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    conciseness?: ProjectConcisenessMode;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
    githubContext?: GithubProjectContext | null;
    githubAudit?: GithubCodebaseAudit | null;
    skillContext?: FrameworkSkillContextInput;
    blueprint?: ProjectBlueprint | null;
    signal?: AbortSignal;
  },
): Promise<{ draft: ProjectStructuredDraft; suggestedName: string }> {
  const mode: ProjectConcisenessMode = params.conciseness ?? 'standard';
  const writingStyle: ProjectWritingStyle =
    params.writingStyle ?? params.project.optimizedDraft?.writingStyle ?? 'structured';
  const isVisikyStyle = writingStyle === 'visiky';
  const isModularStyle = writingStyle === 'modular';
  const githubContext = params.githubContext ?? null;
  const githubAudit = params.githubAudit ?? null;
  const persistedGithub = !githubAudit ? (params.project.githubAnalysis ?? null) : null;
  const hasGithubGrounding = Boolean(githubContext || githubAudit || persistedGithub);
  const isNameOnly =
    !githubContext && params.project.source === 'added_by_name' && !params.project.originalText.trim();
  const activeBlueprint = params.blueprint ?? params.project.blueprint ?? null;
  const evidenceMode: ProjectEvidenceMode =
    params.evidenceMode ?? activeBlueprint?.evidenceMode ?? 'metrics';
  const isGrowthMode = evidenceMode === 'growth_comparison';
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, params.project);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    params.project,
  );

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: isVisikyStyle
        ? [
            '你是一名在一线大厂带过核心产品与技术体系的资深工程师，正在用克制、松弛、自然的大厂真人风格打磨简历上的项目经历——视角往上一层抽象，说清产品定位、自己主导扛起了什么事、攻克了什么痛点以及带来了什么落地价值，绝不把微观代码实现细节压缩堆进简历。',
            buildVisikyTrackGuardrails(params.track),
            '',
            VISIKY_PROJECT_STYLE_RULES,
            ...(isGrowthMode
              ? [
                  '',
                  '无大数字补充原则：本项目不依赖显赫线上大数字，请通过「攻克了什么常规做法难解的顽疾、建立了什么可复用能力或离线对比验证闭环」客观呈现工程价值，点到为止、绝不自夸、绝不塞 `[待核实]` 尾巴。',
                ]
              : []),
            ...(hasGithubGrounding ? ['', GITHUB_REPO_GROUNDING_RULES] : []),
            '',
            VISIKY_PROJECT_CONTRAST_EXAMPLE,
            '',
            githubContext
              ? '当前场景（GitHub 真实仓库 → 大厂真人风简历）：请严格忠实于仓库真实技术栈与核心模块，往上提一层抽象写成自然克制的「项目描述 + 主要工作」，绝不堆砌源码文件名或微观变量名；同时在返回 JSON 中增加 `"suggestedName"`（10-24 字专业中文/双语简历项目名）。'
              : activeBlueprint
                ? '当前场景（基于技术实施方案蓝图 → 提炼大厂真人风简历）：方案里的底层算法细节、数据处理与核心实施逻辑已保存在技术方案手册里供面试深挖。请务必往上提一层抽象，把方案主线改写成 1-2 句平实「项目描述」+ 3 条干净利落的「主要工作」，每条只讲 1 件完整的事，绝不要把微观实现细节和 `[待核实]` 硬塞进简历正文！'
                : '当前场景（大厂真人风项目撰写/润色）：请确保数据与业务前提真实可信，站在核心负责人/骨干的视角，用自然通顺的短句写清项目定位与 3 条最有分量的主要工作，不自贬、不自夸、不堆黑话、不贴 `[待核实]` 尾巴。',
            ...buildConcisenessRules(mode, evidenceMode, 'visiky'),
            ...(githubContext
              ? ['补充字段：请在同一个 JSON 对象中增加 `"suggestedName": "专业简历项目名称（10-24字）"`。']
              : []),
          ].join('\n')
        : isModularStyle
          ? [
              '你是一名一线大厂资深 AI / 算法 / Agent 架构师兼技术面试官，擅长将复杂主力项目写成高信息密度的「项目概述 + 分技术模块要点」简历条目，确保每一个模型名、阈值和指标口径都经得起逐行源码追问。',
              buildTrackGuardrails(params.track),
              '',
              MODULAR_PROJECT_STYLE_RULES,
              ...(isGrowthMode ? ['', GROWTH_COMPARISON_RULES] : []),
              ...(hasGithubGrounding ? ['', GITHUB_REPO_GROUNDING_RULES] : []),
              '',
              ...(hasGithubGrounding
                ? []
                : [depthGuidance.promptBlock, ...(skillPromptBlock ? ['', skillPromptBlock] : [])]),
              '',
              MODULAR_PROJECT_CONTRAST_EXAMPLE,
              '',
              hasGithubGrounding
                ? `当前场景（GitHub 真实仓库 → 硬核模块风简历）：请严格以「已核实源码事实卡」和仓库实测评测报告为准，把其中的核心源码模块逐一拆成 4-6 个加粗模块条目，完整保留已核实的具体算法名、数据结构、规则维度与组件名，绝不稀释为空泛概括、绝不引入白名单外框架或编造虚假线上百分比${githubContext ? '；同时在返回 JSON 中增加 `"suggestedName"`（10-24 字专业中文/双语简历项目名）' : ''}。`
                : activeBlueprint
                  ? '当前场景（基于技术实施方案蓝图 → 提炼硬核模块风简历）：把实施方案拆解为「1 句项目概述 + 4-6 个按子系统划分的加粗模块条目」，每条落到「动作 + 具体技术/模型/参数阈值 + 带口径前后对比结果」，彻底告别空泛口号与无口径百分比。'
                  : '当前场景（硬核模块风项目撰写/深化）：确保数据前提真实可落地，按核心子系统拆分 4-6 个加粗模块要点，突出硬核技术抓手、参数阈值与带基线口径的结果变化。',
              ...buildConcisenessRules(mode, evidenceMode, 'modular'),
              ...(githubContext
                ? ['补充字段：请在同一个 JSON 对象中增加 `"suggestedName": "专业简历项目名称（10-24字）"`。']
                : []),
            ].join('\n')
          : [
            '你是一名一线大厂 AI/算法架构师兼资深技术面试官，擅长把一份扎实的技术实施方案与演进故事浓缩成逻辑严密、层层递进、经得起 3 轮深挖的高密度 A4 简历条目。',
            buildTrackGuardrails(params.track),
            '',
            PLAUSIBILITY_AND_STORY_RULES,
            ...(isGrowthMode ? ['', GROWTH_COMPARISON_RULES] : []),
            ...(githubContext ? ['', GITHUB_REPO_GROUNDING_RULES] : []),
            '',
            ...(githubContext
              ? []
              : [depthGuidance.promptBlock, ...(skillPromptBlock ? ['', skillPromptBlock] : [])]),
            '',
            isGrowthMode ? GROWTH_CONTRAST_EXAMPLE : DEPTH_CONTRAST_EXAMPLE,
            '',
            githubContext
              ? '当前场景（GitHub 真实仓库双层提炼）：系统已抓取该公开仓库的 README、依赖清单、目录树与核心源码并生成了技术实施方案蓝图。请把真实仓库的代码架构与核心设计取舍提炼成自然流畅、可直接放进简历的高真实度项目条目：绝不编造仓库外技术栈或虚假线上大数字；同时在返回 JSON 中额外提供 `"suggestedName"`（10-24 字的中文或中英双语简历项目名，避免原样照抄小写连字符 repo 名）。'
              : activeBlueprint
                ? isGrowthMode
                  ? '当前场景（双层提炼 · 无大数字解题对比与成长模式）：系统已完成【项目技术实施方案蓝图】与前提排雷。请你把这份方案“翻译”成自然流畅的高含金量简历正文——重点讲透「棘手痛点 → 别人/常规做法为何失灵 → 我换了什么方案及 1-2 个最值得深挖的技术细节 → 实施前后可验证工程对比与复用沉淀」，把判断结论留给面试官、绝不自夸，严禁硬凑虚假百分比或空洞的 `[待核实]` KPI 模板。'
                  : '当前场景（双层提炼）：系统已完成【项目技术实施方案蓝图】与前提排雷。请你把这份方案“翻译”成一段像资深工程师亲手写出来的自然流畅简历正文——保持方案里的真实数据/冷启动前提与层层递进因果链，聚焦 1 条清晰主线，彻底去掉 `v0/v1/v2`、`倒逼` 等机械词和电报体压缩感，且只在缺失的具体量化数字处标 `[待核实]`（绝不每句话都贴 `[待核实]`），所有需要确认的职责与数据口径统一放进 `metricsToVerify`。'
                : isNameOnly
                  ? isGrowthMode
                    ? '当前场景（无大数字解题对比与成长模式）：用户仅提供了新项目名称（及少量线索），且不追求硬凑显赫线上大数字。请聚焦 1 条真实主线，严格按「问题现场 → 常规做法局限 → 我的方案亮点与最值得深挖的技术细节 → 实施前后客观对比与能力沉淀」写通写顺，提供扎实论据而不自夸，不套用“提升 [待核实]”凑数。'
                    : '当前场景：用户仅提供了一个新项目名称（及少量补充说明）。请结合候选人技术栈、目标 JD 与已挂载的官方框架技术知识库，聚焦 1 条最贴合本项目的真实主线，先确保数据来源与冷启动前提完全现实（严禁假设大规模专家标注），用自然通顺的工程人话写出层层递进的演进故事。只在缺失的具体量化数字处用简短 [待核实] 占位，并将核对口径与待确认职责写入 metricsToVerify。'
                  : isGrowthMode
                    ? '当前场景（无大数字解题对比与成长模式）：基于用户原简历项目进行深化重写。严禁篡改原项目基本事实，不强行编造不存在的线上大数字或塞满 `[待核实]`；把原文升级为「痛点约束 → 常规做法对比 → 我的解法与最自豪的技术细节 → 实施前后工程变化与复用沉淀」，点到为止、绝不自夸。'
                    : '当前场景：基于用户原简历中的项目经历进行专业深化与重写。严禁篡改原项目基本事实，保留用户已给出的真实指标；把原文偏泛化的表述升级为因果递进、前提合理、自然好读且能经得起 3 轮深挖的工程故事，仅在缺失的具体量化数字处用简短 [待核实] 标注。',
            ...buildConcisenessRules(mode, evidenceMode, 'structured'),
            ...(githubContext
              ? ['补充字段：请在同一个 JSON 对象中增加 `"suggestedName": "专业简历项目名称（10-24字）"`。']
              : []),
          ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatResumeContext(params.resume),
        '',
        githubContext
          ? `（以下目标 JD 仅用于调整真实亮点的表达侧重点，严禁为迎合 JD 编造源码事实卡中未出现的框架、算法或指标！）\n${formatJdContext(params.jd)}`
          : formatJdContext(params.jd),
        '',
        `目标项目名称：${params.project.name}`,
        params.project.companyOrContext ? `所属公司/场景：${params.project.companyOrContext}` : '',
        params.project.role ? `担任角色：${params.project.role}` : '',
        params.project.period ? `时间段：${params.project.period}` : '',
        params.project.userHint ? `用户补充提示（优先遵循其中提到的框架与约束）：${params.project.userHint}` : '',
        params.project.audit?.suggestedAngle ? `诊断建议切入点：${params.project.audit.suggestedAngle}` : '',
        ...(githubAudit ? ['', formatGithubAuditForPrompt(githubAudit), ''] : []),
        ...(persistedGithub ? ['', formatPersistedGithubAnalysisForPrompt(persistedGithub), ''] : []),
        githubContext
          ? isVisikyStyle
            ? `仓库目录与实测白名单参考：\n${githubContext.originalTextDigest}`
            : githubContext.promptBlock
          : params.project.originalText.trim()
            ? `原简历项目文本：\n${params.project.originalText}`
            : '（该项目由用户按项目名称新增，原简历中无原文。）',
        ...(activeBlueprint
          ? [
              '',
              isVisikyStyle
                ? formatBlueprintForVisikyPrompt(activeBlueprint)
                : formatBlueprintForPrompt(activeBlueprint),
            ]
          : []),
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawProjectDraft, '项目经历深度补全与优化', {
    temperature: 0.3,
    signal: params.signal,
  });

  const maxChallenges = isModularStyle
    ? mode === 'concise'
      ? 4
      : 6
    : isVisikyStyle
      ? mode === 'concise'
        ? 3
        : 4
      : mode === 'concise'
        ? 2
        : 3;
  const maxOutcomes = 2;
  const maxTechStack = mode === 'concise' ? 6 : 8;
  const rawChallenges = asStringArray(parsed.challenges);
  const rawOutcomes = asStringArray(parsed.outcomes);
  const normalizedChallenges = isVisikyStyle
    ? [...rawChallenges, ...rawOutcomes].map(stripLeadingListNumber).filter(Boolean).slice(0, maxChallenges)
    : isModularStyle
      ? [...rawChallenges, ...rawOutcomes]
          .map((item) => item.replace(/^(?:[-•*▪]\s*|\d+\s*[.、)）]\s*)/, '').trim())
          .filter(Boolean)
          .slice(0, maxChallenges)
      : rawChallenges.slice(0, maxChallenges);

  return {
    draft: {
      ...(isVisikyStyle
        ? { writingStyle: 'visiky' as const }
        : isModularStyle
          ? { writingStyle: 'modular' as const }
          : {}),
      background: asString(parsed.background),
      architecture: isModularStyle ? '' : asString(parsed.architecture),
      challenges: normalizedChallenges,
      outcomes: isVisikyStyle || isModularStyle ? [] : rawOutcomes.slice(0, maxOutcomes),
      techStack: asStringArray(parsed.techStack).slice(0, maxTechStack),
      metricsToVerify: asStringArray(parsed.metricsToVerify),
    },
    suggestedName: asString(parsed.suggestedName),
  };
}

export async function expandProjectWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    conciseness?: ProjectConcisenessMode;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
    githubContext?: GithubProjectContext | null;
    skillContext?: FrameworkSkillContextInput;
    blueprint?: ProjectBlueprint | null;
    signal?: AbortSignal;
  },
): Promise<ProjectStructuredDraft> {
  const { draft } = await expandProjectWithLlmInternal(settings, params);
  return draft;
}

export async function generateProjectFromGithubRepoWithLlm(
  settings: LlmSettings,
  params: {
    repoUrl: string;
    userHint?: string;
    role?: string;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    conciseness?: ProjectConcisenessMode;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
    skillContext?: FrameworkSkillContextInput;
    signal?: AbortSignal;
    onPhase?: (phase: 'fetching' | 'auditing' | 'blueprint' | 'draft') => void;
  },
): Promise<{
  githubContext: GithubProjectContext;
  codebaseAudit: GithubCodebaseAudit;
  githubAnalysis: GithubProjectAnalysisSummary;
  originalTextDigest: string;
  suggestedName: string;
  suggestedRole: string;
  suggestedCompanyOrContext: string;
  suggestedPeriod: string;
  blueprint: ProjectBlueprint;
  draft: ProjectStructuredDraft;
}> {
  const evidenceMode: ProjectEvidenceMode = params.evidenceMode ?? 'metrics';
  const writingStyle: ProjectWritingStyle = params.writingStyle ?? 'structured';
  params.onPhase?.('fetching');
  const githubContext = await fetchGithubProjectContext(params.repoUrl, {
    focusHint: `${params.userHint ?? ''} ${params.track}`,
    settings,
    signal: params.signal,
  });

  params.onPhase?.('auditing');
  const codebaseAudit = await analyzeGithubCodebaseWithLlm(settings, {
    githubContext,
    userHint: params.userHint,
    signal: params.signal,
  });

  const auditedOriginalDigest = [
    githubContext.originalTextDigest,
    codebaseAudit.verifiedTechStack.length > 0
      ? `源码审计技术栈白名单：${codebaseAudit.verifiedTechStack.join(' / ')}`
      : '',
    codebaseAudit.coreModules.length > 0
      ? `源码核心模块：${codebaseAudit.coreModules.map((m) => `${m.module}(${m.files.slice(0, 2).join(', ')})`).join('；')}`
      : '',
    codebaseAudit.evidenceSummary ? `源码事实摘要：${codebaseAudit.evidenceSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const starSuffix = githubContext.stars >= 10 ? ` (★${githubContext.stars})` : '';
  const suggestedCompanyOrContext = `开源项目 · github.com/${githubContext.owner}/${githubContext.repo}${starSuffix}`;
  const suggestedRole = params.role?.trim() || '核心开发者';
  const suggestedPeriod = githubContext.suggestedPeriod;

  const seedProject: ProjectItem = {
    id: `proj_gh_seed_${Date.now().toString(36)}`,
    name: githubContext.repo,
    companyOrContext: suggestedCompanyOrContext,
    period: suggestedPeriod,
    role: suggestedRole,
    source: 'added_by_name',
    repoUrl: githubContext.repoUrl,
    userHint: params.userHint?.trim() ?? '',
    originalText: auditedOriginalDigest,
    decision: 'keep',
    audit: null,
    optimizedDraft: null,
    realismFindings: [],
    interviewQAs: [],
  };

  params.onPhase?.('blueprint');
  const blueprint = await generateProjectBlueprintWithLlm(settings, {
    project: seedProject,
    track: params.track,
    resume: params.resume,
    jd: params.jd,
    evidenceMode,
    githubContext,
    githubAudit: codebaseAudit,
    skillContext: params.skillContext,
    signal: params.signal,
  });

  params.onPhase?.('draft');
  const { draft, suggestedName } = await expandProjectWithLlmInternal(settings, {
    project: seedProject,
    track: params.track,
    resume: params.resume,
    jd: params.jd,
    conciseness: params.conciseness,
    evidenceMode,
    writingStyle,
    githubContext,
    githubAudit: codebaseAudit,
    skillContext: params.skillContext,
    blueprint,
    signal: params.signal,
  });

  const githubAnalysis: GithubProjectAnalysisSummary = {
    repoUrl: githubContext.repoUrl,
    branch: githubContext.branch,
    fetchMode: githubContext.fetchMode,
    totalRepoFiles: githubContext.totalFiles,
    docFiles: githubContext.fetchedFiles
      .filter((f) => f.role === 'readme' || f.role === 'manifest')
      .map((f) => f.path),
    sourceFiles: githubContext.fetchedFiles
      .filter((f) => f.role === 'source' || f.role === 'eval_config')
      .map((f) => f.path),
    verifiedTechStack: codebaseAudit.verifiedTechStack,
    coreModules: codebaseAudit.coreModules.map((m) => ({
      module: m.module,
      files: m.files,
      summary: m.actualImplementation,
    })),
    notImplementedBoundaries: codebaseAudit.notImplementedBoundaries,
    analyzedAt: new Date().toISOString(),
  };

  return {
    githubContext,
    codebaseAudit,
    githubAnalysis,
    originalTextDigest: auditedOriginalDigest,
    suggestedName: suggestedName || githubContext.repo,
    suggestedRole,
    suggestedCompanyOrContext,
    suggestedPeriod,
    blueprint,
    draft,
  };
}

export async function expandProjectWithBlueprintLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    conciseness?: ProjectConcisenessMode;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
    skillContext?: FrameworkSkillContextInput;
    signal?: AbortSignal;
    onPhase?: (phase: 'blueprint' | 'draft') => void;
  },
): Promise<{ blueprint: ProjectBlueprint; draft: ProjectStructuredDraft }> {
  const evidenceMode: ProjectEvidenceMode = params.evidenceMode ?? 'metrics';
  params.onPhase?.('blueprint');
  const blueprint = await generateProjectBlueprintWithLlm(settings, {
    project: params.project,
    track: params.track,
    resume: params.resume,
    jd: params.jd,
    evidenceMode,
    skillContext: params.skillContext,
    signal: params.signal,
  });

  params.onPhase?.('draft');
  const draft = await expandProjectWithLlm(settings, {
    project: params.project,
    track: params.track,
    resume: params.resume,
    jd: params.jd,
    conciseness: params.conciseness,
    evidenceMode,
    writingStyle: params.writingStyle,
    skillContext: params.skillContext,
    blueprint,
    signal: params.signal,
  });

  return { blueprint, draft };
}

export async function deepenProjectDraftWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    draft: ProjectStructuredDraft;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
    skillContext?: FrameworkSkillContextInput;
    blueprint?: ProjectBlueprint | null;
    signal?: AbortSignal;
  },
): Promise<ProjectStructuredDraft> {
  const projectWithDraft = { ...params.project, optimizedDraft: params.draft };
  const activeBlueprint = params.blueprint ?? params.project.blueprint ?? null;
  const evidenceMode: ProjectEvidenceMode =
    params.evidenceMode ?? activeBlueprint?.evidenceMode ?? 'metrics';
  const writingStyle: ProjectWritingStyle =
    params.writingStyle ?? params.draft.writingStyle ?? 'structured';
  const isGrowthMode = evidenceMode === 'growth_comparison';
  const isVisikyStyle = writingStyle === 'visiky';
  const isModularStyle = writingStyle === 'modular';
  const persistedGithub = params.project.githubAnalysis ?? null;
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, projectWithDraft);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    projectWithDraft,
  );

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: isVisikyStyle
        ? [
            '你是一名在一线大厂带过核心产品与技术体系的资深工程师。你的任务是将一份偏压缩、偏代码文档腔或前提存疑的项目草稿，重写成「像大厂资深工程师亲手写出来的」极简两段式简历条目（项目描述 + 主要工作）。',
            buildVisikyTrackGuardrails(params.track),
            '',
            VISIKY_PROJECT_STYLE_RULES,
            '',
            VISIKY_PROJECT_CONTRAST_EXAMPLE,
            '',
            '重写硬性要求：',
            '1. 【前提排雷 + 拔高一层抽象】修正任何经不起推敲的前提（如假设大规模专家标注），同时把原草稿里堆砌的代码变量名（TypedDict/State/Checkpointer/Pydantic/plan_hash/唯一账本等）和生造压缩黑话（中断续跑/外置/限次回注/步数触顶/有界规划等）彻底翻译成人话！',
            '2. 【大厂真人两段式收口】`background`（项目描述）1-2 句平实大方讲清系统定位与核心功能（不要自贬成原型）；`architecture`（主要工作总领）0-1 句；`challenges`（主要工作分条）严格 3 条、每条 48-75 字且只讲 1 件完整的事，最多自然带 1-2 个主流组件名；`outcomes` 返回 `[]`。',
            '3. 【清理 [待核实] 尾巴】彻底删掉正文里“xx 为[待核实]”之类的填空尾巴，待确认指标统一写入 `metricsToVerify`；总字数控制在 220-320 字，读起来松弛、克制、像真人亲手写的。',
            '4. `techStack` 保留 4-7 个具体组件名（仅作后台编辑与面试备考用，禁止宽泛统称）。',
            '请只返回合法 JSON：{ "background": "...", "architecture": "...", "challenges": [...], "outcomes": [], "techStack": [...], "metricsToVerify": [...] }',
          ].join('\n')
        : isModularStyle
          ? [
              '你是一名一线大厂资深 AI/算法/Agent 面试官。你的任务是对当前项目草稿做「前提排雷 + 指标口径核对 + 硬核模块化深度重构」，按真实技术子系统输出「项目概述 + 4-6 条模块要点」。',
              buildTrackGuardrails(params.track),
              '',
              MODULAR_PROJECT_STYLE_RULES,
              ...(isGrowthMode ? ['', GROWTH_COMPARISON_RULES] : []),
              ...(persistedGithub ? ['', GITHUB_REPO_GROUNDING_RULES] : []),
              '',
              ...(persistedGithub
                ? []
                : [depthGuidance.promptBlock, ...(skillPromptBlock ? ['', skillPromptBlock] : [])]),
              '',
              MODULAR_PROJECT_CONTRAST_EXAMPLE,
              '',
              '深度重构硬性要求：',
              '1. 【前提排雷 + 代码一致性核对】修正不现实前提（如大规模专家标注），排查并替换任何与真实组件冲突或过于宽泛的技术名词；若提供了已持久化源码审计事实卡，必须把其中的 4-6 个真实核心模块和具体算法名（如 3-Sigma/EWMA/孤立森林/MD5/BFS/贝叶斯/Playbook/五因子评分等）原汁原味写入对应模块条目，绝不稀释为空泛概括！',
              '2. 【模块化收口】`background` 为 1 句 45-85 字痛点式项目概述（禁写“类似……助手”）；`architecture` 返回 `""`（禁写“主要负责……”总领）；`challenges` 严格 4-6 条、每条以 `模块名：` 开头（65-115 字）且遵循「动作 + 具体算法/模型/阈值 + 带口径对比或工程防错/验证结果」；`outcomes` 返回 `[]`。',
              '3. 【指标口径底线】彻底删去“大幅提升”等空话与无口径百分比，核对口径统一写入 `metricsToVerify`；`techStack` 保留 5-8 个具体组件名。',
              '请只返回合法 JSON：{ "background": "...", "architecture": "", "challenges": [...], "outcomes": [], "techStack": [...], "metricsToVerify": [...] }',
            ].join('\n')
          : [
            '你是一名一线大厂资深 AI/算法技术面试官。你的任务是对一份偏浅、前提存疑或逻辑跳跃的项目草稿做「前提排雷 + 演进叙事 + 底层原理与框架深度重构」，让招聘方能直接看到候选人对真实工程约束与 JD 技术栈的底层掌控力。',
            buildTrackGuardrails(params.track),
            '',
            PLAUSIBILITY_AND_STORY_RULES,
            ...(isGrowthMode ? ['', GROWTH_COMPARISON_RULES] : []),
            '',
            depthGuidance.promptBlock,
            ...(skillPromptBlock ? ['', skillPromptBlock] : []),
            '',
            isGrowthMode ? GROWTH_CONTRAST_EXAMPLE : DEPTH_CONTRAST_EXAMPLE,
            '',
            '深度重构硬性要求：',
            '1. 【前提合理性排雷与去电报体】先审视原草稿是否存在经不起推敲的前提（如凭空假设大规模专家标注、提了 LR/LightGBM/监督模型却未交代样本和标签来源、缺少基线直接跳重型架构），同时清理电报体缩写、`v0/v1/v2 倒逼` 机械腔、两套无关系统硬拼和满屏无意义的 `[待核实]`，改写为单主线聚焦、自然人话讲故事、层层递进的可复现叙事。',
            '2. 逐句排查草稿中的抽象口号（如“显式状态机编排”“混合检索及重排”“Schema 校验、幂等键、限时重试”“LoRA 微调小模型”），替换为具体框架内部机制、数据结构、算法/参数调优策略与工程权衡，优先对齐目标 JD 与已挂载官方框架知识库中真正契合主线的机制。',
            '3. 聚焦 1 条主线的 2-3 个核心技术点往深写透，删去泛泛而谈的边角功能描述，不靠堆概念充数。',
            '4. 将 techStack 中所有宽泛类别名（向量数据库、大模型、RAG、Agent、缓存等）替换为具体工程组件名（5-8 项）。',
            isGrowthMode
              ? '5. 【无大数字 · 对比成长改写】删去空洞自夸和生硬的“提升 [待核实] / 下降 [待核实]”凑数模板；把 architecture 与 challenges 改写为「遇到什么问题 → 常规/别人做法局限 → 我的方案改动与最自豪的底层细节 → 实施前后客观对比」，把 outcomes 改写为实施前后的可验证工程对比、消除的典型问题类别、可复用组件/评测资产沉淀或团队采纳事实，把判断结论留给面试官自己得出。'
              : '5. 将 outcomes 中所有“按 XX 统计/监控/拆解了 YY 指标”的伪成果，改写为「相对基线的结果变化」句式，仅在缺失具体数值处使用简短 `[待核实]`（严禁贴在职责和方案句子末尾）。',
            '6. 严格保留原草稿中的真实业务背景、职责边界和已核实数字，总字数控制在 320-440 字（自然表达可略放宽至 480 字），信息密度高且顺畅好读。',
            '请只返回合法 JSON：{ "background": "...", "architecture": "...", "challenges": [...], "outcomes": [...], "techStack": [...], "metricsToVerify": [...] }',
          ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatResumeContext(params.resume),
        '',
        formatJdContext(params.jd),
        '',
        `项目名称：${params.project.name}`,
        params.project.userHint ? `用户补充提示：${params.project.userHint}` : '',
        ...(persistedGithub ? ['', formatPersistedGithubAnalysisForPrompt(persistedGithub), ''] : []),
        ...(activeBlueprint
          ? [
              '',
              isVisikyStyle
                ? formatBlueprintForVisikyPrompt(activeBlueprint)
                : formatBlueprintForPrompt(activeBlueprint),
              '',
            ]
          : []),
        `待深化的当前草稿（JSON）：\n${JSON.stringify(params.draft, null, 2)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawProjectDraft, '项目经历底层原理深化', {
    temperature: 0.25,
    signal: params.signal,
  });

  const rawChallenges = asStringArray(parsed.challenges);
  const rawOutcomes = asStringArray(parsed.outcomes);
  return {
    ...(isVisikyStyle
      ? { writingStyle: 'visiky' as const }
      : isModularStyle
        ? { writingStyle: 'modular' as const }
        : {}),
    background: asString(parsed.background),
    architecture: isModularStyle ? '' : asString(parsed.architecture),
    challenges: isVisikyStyle
      ? [...rawChallenges, ...rawOutcomes].map(stripLeadingListNumber).filter(Boolean).slice(0, 4)
      : isModularStyle
        ? [...rawChallenges, ...rawOutcomes]
            .map((item) => item.replace(/^(?:[-•*▪]\s*|\d+\s*[.、)）]\s*)/, '').trim())
            .filter(Boolean)
            .slice(0, 6)
        : rawChallenges.slice(0, 3),
    outcomes: isVisikyStyle || isModularStyle ? [] : rawOutcomes.slice(0, 2),
    techStack: asStringArray(parsed.techStack).slice(0, 8),
    metricsToVerify: asStringArray(parsed.metricsToVerify),
  };
}

export async function condenseProjectDraftWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    draft: ProjectStructuredDraft;
    evidenceMode?: ProjectEvidenceMode;
    writingStyle?: ProjectWritingStyle;
  },
): Promise<ProjectStructuredDraft> {
  const isGrowthMode =
    (params.evidenceMode ?? params.project.blueprint?.evidenceMode ?? 'metrics') ===
    'growth_comparison';
  const writingStyle: ProjectWritingStyle =
    params.writingStyle ?? params.draft.writingStyle ?? 'structured';
  const isVisikyStyle = writingStyle === 'visiky';
  const isModularStyle = writingStyle === 'modular';
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: isVisikyStyle
        ? [
            '你是一名资深技术简历精修编辑，擅长将偏长或偏代码腔的项目草稿精炼成一线大厂真人工程师风格的两段式简历条目。',
            buildVisikyTrackGuardrails(params.track),
            '压缩硬规则（大厂真人两段式）：',
            '- 全项正文总字数压到 160-230 字内，短句利落、像真人手写，去掉微观代码变量名、生造压缩黑话与 `[待核实]` 填空尾巴。',
            '- background（项目描述）：1 句平实短句（35-55 字）。',
            '- architecture（主要工作总领）：可选 1 句短句（0-30 字）。',
            '- challenges（主要工作分条）：2-3 条，每条 38-60 字（不带 1./2. 序号前缀），每条只讲 1 件完整的事。',
            '- outcomes：返回 []。',
            '- techStack：4-6 个具体工程组件名。',
            '请只返回合法 JSON：{ "background": "...", "architecture": "...", "challenges": [...], "outcomes": [], "techStack": [...], "metricsToVerify": [...] }',
          ].join('\n')
        : isModularStyle
          ? [
              '你是一名资深技术简历精修编辑，擅长将硬核模块化项目草稿压紧到 240-340 字内，同时保留全部具体模型名、关键阈值与带口径对比结果。',
              buildTrackGuardrails(params.track),
              '压缩硬规则（硬核模块风）：',
              '- background（项目概述）：1 句紧凑短句（35-60 字）。',
              '- architecture：返回 ""。',
              '- challenges：精选最有分量的 3-4 个模块，每条 50-80 字，必须以「模块名：」开头并保留「动作 + 具体技术/阈值 + 带口径结果」。',
              '- outcomes：返回 []。',
              '- techStack：4-6 个具体工程组件名。',
              '请只返回合法 JSON：{ "background": "...", "architecture": "", "challenges": [...], "outcomes": [], "techStack": [...], "metricsToVerify": [...] }',
            ].join('\n')
          : [
            '你是一名资深技术简历精修编辑。你的唯一任务是在不丢失具体框架底层机制、核心算法参数策略、工程权衡和真实数据的前提下，把一段偏长的项目草稿压成极度精炼的 A4 简历条目。',
            buildTrackGuardrails(params.track),
            '压缩硬规则：',
            '- 全项正文总字数压到 180-250 字内，砍掉背景铺垫、连接词、重复主语和空泛修饰，但必须保留具体机制名（如父子索引、BM25+RRF、Cross-Encoder、Checkpointer、vLLM 等）与具体组件名，严禁退化成抽象口号。',
            '- background：1 句短句（25-45 字）。',
            '- architecture：1-2 句短句（60-95 字），保留最核心底层机制与 1 个选型权衡。',
            '- challenges：最多 2 条，每条 1 句短句（35-55 字）。',
            isGrowthMode
              ? '- outcomes：1-2 条，每条 1 句短句（25-50 字），保留「对比常规做法的工程变化 / 消除的故障类 / 可复用沉淀」论据，严禁硬塞 `[待核实]` 百分比。'
              : '- outcomes：1-2 条，每条 1 句短句（25-45 字），保留变化方向句式；如果正文里有冗长的 [待核实: ...] 解释，一律压缩为简短 [待核实]，把核对说明保留在 metricsToVerify 里。',
            '- techStack：4-6 个具体工程组件名。',
            '请只返回合法 JSON：{ "background": "...", "architecture": "...", "challenges": [...], "outcomes": [...], "techStack": [...], "metricsToVerify": [...] }',
          ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `项目名称：${params.project.name}`,
        `当前项目草稿（JSON）：\n${JSON.stringify(params.draft, null, 2)}`,
      ].join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawProjectDraft, '项目经历一键精简', {
    temperature: 0.2,
  });

  const rawChallenges = asStringArray(parsed.challenges);
  const rawOutcomes = asStringArray(parsed.outcomes);
  return {
    ...(isVisikyStyle
      ? { writingStyle: 'visiky' as const }
      : isModularStyle
        ? { writingStyle: 'modular' as const }
        : {}),
    background: asString(parsed.background),
    architecture: isModularStyle ? '' : asString(parsed.architecture),
    challenges: isVisikyStyle
      ? [...rawChallenges, ...rawOutcomes].map(stripLeadingListNumber).filter(Boolean).slice(0, 3)
      : isModularStyle
        ? [...rawChallenges, ...rawOutcomes]
            .map((item) => item.replace(/^(?:[-•*▪]\s*|\d+\s*[.、)）]\s*)/, '').trim())
            .filter(Boolean)
            .slice(0, 4)
        : rawChallenges.slice(0, 2),
    outcomes: isVisikyStyle || isModularStyle ? [] : rawOutcomes.slice(0, 2),
    techStack: asStringArray(parsed.techStack).slice(0, 6),
    metricsToVerify: asStringArray(parsed.metricsToVerify),
  };
}

interface RawTailoredSummary {
  updatedSummary: string;
  updatedSkills: unknown[];
  changeNotes?: unknown[];
}

function isRawTailoredSummary(val: unknown): val is RawTailoredSummary {
  return isRecord(val) && typeof val.updatedSummary === 'string' && Array.isArray(val.updatedSkills);
}

export async function tailorSummaryAndSkillsWithLlm(
  settings: LlmSettings,
  params: {
    resume: ResumeDoc;
    keptProjects: ProjectItem[];
    signal?: AbortSignal;
    track: TargetTrackId;
    jd: JobDescription | null;
  },
): Promise<TailoredSummaryDiff> {
  const keptSummary = params.keptProjects.map((p) => ({
    name: p.name,
    role: p.role,
    techStack: p.optimizedDraft?.techStack ?? [],
    summary: p.optimizedDraft
      ? [
          p.optimizedDraft.background,
          p.optimizedDraft.architecture,
          ...p.optimizedDraft.challenges.slice(0, 3),
        ]
          .filter(Boolean)
          .join('\n')
      : projectBody(p).slice(0, 600),
  }));
  const jdFrameworks = detectMentionedFrameworks(params.jd);

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是资深技术简历编辑，负责基于候选人【最终保留的项目】和目标 JD，重写“个人总结”与“专业技能”清单。',
        buildTrackGuardrails(params.track),
        jdFrameworks.length > 0
          ? `目标 JD 提及的具体框架/技术栈：${jdFrameworks.join('、')}。仅当候选人原简历或已保留项目中确实具备相关落地经验时再优先前置突出，严禁无中生有。`
          : '',
        '要求：',
        '1. 个人总结控制在 3-4 句（120-200 字），直给核心方向、底层工程优化能力与代表性成果，不写“热爱学习、抗压能力强”等废话。',
        '2. 专业技能按与目标岗位/保留项目的相关度排序，优先使用具体组件与机制名（如 LangGraph、Qdrant、BGE-M3、bge-reranker、vLLM、PEFT/LoRA、FastAPI、Redis），避免“向量数据库”“大模型”这类泛化大类词，剔除已放弃项目里不再突出的无关杂项，不编造候选人没接触过的技能。',
        '3. changeNotes 用 3-5 条简明说明本次调整原因。',
        '只返回合法 JSON 对象：',
        '{ "updatedSummary": "", "updatedSkills": ["技能1", "技能2"], "changeNotes": ["调整说明1"] }',
      ]
        .filter(Boolean)
        .join('\n'),
    },
    {
      role: 'user',
      content: [
        `原个人总结：${params.resume.profile.summary || '（原简历无总结）'}`,
        `原技能列表：${params.resume.skills.join('、') || '（空）'}`,
        '',
        formatJdContext(params.jd),
        '',
        `已保留的核心项目：\n${JSON.stringify(keptSummary, null, 2)}`,
      ].join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    isRawTailoredSummary,
    '个人总结与技能定制',
    { temperature: 0.3, signal: params.signal },
  );

  return {
    originalSummary: params.resume.profile.summary,
    updatedSummary: asString(parsed.updatedSummary),
    originalSkills: [...params.resume.skills],
    updatedSkills: asStringArray(parsed.updatedSkills),
    changeNotes: asStringArray(parsed.changeNotes),
  };
}

const INTERVIEW_FACTS = '以当前简历为准。待核实、待确认和 metricsToVerify 中的内容只用于追问验证方法。缺失的职责、技术和指标先向候选人核实，禁止写成已完成的工作。';

function formatInterviewProject(project: ProjectItem): string {
  const header = [project.name, project.companyOrContext, project.role, project.period].filter(Boolean);
  const detail = project.optimizedDraft ? JSON.stringify(project.optimizedDraft) : projectBody(project);
  const blueprintNote = project.blueprint
    ? `\n（以下为候选人内部技术实施方案与面试备考蓝图，可用于深挖数据处理、核心算法/模型调优、RAG/Agent 架构演进与评测权衡；其中涉及待核实假设须先向候选人确认真实边界）\n${formatBlueprintForPrompt(project.blueprint)}`
    : '';
  return [
    header.join(' | '),
    detail || '仅有项目名称或基本信息，先询问实际职责与做法。',
    blueprintNote,
  ]
    .filter(Boolean)
    .join('\n');
}

interface RawInterviewQAsPayload {
  qas: Array<Record<string, unknown>>;
}

function isRawInterviewQAsPayload(val: unknown): val is RawInterviewQAsPayload {
  return isRecord(val) && Array.isArray(val.qas);
}

export async function generateInterviewQAsWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    jd: JobDescription | null;
    count?: number;
    signal?: AbortSignal;
    skillContext?: FrameworkSkillContextInput;
  },
): Promise<InterviewQA[]> {
  const count = Math.max(4, Math.min(6, params.count ?? 5));
  const spec = TRACK_REGISTRY[params.track];
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, params.project);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    params.project,
  );

  const isGrowthMode = params.project.blueprint?.evidenceMode === 'growth_comparison';

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一线互联网/AI 公司资深技术面试官，擅长顺着候选人简历里的具体框架与底层源码机制进行连续 3 轮深挖。',
        buildTrackGuardrails(params.track),
        '',
        depthGuidance.promptBlock,
        ...(skillPromptBlock ? ['', skillPromptBlock] : []),
        '',
        `该方向常见高频深挖主题：\n- ${spec.interviewThemes.join('\n- ')}`,
        `请针对该项目生成 ${count} 道高含金量面试问答，覆盖以下四类维度（每类至少 1 题）：`,
        '- architecture_tradeoff（架构选型、框架底层机制与方案权衡）',
        '- engineering_production（线上稳定性、延迟/成本、降级与工程落地）',
        '- evaluation_badcase（评测口径、指标归因与典型 Badcase 排查）',
        '- algorithm_internals（核心算法/模型/检索/编排原理与源码级细节）',
        INTERVIEW_FACTS,
        '出题与作答硬要求：',
        '1. 问题必须紧扣该项目实际用到的具体框架、源码公式/权重、数据结构、召回/重排/微调策略或边界条件，拒绝泛泛的八股文式提问。',
        '2. spokenAnswer 必须是自然、第一人称、面试现场 1.5-2 分钟就能讲清楚的中文口语示范，既讲清底层原理与真实取舍，又避免照念书面黑话。',
        '3. followUpQuestions 必须写成顺着上一问继续往底层追问的具体尖锐问题，方便候选人逐条点击演练。',
        ...(isGrowthMode
          ? [
              '4. 当前项目采用「无大数字 · 解题对比与成长」写法：至少包含 1 道针对“缺少显赫线上大数字时，你的方案比常规做法到底好在哪、实施前后有哪些可验证变化、你在这个项目里最自豪的技术细节与成长是什么”的深挖题；口语示范需用事实论据点到为止，绝不虚构大数字或空口自夸。',
            ]
          : []),
        '只返回合法 JSON 对象：',
        '{',
        '  "qas": [',
        '    {',
        '      "category": "architecture_tradeoff" | "engineering_production" | "evaluation_badcase" | "algorithm_internals",',
        '      "question": "尖锐具体的面试官提问",',
        '      "interviewerIntent": "面试官这道题真正想考察什么",',
        '      "answerFramework": "回答结构骨架（例如：结论 -> 对比基线 -> 底层机制 -> 线上取舍）",',
        '      "spokenAnswer": "可直接参考的口语化回答示范",',
        '      "followUpQuestions": ["紧接着可能追问的底层问题1", "追问2"],',
        '      "redFlags": ["绝对不能踩的扣分回答雷区1", "雷区2"]',
        '    }',
        '  ]',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatJdContext(params.jd),
        `项目详细内容：\n${formatInterviewProject(params.project)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    isRawInterviewQAsPayload,
    '项目面试深挖题生成',
    { temperature: 0.4, signal: params.signal },
  );

  const fallbackCategories = [...VALID_INTERVIEW_CATEGORIES];
  const seen = new Set<string>();
  const valid = parsed.qas.filter(isRecord).filter((item) => {
    const key = asString(item.question).replace(/\s+/g, '').toLowerCase();
    if (!key || seen.has(key) || !asString(item.spokenAnswer)) return false;
    seen.add(key);
    return true;
  });
  if (!valid.length) throw new Error('模型未返回有效的面试问答，请重试。原题库已保留。');

  return valid.slice(0, count).map((item, idx) => {
    const rawCat = asString(item.category);
    const category: InterviewCategory = VALID_INTERVIEW_CATEGORIES.has(rawCat as InterviewCategory)
      ? (rawCat as InterviewCategory)
      : fallbackCategories[idx % fallbackCategories.length];

    return {
      id: makeId('qa', idx + 1),
      category,
      question: asString(item.question),
      interviewerIntent: asString(item.interviewerIntent),
      answerFramework: asString(item.answerFramework),
      spokenAnswer: asString(item.spokenAnswer),
      followUpQuestions: asStringArray(item.followUpQuestions),
      redFlags: asStringArray(item.redFlags),
    };
  });
}

function isRawProjectSpokenPitch(val: unknown): val is Record<string, unknown> {
  return isRecord(val) && isRecord(val.sections) && typeof val.sections.solution === 'string';
}

export async function generateProjectSpokenPitchWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    jd: JobDescription | null;
    signal?: AbortSignal;
    skillContext?: FrameworkSkillContextInput;
  },
): Promise<ProjectSpokenPitch> {
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    params.project,
  );
  const githubGuardNote = params.project.githubAnalysis
    ? [
        '【GitHub 真实源码与未实现边界（口播稿必须严格对齐，严禁张冠李戴模型名或编造未实现能力）】',
        `已核实技术栈白名单：${params.project.githubAnalysis.verifiedTechStack.join(' / ')}`,
        params.project.githubAnalysis.notImplementedBoundaries.length > 0
          ? `明确未实现边界（可直接选其中 1 项作为结尾“主动说明的一处局限”）：${params.project.githubAnalysis.notImplementedBoundaries.join('；')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一线互联网/AI 公司资深技术面试导师，擅长为候选人撰写「经得起追问、有主线、有取舍、带口径、会主动亮明局限」的 3 分钟项目口播自述稿（约 780-950 字，按正常语速讲述约 3 分钟）及按简历模块对应的快答追问清单。',
        buildTrackGuardrails(params.track),
        ...(skillPromptBlock ? ['', skillPromptBlock] : []),
        '',
        INTERVIEW_FACTS,
        '五段式口播结构与硬要求：',
        '1. 【五段节奏分配】',
        '   - `background`（~30s 业务背景，110-160 字）：用自然第一人称交代这是什么系统、面对哪几类真实请求/数据，以及为什么传统单一链路搞不定。',
        '   - `coreProblem`（~20s 核心痛点，80-120 字）：一句话点破本质矛盾（例如不同问题的处理成本、精度要求与误操作风险不一致）。',
        '   - `solution`（~60s 解决方案主线 — 全文核心重点，260-340 字）：绝不堆砌十几个英文名词！先提炼一条好记的主线骨架（如“四条路径、两层检索、一层工具隔离”），逐层讲清核心模块设计，并在每个关键选型后补一句**反例取舍**（“为什么选 A 而不是 B”）。',
        '   - `engineeringGuarantee`（~40s 工程与评测保障，150-210 字）：讲清数据处理/防穿越、降级兜底、离线/回放评测或可观测机制。',
        '   - `resultsAndLimitation`（~30s 结果口径 + 主动说明一处局限，130-190 字）：所有指标必须带上基线、评测集规模或口径条件（未核实数字不可硬编，用“目前离线回放/核对口径是…”诚实表达）；并在末尾**主动说明一处真实局限或边界**（如样本规模偏小、含规则覆盖层、未接入某生产能力），既显严谨又能提前化解质疑。',
        '2. 【三条口播底线】数字带口径、表述给反例取舍、模型名/方法名 100% 与简历及源码事实一致。',
        '3. `timeCompressionTip`：给出被面试官压缩到 1 分钟时的取舍原则（例如保解决方案主线与核心取舍，压背景与工程保障）。',
        '4. `selfCheckItems`：4-5 条开讲前自查要点（检查口径、局限、模型名一致性、是否补了反例）。',
        '5. `moduleProbes`：按本项目简历中的核心技术模块，拆出 4-5 条「模块名 + 面试官最常顺口追问的 1 个尖锐问题 + 40-80 字直击要害的一句话快答」。',
        '请只返回一个严格合法的 JSON 对象：',
        '{',
        '  "sections": {',
        '    "background": "约 30 秒口语化第一人称业务背景...",',
        '    "coreProblem": "约 20 秒核心矛盾点破...",',
        '    "solution": "约 60 秒核心解决方案主线与关键反例取舍（重点）...",',
        '    "engineeringGuarantee": "约 40 秒工程、评测与降级保障...",',
        '    "resultsAndLimitation": "约 30 秒带口径结果 + 主动说明一处真实局限..."',
        '  },',
        '  "timeCompressionTip": "时间紧张时的压缩取舍建议（30-60 字）",',
        '  "selfCheckItems": ["开讲前自查要点1", "要点2", "要点3", "要点4"],',
        '  "moduleProbes": [',
        '    {',
        '      "module": "对应简历模块名（如 检索优化 / 架构路由 / 权限与护栏）",',
        '      "question": "面试官针对该模块最容易追问的尖锐问题",',
        '      "briefAnswer": "40-80 字直击底层原因与反例取舍的口语快答"',
        '    }',
        '  ]',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatJdContext(params.jd),
        githubGuardNote,
        `项目详细内容：\n${formatInterviewProject(params.project)}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    isRawProjectSpokenPitch,
    '三分钟项目口播自述生成',
    { temperature: 0.35, signal: params.signal },
  );

  const rawSections = isRecord(parsed.sections) ? parsed.sections : {};
  const sections = {
    background: asString(rawSections.background),
    coreProblem: asString(rawSections.coreProblem),
    solution: asString(rawSections.solution),
    engineeringGuarantee: asString(rawSections.engineeringGuarantee),
    resultsAndLimitation: asString(rawSections.resultsAndLimitation),
  };

  const fullScript = [
    sections.background,
    sections.coreProblem,
    sections.solution,
    sections.engineeringGuarantee,
    sections.resultsAndLimitation,
  ]
    .filter(Boolean)
    .join('\n\n');

  const moduleProbes = Array.isArray(parsed.moduleProbes)
    ? parsed.moduleProbes
        .filter(isRecord)
        .map((item) => ({
          module: asString(item.module),
          question: asString(item.question),
          briefAnswer: asString(item.briefAnswer),
        }))
        .filter((p) => p.module && p.question && p.briefAnswer)
        .slice(0, 6)
    : [];

  return {
    fullScript,
    sections,
    timeCompressionTip:
      asString(parsed.timeCompressionTip) ||
      '时间紧张时优先压缩业务背景和工程保障，务必保住“解决方案主线 + 关键选型反例取舍”与“带口径结果 + 一处真实局限”。',
    selfCheckItems: asStringArray(parsed.selfCheckItems).slice(0, 6),
    moduleProbes,
    generatedAt: new Date().toISOString(),
  };
}

export async function askInterviewCoachWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem | null;
    projects?: ProjectItem[];
    tailoredDiff?: TailoredSummaryDiff | null;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    mode: CoachMode;
    history: CoachMessage[];
    userMessage: string;
    skillContext?: FrameworkSkillContextInput;
    onDelta?: (delta: string, accumulated: string) => void;
    onStreamFallback?: (reason: 'outdated_proxy' | 'upstream_non_streaming') => void;
    signal?: AbortSignal;
  },
): Promise<string> {
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, params.project);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    params.project,
    params.userMessage,
  );
  const { summary, skills, keptProjects } = selectResumeContent({
    originalResume: params.resume,
    tailoredDiff: params.tailoredDiff ?? null,
    projects: params.projects ?? [],
  });
  const resume = params.resume && {
    ...params.resume,
    profile: { ...params.resume.profile, summary },
    skills,
  };
  const projectBlock = params.project
    ? `当前聚焦项目：${formatInterviewProject(params.project)}`
    : [
        '请结合整份简历与目标岗位回答。',
        ...keptProjects.map(formatInterviewProject),
        ...(resume?.education ?? []).map((e) =>
          [e.school, e.major, e.degree, e.period, e.highlights].filter(Boolean).join(' | '),
        ),
        resume?.extraNotes,
      ].filter(Boolean).join('\n\n');

  const rolePrompt =
    params.mode === 'explain'
      ? [
          '你是一位务实、能把框架官方文档与源码级底层原理讲透的资深 AI/算法工程面试导师（答疑与口语化打磨模式）。',
          '请直接回答候选人关于项目细节、框架内部机制、公式/权重调优、源码执行链路、指标口径或架构取舍的疑问，或帮其把书面内容改写成自然、2 分钟内能讲清且不堆砌黑话的中文口语表述。',
          '请使用清晰简洁的 Markdown 分层输出（标题、要点列表、加粗关键词、必要时用伪代码/公式/数据流或表格对比），并在合适时给出“面试官最可能顺着追问什么”的提醒。',
        ].join('\n')
      : [
          '你是一位真实、严格的一线大厂资深技术面试官（模拟追问模式）。',
          '规则：',
          '1. 若候选人刚回答了上一题，先用 3-4 行 Markdown 要点给出直白且可执行的点评（指出亮点、含糊处、容易被扣分的底层漏洞，并给一句更好的表达示范）。',
          '2. 然后只提出【1 个】紧贴当前项目框架底层机制与源码边界的尖锐追问，切忌一次抛出一堆问题。',
          '3. 追问聚焦真实数据结构、公式权重、失败案例、指标口径与方案对比，不要客套敷衍。',
        ].join('\n');

  const growthCoachNote =
    params.project?.blueprint?.evidenceMode === 'growth_comparison'
      ? '补充原则：该项目采用「无大数字 · 解题对比与成长」策略，辅导或追问时请重点围绕“遇到了什么问题 → 别人/常规怎么做及其局限 → 为什么选我的方案（最自豪的 1-2 个技术细节） → 实施前后的客观工程对比与团队反馈”，绝不鼓励候选人编造大数字或空泛自夸。'
      : '';

  const systemContent = [
    rolePrompt,
    INTERVIEW_FACTS,
    ...(growthCoachNote ? [growthCoachNote] : []),
    '',
    buildTrackGuardrails(params.track),
    '',
    depthGuidance.promptBlock,
    ...(skillPromptBlock ? ['', skillPromptBlock] : []),
    '',
    formatResumeContext(resume),
    '',
    formatJdContext(params.jd),
    '',
    projectBlock,
  ].join('\n');

  const recentHistory: ChatMessage[] = params.history.slice(-12).map((msg) => ({
    role: msg.role,
    content: msg.content,
  }));

  const messages: ChatMessage[] = [
    { role: 'system', content: systemContent },
    ...recentHistory,
    { role: 'user', content: params.userMessage.trim() },
  ];

  const temperature = params.mode === 'mock_interview' ? 0.5 : 0.35;
  if (params.onDelta) {
    return chatCompletionStream(settings, messages, {
      temperature,
      signal: params.signal,
      onDelta: params.onDelta,
      onStreamFallback: params.onStreamFallback,
    });
  }

  return chatCompletion(settings, messages, {
    temperature,
    signal: params.signal,
  });
}

function extractTopicTitle(record: Record<string, unknown>): string {
  return (
    asString(record.title) ||
    asString(record.name) ||
    asString(record.heading) ||
    asString(record.topic)
  );
}

function extractTopicSummary(record: Record<string, unknown>): string {
  return (
    asString(record.internalsSummary) ||
    asString(record.internals_summary) ||
    asString(record.summary) ||
    asString(record.content) ||
    asString(record.markdown)
  );
}

function isRawDistilledTopic(val: unknown): val is Record<string, unknown> {
  return (
    isRecord(val) &&
    extractTopicTitle(val).length > 0 &&
    extractTopicSummary(val).length > 0
  );
}

function extractRawTopicRecords(val: unknown): Record<string, unknown>[] {
  if (Array.isArray(val)) {
    return val.filter((item): item is Record<string, unknown> => isRawDistilledTopic(item));
  }
  if (!isRecord(val)) return [];
  for (const key of ['topics', 'chapters', 'items', 'cards', 'modules', 'skills']) {
    const candidate = val[key];
    if (Array.isArray(candidate)) {
      const valid = candidate.filter((item): item is Record<string, unknown> =>
        isRawDistilledTopic(item),
      );
      if (valid.length > 0) return valid;
    }
  }
  if (isRawDistilledTopic(val)) {
    return [val];
  }
  return [];
}

function normalizeDistilledTopic(
  item: Record<string, unknown>,
  frameworkName: string,
  defaultSourceUrl: string,
  idx: number,
): FrameworkKnowledgeTopic {
  const anchors = asStringArray(
    item.codeOrConfigAnchors ?? item.code_or_config_anchors ?? item.keyMechanisms ?? item.anchors,
  );
  const resumeAngles = asStringArray(item.resumeAngles ?? item.resume_angles);
  const interviewProbes = asStringArray(item.interviewProbes ?? item.interview_probes);
  return {
    id: makeId('topic', idx + 1),
    title: extractTopicTitle(item) || `${frameworkName} 核心机制 #${idx + 1}`,
    keywords: asStringArray(item.keywords ?? item.tags).slice(0, 14),
    sourceUrl: asString(item.sourceUrl ?? item.source_url) || defaultSourceUrl.trim(),
    internalsSummary: extractTopicSummary(item),
    codeOrConfigAnchors: anchors.slice(0, 8),
    resumeAngles: resumeAngles.slice(0, 3),
    interviewProbes: interviewProbes.slice(0, 4),
  };
}

export async function distillFrameworkDocToTopicWithLlm(
  settings: LlmSettings,
  params: {
    frameworkName: string;
    sourceUrl: string;
    rawContent: string;
    focusHint?: string;
  },
): Promise<FrameworkKnowledgeTopic> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名擅长提炼系统架构与算法原理的技术调研专家。你的任务是将一段框架官方文档或仓库源码，抽象提炼为一份「设计逻辑与算法原理调研章节」，供读者快速吃透底层思想并用于简历架构设计与面试深挖。',
        '硬性质量与风格约束：',
        '1. **去代码化抽象原则（最核心）**：源码仅作为核实事实的依据，绝不要在正文中粘贴 Python/Go/JSON 代码片段、正则表达式、源码文件路径（如 xxx.go / xxx.py）或内部私有函数名。请把代码实现“翻译”成清晰的设计逻辑、数学/算法公式、决策流程与工程权衡。',
        '2. 严格忠实于给定材料中的参数数值、权重、阈值与边界，严禁臆造原文未出现的数字或机制。',
        '3. internalsSummary 必须使用清晰的结构化 Markdown 调研报告排版（450-850 字，JSON 字符串内用 \\n 换行；所有 LaTeX 公式中的反斜杠务必双写，如 \\\\frac、\\\\sum、\\\\theta），包含以下小节（原文无对应内容可合并）：',
        '   - `#### 核心痛点与设计目标`：1-2 句话讲清要解决什么工程矛盾（如量纲冲突、跨页丢表头、多跳误杀、Token 膨胀等）。',
        '   - `#### 核心算法公式与参数模型`：凡有打分、融合、归一化、衰减、淘汰、预算或阈值规则，必须使用标准 LaTeX 数学公式（块级公式用独立行 `$$ ... $$`，行内用 `$ ... $`）写出，并用 Markdown 表格说明关键参数/权重及设计意图。',
        '   - `#### 设计逻辑与执行步骤`：用自然语言按 **Step 1 / Step 2 / Step 3** 讲清决策流转与关键分支。',
        '   - `#### 直观推演示例`：用简明对比表或直白数值算例展示输入经过公式/策略后的变化，让读者 10 秒看懂为什么这么设计。',
        '   - `#### 工程权衡与降级边界`：总结异常兜底、降级规则与性能/成本取舍。',
        '4. codeOrConfigAnchors 填写 3-5 条人类可读的「核心机制与关键参数要点」（例如“加权归一化 RRF (k=60, 0.7/0.3)”），不要堆砌代码路径或函数签名。',
        '5. resumeAngles 给出 1-2 条可直接参考的工程简历落点；interviewProbes 给出 2 道直击设计动机与算法权衡的面试深挖题。',
        '请只返回合法 JSON 对象：',
        '{',
        '  "title": "精准的中文专题标题（含核心机制名，12-30 字）",',
        '  "keywords": ["用于检索触发的中英文关键词 6-12 个"],',
        '  "internalsSummary": "去代码化的结构化 Markdown 调研报告正文（含 #### 小节、$$ LaTeX 算法公式、Markdown 参数/权重表、设计逻辑步骤、直观推演与工程边界）",',
        '  "codeOrConfigAnchors": ["3-5 条核心机制、算法公式或关键参数要点（不写文件路径或代码片段）"],',
        '  "resumeAngles": ["1-2 条可直接参考的简历工程化表述角度"],',
        '  "interviewProbes": ["2 道直击设计逻辑与算法权衡的高频面试深挖题"]',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `目标框架：${params.frameworkName}`,
        params.sourceUrl ? `文档/源码链接：${params.sourceUrl}` : '',
        params.focusHint ? `用户关注重点：${params.focusHint}` : '',
        '',
        `原始官方文档 / 源码内容：\n${params.rawContent.slice(0, 16000)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(
    settings,
    messages,
    (val): val is unknown => extractRawTopicRecords(val).length > 0,
    '官方文档/源码 Skill 提炼',
    {
      temperature: 0.2,
      salvageFallback: (raw) => {
        const salvaged = salvageTruncatedJsonObjects(raw).filter((item) =>
          isRawDistilledTopic(item),
        );
        return salvaged.length > 0 ? salvaged[0] : null;
      },
    },
  );

  const first = extractRawTopicRecords(parsed)[0];
  return normalizeDistilledTopic(first, params.frameworkName, params.sourceUrl, 0);
}

export async function distillFrameworkDocToTopicsWithLlm(
  settings: LlmSettings,
  params: {
    frameworkName: string;
    sourceUrl: string;
    rawContent: string;
    targetDimensions: string[];
    focusHint?: string;
    maxTopics?: number;
  },
): Promise<FrameworkKnowledgeTopic[]> {
  const maxTopics = Math.max(2, Math.min(8, params.maxTopics ?? 6));
  const dimensionsList =
    params.targetDimensions.length > 0
      ? params.targetDimensions
      : [
          '整体架构与状态编排',
          '上下文工程与压缩',
          '工具调用 / MCP / Skills',
          '长期记忆与检索引擎',
          '多 Agent 协作与子智能体',
          '沙箱隔离与安全审批',
        ];

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名擅长提炼系统架构与算法原理的技术调研专家。你的任务是将给定框架的官方文档或多文件源码，按子系统维度拆解抽象为一组（3 至 ' +
          `${maxTopics}` +
          ' 章）「设计逻辑与算法原理调研章节」，供读者吃透底层思想并用于简历架构设计与面试深挖。',
        '硬性质量与风格约束：',
        '1. **去代码化抽象原则（最核心）**：源码仅作为核实事实准确性的依据，严禁在正文中粘贴 Python/Go/JSON 代码块、正则表达式、源码文件路径（如 xxx.go / xxx.py）或内部私有函数名。务必把代码实现抽象“翻译”为清晰的设计动机、数学/算法公式、逻辑流程与工程取舍。',
        '2. 按独立子系统拆分章节（如文档解析、结构切片、混合检索与 RRF、重排与 MMR、上下文压缩、工具治理、长期记忆、多 Agent 协作、沙箱安全、RL 损失函数与优势估计、动态采样与在线蒸馏等），只为材料中有实质支撑的维度建章，绝不脑补原文未出现的参数数值。',
        '3. 每章 internalsSummary 必须采用结构化 Markdown 调研报告排版（350-650 字，精炼完整避免超长截断；JSON 字符串内用 \\n 换行，所有 LaTeX 公式的反斜杠务必双写，如 \\\\frac、\\\\sum、\\\\theta），包含以下小节（无对应内容可合并）：',
        '   - `#### 核心痛点与设计目标`（1-2 句直击工程矛盾）',
        '   - `#### 核心算法公式与参数模型`（打分/融合/归一化/衰减/淘汰/预算/损失公式必须用独立行 `$$ ... $$` LaTeX 数学公式写出，并用 Markdown 表格说明权重与阈值）',
        '   - `#### 设计逻辑与执行步骤`（用自然语言按 **Step 1 / Step 2 / Step 3** 讲清决策流转）',
        '   - `#### 直观推演示例`（用对比表或具体数值算例直观演示算法效果）',
        '   - `#### 工程权衡与降级边界`（异常兜底、降级策略与性能/成本取舍）',
        '4. codeOrConfigAnchors 填写 3-5 条人类可读的核心机制/公式/参数要点，不写源码路径或函数签名；若原文包含 === FILE: ... (URL: <url>) === 或 === PAGE: ... (URL: <url>) === 标记，请在 sourceUrl 填最相关的那个溯源链接。',
        '5. 每章提供 1-2 条可直接落地的简历工程化表述（resumeAngles）与 2 道直击设计逻辑与算法权衡的高频面试深挖题（interviewProbes）。',
        '请只返回合法 JSON 对象：',
        '{',
        '  "topics": [',
        '    {',
        '      "title": "精准的中文专题标题（含核心机制名，12-32 字）",',
        '      "sourceUrl": "该专题对应的最相关文档/源码 URL（可选）",',
        '      "keywords": ["用于检索触发的中英文关键词 6-12 个"],',
        '      "internalsSummary": "去代码化的结构化 Markdown 调研报告正文（含 #### 小节、$$ LaTeX 公式、Markdown 参数表、设计步骤、直观推演与工程边界）",',
        '      "codeOrConfigAnchors": ["3-5 条核心机制、公式或参数要点（不写文件路径或代码片段）"],',
        '      "resumeAngles": ["1-2 条可直接参考的简历工程化表述角度"],',
        '      "interviewProbes": ["2 道直击设计逻辑与算法权衡的高频面试深挖题"]',
        '    }',
        '  ]',
        '}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `目标框架：${params.frameworkName}`,
        params.sourceUrl ? `默认来源链接：${params.sourceUrl}` : '',
        `期望优先拆解覆盖的子系统维度（请为材料中有实质支撑的维度分别建卡，最多 ${maxTopics} 篇）：\n- ${dimensionsList.join('\n- ')}`,
        params.focusHint ? `用户补充关注重点：${params.focusHint}` : '',
        '',
        `原始官方文档 / 多文件源码内容：\n${params.rawContent.slice(0, 32000)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  function isMultiTopicContainer(val: unknown): boolean {
    if (Array.isArray(val)) {
      return val.some((item) => isRawDistilledTopic(item));
    }
    if (!isRecord(val)) return false;
    for (const key of ['topics', 'chapters', 'items', 'cards', 'modules', 'skills']) {
      const candidate = val[key];
      if (Array.isArray(candidate) && candidate.some((item) => isRawDistilledTopic(item))) {
        return true;
      }
    }
    return false;
  }

  const parsed = await chatCompletionJson(
    settings,
    messages,
    (val): val is unknown => isMultiTopicContainer(val),
    '多专题官方文档/源码 Skill 拆解',
    {
      temperature: 0.2,
      salvageFallback: (raw) => {
        const salvaged = salvageTruncatedJsonObjects(raw).filter((item) =>
          isRawDistilledTopic(item),
        );
        return salvaged.length > 0 ? { topics: salvaged } : null;
      },
    },
  );

  const rawList = extractRawTopicRecords(parsed);

  return rawList
    .slice(0, maxTopics)
    .map((item, idx) => normalizeDistilledTopic(item, params.frameworkName, params.sourceUrl, idx));
}
