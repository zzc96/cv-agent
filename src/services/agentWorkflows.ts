import { detectMentionedFrameworks, selectRelevantDepthGuidance } from '../domain/depthRubric';
import {
  BUILTIN_FRAMEWORK_SKILLS,
  retrieveFrameworkSkillContext,
} from '../domain/frameworkSkills';
import { projectBody, selectResumeContent } from '../domain/resumeContent';
import { TRACK_REGISTRY } from '../domain/tracks';
import type {
  AuditRecommendation,
  CoachMessage,
  CoachMode,
  EducationEntry,
  FrameworkKnowledgeTopic,
  FrameworkSkill,
  InterviewCategory,
  InterviewQA,
  JobDescription,
  LlmSettings,
  ProjectAudit,
  ProjectItem,
  ProjectStructuredDraft,
  ResumeDoc,
  TailoredSummaryDiff,
  TargetTrackId,
  WorkEntry,
} from '../domain/types';
import { detectPlatformFromUrl } from './jdExtractor';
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
    '1. 严禁无依据堆砌热词（如把普通业务强行包装成多智能体+知识图谱+强化学习+多模态）；宁可聚焦 2-3 个核心技术点讲透底层机制，绝不蜻蜓点水式平铺。',
    '2. 必须体现真实工程权衡（基线对比、延迟/TTFT、成本/Token、召回与精度取舍、异常降级与兜底、数据边界）。',
    '3. 用户未提供的量化数字（提升幅度、P99 耗时、QPS、样本量等）严禁编造，正文一律使用简短 [待核实] 占位，并把具体核对口径写入 metricsToVerify。',
    '4. 杜绝“负责开发”“参与优化”“取得了良好效果”等空泛动词，也禁止只列“显式状态机编排”“混合检索及重排”“Schema 校验、幂等键、限时重试”等抽象口号串烧，必须落到具体框架内部机制、数据结构或算法策略。',
    '5. 技术栈必须写具体工程组件名（如 Qdrant/Milvus、BGE-M3、bge-reranker-v2-m3、LangGraph、vLLM、Redis），禁止写“向量数据库”“大模型”“RAG”“Agent”等宽泛统称。',
    '6. 只有候选人提供的经历可作为事实。JD、知识库和示例仅供参考，缺少依据的技术选型、职责和上线结果用 [待核实] 标记，禁止当作已完成的工作。',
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

export function countDraftCharacters(draft: ProjectStructuredDraft): number {
  return [
    draft.background.trim(),
    draft.architecture.trim(),
    ...draft.challenges.map((c) => c.trim()),
    ...draft.outcomes.map((o) => o.trim()),
    draft.techStack.join(' / ').trim(),
  ]
    .filter(Boolean)
    .join('').length;
}

const DEPTH_CONTRAST_EXAMPLE = [
  '写法深浅对比（务必对齐右侧“深度简历写法”，严禁写成左侧“浅层口号串烧”）：',
  '- 浅写反例（禁止）：采用关键词与向量混合检索及重排；显式状态机编排，工具调用通过 Schema 校验、幂等键、限时重试兜底；按告警类型统计任务完成率与 P95 延迟 [待核实]。技术栈：RAG / 向量数据库 / 大模型',
  '- 深度正例（目标）：按 Markdown AST 标题树切分并独立抽取表格索引，采用父子块回溯（小块检索、父块回填）；BGE-M3 + BM25 双路召回后以动态 α 加权 RRF 融合，经 bge-reranker-v2-m3（ONNX 批推理）精排 Top-5 并设分数阈值拒答。基于 LangGraph 定制 TypedDict State + Checkpointer 持久化与 interrupt_before 高危操作断点审批，前置意图路由动态裁剪绑定工具（Dynamic Tool Binding），将 Pydantic 字段级校验错误回注模型限次自纠。成果：离线评测集 Recall@5 较纯向量基线提升 [待核实]，工具参数一次通过率提升至 [待核实]，P95 延迟压降至 [待核实]。技术栈：Python / LangGraph / Qdrant / BGE-M3 / bge-reranker-v2-m3 / FastAPI / Redis',
].join('\n');

function buildConcisenessRules(mode: ProjectConcisenessMode): string[] {
  if (mode === 'standard') {
    return [
      '篇幅与密度约束（深度主力版）：总字数控制在 320-440 字，聚焦 2-3 个贴合目标 JD 的核心技术点把底层机制写透，删除一切空泛套话。',
      '请只返回一个合法 JSON 对象：',
      '{',
      '  "background": "1 句短句（35-60 字），写清业务场景、关键工程约束（权限/延迟/成本/数据规模）与个人职责边界",',
      '  "architecture": "2-3 句高密度短句（110-160 字），写清核心数据流、具体框架内部机制（如切片索引结构、双路融合权重策略、图状态机/Reducer/Checkpointer 或微调注入层/推理引擎）与对比基线的权衡",',
      '  "challenges": ["严格 2-3 条，每条 55-85 字，严格写清 线上瓶颈/现象 -> 底层根因 -> 具体框架或算法机制改造 -> 权衡与兜底边界（禁止口号串烧）"],',
      '  "outcomes": ["严格 2 条，每条 35-55 字，必须写成【基线对比下的结果变化】句式（如较基线 Recall@5 提升 [待核实]、P95 延迟压降至 [待核实]），严禁写成“按 XX 统计/监控了 YY 指标”的统计计划"],',
      '  "techStack": ["5-8 项具体可落地组件名（如 LangGraph、Qdrant、BGE-M3、bge-reranker-v2-m3、vLLM、Redis），严禁出现 向量数据库/大模型/RAG/Agent 等大类统称"],',
      '  "metricsToVerify": ["需要候选人面试前核实或替换为真实数据的具体条目与口径（不放入简历正文）"]',
      '}',
    ];
  }

  return [
    '篇幅与密度硬约束（精炼紧凑版）：全项正文总字数控制在 210-290 字内，聚焦最核心的 2 个底层机制打透，保留具体框架/算法机制与组件名，绝不为了省字数退化成抽象口号。',
    '请只返回一个合法 JSON 对象：',
    '{',
    '  "background": "严格 1 句短句（30-50 字），直给业务场景、约束与个人职责",',
    '  "architecture": "1-2 句短句（70-110 字），直给具体框架/检索/微调内部机制与 1 处基线权衡",',
    '  "challenges": ["严格 2 条，每条 45-65 字，写清 具体瓶颈 -> 具体底层机制改造与权衡"],',
    '  "outcomes": ["严格 1-2 条，每条 25-45 字，写清相对基线的变化结果 + 简短 [待核实]，严禁写成“统计/监控了某指标”的计划句式"],',
    '  "techStack": ["4-6 项具体工程组件名，严禁写 向量数据库/大模型/RAG 等大类统称"],',
    '  "metricsToVerify": ["把需要候选人面试前核对的具体数字与口径列在这里（不写入简历正文）"]',
    '}',
  ];
}

export async function expandProjectWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    conciseness?: ProjectConcisenessMode;
    skillContext?: FrameworkSkillContextInput;
  },
): Promise<ProjectStructuredDraft> {
  const mode: ProjectConcisenessMode = params.conciseness ?? 'standard';
  const isNameOnly = params.project.source === 'added_by_name' && !params.project.originalText.trim();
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
        '你是一名一线大厂 AI/算法架构师兼资深技术面试官，擅长写出让面试官一眼看出候选人吃透框架底层原理与工程权衡的高密度 A4 简历条目。',
        buildTrackGuardrails(params.track),
        '',
        depthGuidance.promptBlock,
        ...(skillPromptBlock ? ['', skillPromptBlock] : []),
        '',
        DEPTH_CONTRAST_EXAMPLE,
        '',
        isNameOnly
          ? '当前场景：用户仅提供了一个新项目名称（及少量补充说明）。请结合候选人技术栈、目标 JD 与已挂载的官方框架技术知识库，挑选最贴合本项目的 2-3 个核心技术柱写透底层实现与权衡，拒绝把 5-6 个概念浅浅过一遍。凡未提供的量化数字，在正文用简短 [待核实] 占位，并将核对口径写入 metricsToVerify。'
          : '当前场景：基于用户原简历中的项目经历进行专业深化与重写。严禁篡改原项目基本事实，保留用户已给出的真实指标；结合已挂载的官方框架知识库把原文偏泛化的表述升级为能经得起 3 轮深挖的具体框架机制与工程取舍，缺失的量化指标用简短 [待核实] 标注。',
        ...buildConcisenessRules(mode),
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        formatResumeContext(params.resume),
        '',
        formatJdContext(params.jd),
        '',
        `目标项目名称：${params.project.name}`,
        params.project.companyOrContext ? `所属公司/场景：${params.project.companyOrContext}` : '',
        params.project.role ? `担任角色：${params.project.role}` : '',
        params.project.period ? `时间段：${params.project.period}` : '',
        params.project.userHint ? `用户补充提示（优先遵循其中提到的框架与约束）：${params.project.userHint}` : '',
        params.project.audit?.suggestedAngle ? `诊断建议切入点：${params.project.audit.suggestedAngle}` : '',
        params.project.originalText.trim()
          ? `原简历项目文本：\n${params.project.originalText}`
          : '（该项目由用户按项目名称新增，原简历中无原文。）',
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawProjectDraft, '项目经历深度补全与优化', {
    temperature: 0.3,
  });

  const maxChallenges = mode === 'concise' ? 2 : 3;
  const maxOutcomes = 2;
  const maxTechStack = mode === 'concise' ? 6 : 8;

  return {
    background: asString(parsed.background),
    architecture: asString(parsed.architecture),
    challenges: asStringArray(parsed.challenges).slice(0, maxChallenges),
    outcomes: asStringArray(parsed.outcomes).slice(0, maxOutcomes),
    techStack: asStringArray(parsed.techStack).slice(0, maxTechStack),
    metricsToVerify: asStringArray(parsed.metricsToVerify),
  };
}

export async function deepenProjectDraftWithLlm(
  settings: LlmSettings,
  params: {
    project: ProjectItem;
    track: TargetTrackId;
    resume: ResumeDoc | null;
    jd: JobDescription | null;
    draft: ProjectStructuredDraft;
    skillContext?: FrameworkSkillContextInput;
  },
): Promise<ProjectStructuredDraft> {
  const projectWithDraft = { ...params.project, optimizedDraft: params.draft };
  const depthGuidance = selectRelevantDepthGuidance(params.track, params.jd, projectWithDraft);
  const skillPromptBlock = buildFrameworkSkillPromptBlock(
    params.skillContext,
    params.jd,
    projectWithDraft,
  );

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名一线大厂资深 AI/算法技术面试官。你的任务是对一份偏浅、偏泛化的项目草稿做「底层原理与框架深度重构」，让招聘方能直接看到候选人对 JD 所要求技术栈的底层掌控力。',
        buildTrackGuardrails(params.track),
        '',
        depthGuidance.promptBlock,
        ...(skillPromptBlock ? ['', skillPromptBlock] : []),
        '',
        DEPTH_CONTRAST_EXAMPLE,
        '',
        '深度重构硬性要求：',
        '1. 逐句排查草稿中的抽象口号（如“显式状态机编排”“混合检索及重排”“Schema 校验、幂等键、限时重试”“LoRA 微调小模型”），替换为具体框架内部机制、数据结构、算法/参数调优策略与工程权衡，优先对齐目标 JD 与已挂载官方框架知识库中的真实机制。',
        '2. 聚焦 2-3 个最核心的技术点往深写透，删去泛泛而谈的边角功能描述，不靠堆概念充数。',
        '3. 将 techStack 中所有宽泛类别名（向量数据库、大模型、RAG、Agent、缓存等）替换为具体工程组件名（5-8 项）。',
        '4. 将 outcomes 中所有“按 XX 统计/监控/拆解了 YY 指标”的伪成果，改写为「基线对比下的结果变化 + [待核实]」句式。',
        '5. 严格保留原草稿中的真实业务背景、职责边界和已核实数字，总字数控制在 320-440 字，信息密度极高、不写水话。',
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
        `待深化的当前草稿（JSON）：\n${JSON.stringify(params.draft, null, 2)}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  const parsed = await chatCompletionJson(settings, messages, isRawProjectDraft, '项目经历底层原理深化', {
    temperature: 0.25,
  });

  return {
    background: asString(parsed.background),
    architecture: asString(parsed.architecture),
    challenges: asStringArray(parsed.challenges).slice(0, 3),
    outcomes: asStringArray(parsed.outcomes).slice(0, 2),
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
  },
): Promise<ProjectStructuredDraft> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是一名资深技术简历精修编辑。你的唯一任务是在不丢失具体框架底层机制、核心算法参数策略、工程权衡和真实数据的前提下，把一段偏长的项目草稿压成极度精炼的 A4 简历条目。',
        buildTrackGuardrails(params.track),
        '压缩硬规则：',
        '- 全项正文总字数压到 180-250 字内，砍掉背景铺垫、连接词、重复主语和空泛修饰，但必须保留具体机制名（如父子索引、BM25+RRF、Cross-Encoder、Checkpointer、vLLM 等）与具体组件名，严禁退化成抽象口号。',
        '- background：1 句短句（25-45 字）。',
        '- architecture：1-2 句短句（60-95 字），保留最核心底层机制与 1 个选型权衡。',
        '- challenges：最多 2 条，每条 1 句短句（35-55 字）。',
        '- outcomes：1-2 条，每条 1 句短句（25-45 字），保留变化方向句式；如果正文里有冗长的 [待核实: ...] 解释，一律压缩为简短 [待核实]，把核对说明保留在 metricsToVerify 里。',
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

  return {
    background: asString(parsed.background),
    architecture: asString(parsed.architecture),
    challenges: asStringArray(parsed.challenges).slice(0, 2),
    outcomes: asStringArray(parsed.outcomes).slice(0, 2),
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
      ? `${p.optimizedDraft.background}\n${p.optimizedDraft.architecture}`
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
  return [header.join(' | '), detail || '仅有项目名称或基本信息，先询问实际职责与做法。'].join('\n');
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

  const systemContent = [
    rolePrompt,
    INTERVIEW_FACTS,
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
