import { createDefaultLayoutProfile, normalizeLayoutProfile } from '../domain/layoutDefaults';
import { lintProjectDraft } from '../domain/realismCheck';
import { DEFAULT_LLM_SETTINGS } from '../domain/tracks';
import type {
  CoachMessage,
  CoachMode,
  FrameworkSkill,
  GithubProjectAnalysisSummary,
  InterviewQA,
  JobDescription,
  LlmSettings,
  ProjectAudit,
  ProjectBlueprint,
  ProjectItem,
  ProjectSpokenPitch,
  ProjectStructuredDraft,
  ResumeDoc,
  ResumeLayoutProfile,
  TailoredSummaryDiff,
  TargetTrackId,
  WorkspaceState,
  WorkspaceStep,
} from '../domain/types';
import { extractLayoutFromText } from '../services/layoutExtractor';

export const STORAGE_KEY = 'cv_agent_workspace_v1';

export type WorkspaceAction =
  | { type: 'UPDATE_SETTINGS'; patch: Partial<LlmSettings> }
  | { type: 'SET_STEP'; step: WorkspaceStep }
  | { type: 'SET_TRACK'; track: TargetTrackId }
  | {
      type: 'SET_ORIGINAL_RESUME';
      resume: ResumeDoc;
      projects: ProjectItem[];
      layoutProfile?: ResumeLayoutProfile;
    }
  | { type: 'UPDATE_LAYOUT_PROFILE'; patch: Partial<ResumeLayoutProfile> }
  | { type: 'UPDATE_RESUME_PROFILE'; patch: Partial<ResumeDoc['profile']> }
  | { type: 'UPDATE_RESUME_DOC'; patch: Partial<Omit<ResumeDoc, 'profile'>> }
  | { type: 'ADD_JD'; jd: JobDescription; select?: boolean }
  | { type: 'UPDATE_JD'; id: string; patch: Partial<JobDescription> }
  | { type: 'REMOVE_JD'; id: string }
  | { type: 'SELECT_JD'; id: string | null }
  | {
      type: 'ADD_PROJECT_BY_NAME';
      id?: string;
      name: string;
      companyOrContext?: string;
      period?: string;
      role?: string;
      userHint?: string;
      originalText?: string;
      repoUrl?: string;
      githubAnalysis?: GithubProjectAnalysisSummary | null;
    }
  | {
      type: 'UPDATE_PROJECT_META';
      projectId: string;
      patch: Partial<
        Pick<
          ProjectItem,
          'name' | 'companyOrContext' | 'period' | 'role' | 'userHint' | 'originalText' | 'repoUrl' | 'githubAnalysis'
        >
      >;
    }
  | { type: 'REMOVE_PROJECT'; projectId: string }
  | { type: 'APPLY_PROJECT_AUDITS'; audits: Record<string, ProjectAudit> }
  | { type: 'SET_PROJECT_DECISION'; projectId: string; decision: 'keep' | 'drop' }
  | {
      type: 'UPDATE_PROJECT_DRAFT';
      projectId: string;
      draft: ProjectStructuredDraft;
      blueprint?: ProjectBlueprint | null;
    }
  | { type: 'UPDATE_PROJECT_BLUEPRINT'; projectId: string; blueprint: ProjectBlueprint | null }
  | { type: 'SET_PROJECT_INTERVIEW_QAS'; projectId: string; qas: InterviewQA[] }
  | { type: 'SET_PROJECT_SPOKEN_PITCH'; projectId: string; pitch: ProjectSpokenPitch | null }
  | { type: 'SET_TAILORED_DIFF'; diff: TailoredSummaryDiff | null }
  | { type: 'SET_COACH_MODE'; mode: CoachMode }
  | { type: 'APPEND_COACH_MESSAGE'; threadKey: string; message: CoachMessage }
  | { type: 'CLEAR_COACH_THREAD'; threadKey: string }
  | { type: 'UPSERT_CUSTOM_SKILL'; skill: FrameworkSkill; mode?: 'append' | 'replace' }
  | { type: 'REMOVE_CUSTOM_SKILL'; skillId: string; keepFlags?: boolean }
  | { type: 'REMOVE_CUSTOM_SKILL_TOPIC'; skillId: string; topicId: string }
  | { type: 'TOGGLE_PIN_SKILL'; skillId: string }
  | { type: 'TOGGLE_DISABLE_SKILL'; skillId: string }
  | { type: 'LOAD_DEMO' }
  | { type: 'IMPORT_WORKSPACE'; state: WorkspaceState }
  | { type: 'RESET_WORKSPACE' };

export function createInitialState(): WorkspaceState {
  return {
    version: 1,
    activeStep: 'intake',
    targetTrack: 'llm_app',
    settings: { ...DEFAULT_LLM_SETTINGS },
    originalResume: null,
    layoutProfile: createDefaultLayoutProfile(),
    jds: [],
    activeJdId: null,
    projects: [],
    tailoredDiff: null,
    coachMode: 'explain',
    coachThreads: {},
    customSkills: [],
    pinnedSkillIds: [],
    disabledSkillIds: [],
  };
}

export function createDemoState(): WorkspaceState {
  const demoRagDraft: ProjectStructuredDraft = {
    background:
      '面向企业内部 400+ 运维与售后支持人员构建工单与技术文档问答系统，解决传统关键词搜索在跨文档排障、参数表格查询和工单流转场景下命中率低的问题；本人负责检索链路、工具路由编排与离线评测体系。',
    architecture:
      '采用「确定性路由 + 混合检索 + 受控工具调用」架构：离线端按标题层级与表格结构切分 Markdown/PDF 并保留父块上下文；在线端先用轻量分类模型判断意图，知识问答走 BM25 + BGE 向量双路召回与 Cross-Encoder 精排，工单查询/状态核验走带参数 Schema 校验的 Tool Calling，并设置最大步数熔断与置信度不足拒答兜底，相比纯 ReAct 循环显著降低 P99 延迟与 Token 成本。',
    challenges: [
      'PDF 参数对照表与跨页配置段切分后语义断裂导致召回缺失：对比固定 512 Token 切分基线，引入版面解析 + 表格 Markdown 化 + 父子索引回溯策略，在 300 条内部黄金评测集上 Recall@5 从 68% 提升至 85% [待核实: 请确认实际评测集条数与 Recall@5 数值]。',
      '高并发时段长上下文直调大模型导致 TTFT 飙升与成本不可控：通过高频问答语义缓存、简单意图小模型路由和上下文 Token 预算截断，将 P95 首字延迟压降至 1.1s 以内，单次请求平均 Token 消耗下降约 38% [待核实: 请核对线上压测 P95 TTFT 与成本降幅]。',
      '工具调用偶发参数幻觉或下游工单接口超时：在工具层增加 JSON Schema 强校验、错误结构化回传二次纠错和 3 秒超时降级至只读检索模式，避免死循环与误写操作。',
    ],
    outcomes: [
      '上线覆盖 3 个核心业务线支持团队，内部工单首次排查平均耗时缩短约 25% [待核实: 请替换为团队统计的实际工单排查耗时变化]。',
      '建立包含 300 条真实历史工单与难例的自动化评测集（覆盖召回率、引用忠实度 Faithfulness 与工具参数准确率），支撑每次 Prompt/检索改版灰度发布。',
    ],
    techStack: ['Python', 'FastAPI', 'BM25 + Qdrant', 'BGE-M3 / Reranker', 'Tool Calling', 'RAG Eval'],
    metricsToVerify: [
      '黄金评测集条数（300 条）与 Recall@5 从 68% 提升至 85% 的具体基线口径',
      '线上 P95 首字延迟（1.1s）与 Token 成本降幅（38%）的实际监控值',
      '工单首次排查耗时缩短 25% 的统计周期与样本范围',
    ],
  };

  const demoRagQAs: InterviewQA[] = [
    {
      id: 'demo_qa_1',
      category: 'architecture_tradeoff',
      question: '这个系统里你们为什么选「确定性意图路由 + 受控工具调用」，而不是直接上全自主的 ReAct / 多智能体循环？',
      interviewerIntent: '考察候选人是否真正做过生产级 Agent 架构权衡，而不是盲目套用框架概念。',
      answerFramework: '先给业务约束结论 -> 对比纯 ReAct 基线暴露的问题 -> 说明折中方案的边界与收益 -> 说明什么场景才需要多步自主循环。',
      spokenAnswer:
        '我们早期原型确实测过单 Agent 的 ReAct 循环，但在售后工单场景下很快就遇到三个现实问题：第一，80% 的高频提问其实就是查技术手册或查单张工单状态，走多步思考白白多花 2-3 秒首字延迟和双倍 Token；第二，遇到文档里没有的冷门问题时，自主循环容易反复改写 Query 陷入空转；第三，工单写操作有权限风险。所以我们改成前置轻量路由把确定性场景分流出来，只在需要跨源核验的复杂排障里启用受控工具调用，同时加上最大步数熔断和 Schema 参数校验。这样成本和 P99 延迟都可控，后续如果确实出现开放式长链路任务，再在特定路由分支里放开多步规划。',
      followUpQuestions: [
        '前置意图分类器本身分错了怎么办？怎么设计兜底？',
        '如果后面工具数量从 5 个涨到 50 个，你们的工具选择准确率会下降，怎么演进？',
      ],
      redFlags: [
        '回答“因为多智能体太复杂/没时间写”，没有从延迟、成本、可控性角度给出工程对比',
        '为了显得高级强行说“我们也做了多智能体协同”，却讲不出各 Agent 状态如何同步与评测',
      ],
    },
    {
      id: 'demo_qa_2',
      category: 'evaluation_badcase',
      question: '线上用户反馈“系统胡说八道”时，你怎么快速定位到底是文档切分、召回、精排还是大模型生成环节的问题？',
      interviewerIntent: '考察 RAG/LLM 应用开发最核心的归因能力与可观测性实践。',
      answerFramework: '全链路日志留痕 -> 逐层二分排查（切分/召回 -> 精排 -> 上下文截断 -> 生成忠实度） -> 举一个真实 Badcase 修复闭环。',
      spokenAnswer:
        '我们线上每条请求都会把中间产物按 trace_id 落盘，包括改写后的 Query、BM25 和向量各自召回的 Top20 片段、Rerank 后的 Top5、实际拼进 Prompt 的上下文以及最终输出。收到 Badcase 后我一般分三步二分排查：先看正确答案有没有出现在向量库的切分块里，如果压根被切碎了（比如跨页参数表丢了表头），那就是离线解析和切分问题；如果块在库里但没进 Top20，就是 Query 表达偏差或混合检索权重问题；如果进了 Top20 但没进 Top5，重点查 Reranker 或父子块长度；如果 Top5 里明明有正确依据但模型还是答偏，就属于生成幻觉或 Prompt 冲突，需要加强引用溯源约束或调整拒答阈值。排查完的典型 Badcase 都会脱敏回流到黄金评测集里防止回归。',
      followUpQuestions: [
        '你们的 Faithfulness（忠实度）指标是怎么自动算的？LLM-as-a-Judge 自身偏差怎么校准？',
        '文档知识库每天都在更新，怎么做增量索引并避免查到过期版本？',
      ],
      redFlags: [
        '只说“调了 Prompt”或“换了更强的模型”，没有按检索链路逐层归因',
        '说不清离线评测集是怎么构造的，或者宣称“加上 RAG 后彻底消除了幻觉”',
      ],
    },
  ];

  const demoResume: ResumeDoc = {
    profile: {
      name: '林屿',
      contact: '上海 | 138-0000-1234 | linyu.ai@example.com | github.com/linyu-demo',
      targetTitle: 'AI 算法 / 大模型应用与 Agent 研发工程师',
      yearsOfExperience: '4年经验',
      summary:
        '4 年算法与 AI 工程落地经验，先后负责电商搜索相关性排序与企业级 RAG / 工具调用问答系统。熟悉检索排序、评测体系建设与高可用推理链路优化，注重以业务指标和工程约束驱动技术选型。',
    },
    education: [
      {
        id: 'demo_edu_1',
        school: '华东理工大学',
        degree: '硕士',
        major: '计算机科学与技术',
        period: '2018.09 - 2021.06',
        highlights: '研究方向：信息检索与文本匹配',
      },
    ],
    skills: [
      'Python',
      'PyTorch',
      'LightGBM',
      'FastAPI',
      'RAG / 混合检索',
      'Tool Calling / Agent 编排',
      'Qdrant / Elasticsearch',
      'BGE / Cross-Encoder',
      'SQL',
      'Docker',
      'SpringBoot',
      '微信小程序',
    ],
    workExperiences: [
      {
        id: 'demo_work_1',
        company: '星云智服科技',
        role: '高级算法与大模型应用工程师',
        period: '2023.03 - 至今',
        summary: '负责企业售后与运维场景的知识检索问答及工单辅助 Agent 研发与线上效果迭代。',
      },
      {
        id: 'demo_work_2',
        company: '某垂类电商平台',
        role: '搜索算法工程师',
        period: '2021.07 - 2023.02',
        summary: '负责主搜相关性打分、长尾 Query 改写与离线/在线一致性特征管道建设。',
      },
    ],
    extraNotes: '内部技术分享《RAG 离线评测与 Badcase 归因实践》主讲人。',
    rawText:
      '林屿 | AI 算法 / 大模型应用与 Agent 研发工程师 | 4年经验\n项目经历：\n1. 企业级工单与文档智能检索问答系统\n2. 电商搜索相关性排序与意图改写优化\n3. 校园二手书交易小程序',
  };

  const demoJd: JobDescription = {
    id: 'demo_jd_1',
    title: '大模型 Agent 应用开发工程师',
    company: '某企业服务 SaaS AI 团队',
    salary: '35k-55k·15薪',
    location: '上海',
    platform: 'boss',
    source: 'manual',
    sourceUrl: '',
    rawText:
      '岗位职责：\n1. 负责企业级知识库 RAG 与多工具调用 Agent 系统架构设计与工程落地；\n2. 优化复杂文档解析、混合检索与 Rerank 效果，建立自动化评测集与 Badcase 归因闭环；\n3. 解决 Agent 编排中的参数幻觉、超时降级、上下文管理与成本延迟控制问题。\n任职要求：\n1. 3年以上 Python/后端或算法工程经验，具备真实生产级 RAG 或 Agent 上线经历；\n2. 熟悉 Embedding、BM25、Reranker、Tool Calling/MCP 及常见编排模式；\n3. 具备严谨的工程思维，能做清晰的技术选型权衡与线上问题排查；有搜索/推荐/NLP 背景加分。',
    mustHaveSkills: [
      'Python / FastAPI',
      'RAG 混合检索与 Rerank',
      'Tool Calling / Agent 状态编排',
      '自动化评测集与 Badcase 归因',
      '成本与延迟优化',
    ],
    niceToHaveSkills: ['MCP 协议', '搜索/推荐排序背景', '非结构化 PDF/表格解析'],
    domainKeywords: ['企业知识库', '工具调用', '幻觉治理', '轨迹评测', '降级兜底'],
    responsibilities: [
      '负责企业级知识库 RAG 与受控工具调用 Agent 系统架构设计与落地',
      '优化复杂文档解析、混合检索与精排效果，建立评测集与 Badcase 闭环',
      '治理工具参数幻觉、超时降级、上下文预算与 TTFT/Token 成本',
    ],
    suggestedTrack: 'agent',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const demoRagBlueprint: ProjectBlueprint = {
    storyArc:
      '售后支持团队文档分散且历史工单未结构化、冷启动无专家精标问答对：v0 先用历史已结案工单自动抽样构建 300 条评测集，跑通固定分块 + 纯向量基线；暴露出跨页参数表召回断裂与纯 ReAct 延迟飙升后，v1 改为版面/表格 Markdown 化 + 父子索引与 BM25/BGE-M3 混合精排，并以前置轻量意图路由分流高频查单与知识问答；v2 补齐语义缓存、工具 Schema 强校验与 3 秒超时降级只读检索，兼顾召回、TTFT 与写操作安全。',
    problemAndConstraints:
      '400+ 售后与运维支持人员跨多版本 PDF/Markdown 手册排障，工单接口存在严格写权限约束，高峰期要求 P95 首字延迟压在 1.1s 内且单次调用成本可控；冷启动阶段无法抽调一线专家人工写数千条标准问答对。',
    dataGrounding: {
      rawDataSources: [
        '历史已结案售后工单（含原始提问、最终排查结论与引用手册编号）',
        '产品技术手册与参数对照表（Markdown / 跨页 PDF）',
        '线上问答 trace 日志（含改写 Query、召回片段与支持人员采纳/点踩反馈）',
      ],
      labelOrEvalStrategy:
        '不依赖大规模专家手工标注：先从历史高复现已结案工单中自动清洗抽取「问题 → 对应手册段落/工单号」银标候选，再由资深支持工程师按业务线抽检校准出 300 条黄金评测集，上线后按线上点踩与拒答日志每周增量回流难例。',
      coldStartPath:
        'Day-1 先以只读检索模式上线给 20 名种子支持人员试跑，强制返回原始手册引用页码与“一键报错/采纳”按钮，2 周内收集真实高频提问与错检片段，完成双路权重与拒答阈值标定后再放量。',
    },
    evolutionStages: [
      {
        stage: 'v0 冷启动基线（固定分块 + 纯向量 + ReAct 原型）',
        triggerBottleneck: '冷启动需在 2 周内验证端到端检索与查单可行性，先用最简链路跑出基线指标与真实 Badcase 分布。',
        solutionDesign: '按固定 512 Token 切分文档入 Qdrant，接入单 Agent ReAct 循环调用检索与工单查询工具，并记录全链路 trace_id 中间产物。',
        tradeoffAndGuardrail: '基线暴露三大硬伤：跨页参数表被切碎（Recall@5 仅 68%）、80% 简单查单走多步 ReAct 白耗 2-3s 首字延迟、工具参数偶发幻觉。',
      },
      {
        stage: 'v1 检索与控制流破局（父子索引 + 混合精排 + 确定性路由）',
        triggerBottleneck: 'v0 在表格类问题召回缺失且纯 ReAct 循环对确定性高频场景延迟与 Token 成本失控。',
        solutionDesign: '离线改用版面解析 + 表格 Markdown 化 + 父子索引（小块召回、父块回填）；在线以轻量意图分类路由把纯知识问答与工单核验分流，知识分支走 BM25 + BGE-M3 双路召回与 Cross-Encoder 精排，工具分支做受控单步/限步调用。',
        tradeoffAndGuardrail: '放弃全自主多智能体以换取确定性与 P99 延迟可控；前置路由误判时允许低置信度回落混合检索分支兜底。',
      },
      {
        stage: 'v2 高并发成本治理与故障熔断',
        triggerBottleneck: '放量覆盖 3 条业务线后，高峰时段长上下文直调导致 TTFT 飙升，下游工单接口偶发超时引发 Agent 空转。',
        solutionDesign: '增加高频问答语义缓存与上下文 Token 预算截断；工具层强制 Pydantic/JSON Schema 校验，将字段级报错结构化回注给模型限次自纠，下游超过 3 秒直接降级只读检索。',
        tradeoffAndGuardrail: '严格限制最大步数熔断与拒答置信度阈值，宁可明确拒答也不输出无依据猜测。',
      },
    ],
    reproducibility: {
      inputOutputContract:
        '售后问题与产品线上下文 → 前置轻量意图路由 → [知识问答分支：Metadata 过滤 + BM25/BGE-M3 双路召回 + Cross-Encoder 精排 → 带溯源生成 | 工单核验分支：Schema 约束的限步工具调用] → 输出带引用依据、置信度与降级状态的排障结论。',
      keySteps: [
        '数据与评测构建：从历史已结案工单抽取「问题 → 引用手册段落」银标候选，由支持骨干按四类场景均衡抽检校准出 300 条黄金评测集。',
        '文档加工与索引设计：版面解析 + 表格 Markdown 化，按标题层级建立父块（800-1000 Token）与子块（200-300 Token）双向映射，并写入产品线/版本元数据。',
        '混合检索与精排策略：先按产品线前置过滤，再融合 BM25 与 BGE-M3 粗排 Top-20，由 bge-reranker-v2-m3 精排至 Top-5，并标定低分拒答阈值。',
        '受控路由与 Agent 护栏：前置轻量分类器将高频单步问答与跨源工单核验分流，工具分支限制最大步数、做参数校验与超时降级只读检索。',
        '离线评测与 Badcase 归因：按「片段入库 → 粗排召回 → 精排截断 → 生成忠实度」四层切片定位失败原因，持续将难例回流评测集。',
      ],
      verificationProtocol:
        '每次改版先在 300 条黄金集上按「参数表 / 多跳排障 / 工单查询 / 无答案拒答」四类切片对比 Recall@5、Faithfulness 与工具参数一次通过率，线上跟踪 P95 TTFT、拒答率与首次排查耗时变化。',
    },
    sanityChecks: [
      {
        assumption: '离线 300 条黄金评测集怎么来的，没有大规模专家标注怎么保证可信？',
        realityRisk: '如果声称靠专家纯手写几千条标注集，现实中售后支持团队根本抽不出人力，面试官会立刻追问标注成本与周期。',
        mitigation: '利用历史已结案工单中天然存在的“问题-排查结论-手册编号”做银标候选，专家仅做抽检校准与难例增补，标注人天可控。',
      },
      {
        assumption: '为什么不直接上多智能体或纯 ReAct 循环？',
        realityRisk: '80% 高频请求是单步查手册或查单，纯 ReAct 空耗 2-3s 首字延迟且冷门问题容易陷入改写死循环。',
        mitigation: '用确定性前置路由覆盖高频可控路径，只在跨源核验分支启用限步受控工具调用，并配最大步数熔断与 3s 降级。',
      },
    ],
    reproducibleGuideMarkdown: [
      '### 1. 整体技术架构与核心数据流',
      '系统围绕「确定性前置路由 + 高精度混合 RAG + 受控限步工具调用」设计，将 80% 单步手册查询与 20% 跨源工单核验分流，避免纯 ReAct 循环带来的延迟与步数失控；核心数据流为：用户问题与产品线上下文 → 意图路由 → 知识检索精排或受控工具分支 → 置信度门控与带溯源生成。',
      '',
      '### 2. 数据处理、样本构造与知识加工',
      '| 数据资产 | 原始来源 | 加工与构造逻辑 | 防偏差/防误召回措施 |',
      '| --- | --- | --- | --- |',
      '| 知识库索引 | 多版本 PDF/Markdown 手册 | 版面解析 + 跨页表格 Markdown 化 + 父子块映射（小块召回、父块回填） | 写入产品线与版本号 Metadata，召回前硬过滤 |',
      '| 300 条黄金评测集 | 历史已结案高频工单 | 抽取「问题 → 引用手册段落」银标候选，再由支持骨干抽检校准 | 按参数表/多跳排障/查单/无答案四类均衡切片 |',
      '',
      '### 3. 核心 RAG 检索与 Agent 控制流设计',
      '1. **双路混合召回与精排**：按产品线过滤后取 BM25 与 BGE-M3 向量各 Top-20 做归一化融合，交 `bge-reranker-v2-m3` 精排至 Top-5；最高精排分低于标定阈值时直接触发拒答，防止模型硬编。',
      '2. **前置意图路由权衡**：轻量分类器优先识别确定性查手册与查单路径，低置信度样本自动回落混合检索分支兜底，兼顾吞吐与召回上限。',
      '3. **受控工具调用与异常降级**：工具参数走强 Schema 校验，字段报错结构化回注给模型限次自纠（最多 2 次）；同时引入高频问答语义缓存与上下文 Token 预算截断，下游超时直接降级只读检索。',
      '',
      '### 4. 离线评测体系与 Badcase 归因逻辑',
      '- 在 300 条黄金集上按场景切片评估 **Recall@5 / Faithfulness / 工具参数一次通过率 / P95 TTFT**；',
      '- 误答按「切片是否在库 → 是否进粗排 Top-20 → 是否进精排 Top-5 → 生成是否违背证据」四步二分归因，每周将高频错检样本脱敏回流黄金集防回归。',
    ].join('\n'),
    generatedAt: '2026-01-01T00:00:00.000Z',
  };

  const projects: ProjectItem[] = [
    {
      id: 'demo_proj_rag',
      name: '企业级工单与文档智能检索问答系统',
      companyOrContext: '星云智服科技',
      period: '2023.06 - 至今',
      role: '核心算法与架构研发',
      source: 'original',
      userHint: '重点突出确定性路由 vs ReAct 的权衡，以及 PDF 表格切分和评测闭环。',
      originalText:
        '基于向量库和大模型搭建企业内部工单文档问答系统。负责文档解析、BM25+向量混合检索、Rerank 和工单查询工具接入，优化了检索召回和延迟，搭建了评测集。',
      decision: 'keep',
      audit: {
        recommendation: 'keep',
        fitScore: 93,
        rationale: '与目标岗位核心职责高度一致，涵盖混合检索、受控工具调用、评测集与延迟治理。',
        riskIfKept: '需确认评测集样本量、Recall@5 与 TTFT 指标的真实口径，面试必定深挖。',
        suggestedAngle: '强调确定性路由与受控 Tool Calling 的边界划分，以及表格解析失真治理。',
      },
      blueprint: demoRagBlueprint,
      optimizedDraft: demoRagDraft,
      realismFindings: lintProjectDraft(demoRagDraft, '企业级工单与文档智能检索问答系统'),
      interviewQAs: demoRagQAs,
    },
    {
      id: 'demo_proj_search',
      name: '电商搜索相关性排序与长尾 Query 改写',
      companyOrContext: '某垂类电商平台',
      period: '2021.08 - 2023.02',
      role: '搜索算法工程师',
      source: 'original',
      userHint: '',
      originalText:
        '针对电商主搜长尾词无结果率高的问题，结合用户点击日志构建双塔语义召回与 LightGBM 粗精排特征，修复了离线特征穿越问题，线上 A/B 搜索点击转化率（CVR）提升 3.2%，长尾无结果率下降 18%。',
      decision: 'keep',
      audit: {
        recommendation: 'rewrite',
        fitScore: 81,
        rationale: '扎实的搜索召回/精排与离线在线一致性经验是 JD 明确提到的加分项，能证明底层检索基本功。',
        riskIfKept: '若篇幅过长且不与检索/重排方法论关联，容易让面试官觉得偏传统业务。',
        suggestedAngle: '提炼“检索召回 + 精排特征 + A/B 评测归因”的可迁移能力，为大模型 RAG 检索能力背书。',
      },
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    },
    {
      id: 'demo_proj_crud',
      name: '校园二手书交易小程序',
      companyOrContext: '高校课程设计',
      period: '2020.03 - 2020.06',
      role: '全栈开发',
      source: 'original',
      userHint: '',
      originalText:
        '基于 SpringBoot + MySQL + 微信小程序开发校园二手书发布、检索与订单管理功能，负责开发后端接口与数据库表设计，取得了良好效果。',
      decision: 'pending',
      audit: {
        recommendation: 'drop_candidate',
        fitScore: 18,
        rationale: '6 年前的高校 CRUD 课程项目，与 4 年经验的大模型/Agent 工程师定位严重脱节。',
        riskIfKept: '稀释简历专业度并占用宝贵篇幅，容易引发面试官对候选人项目含金量的质疑。',
        suggestedAngle: '建议确认剔除，把版面留给核心 RAG/Agent 架构权衡与搜索排序项目。',
      },
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    },
  ];

  const tailoredDiff: TailoredSummaryDiff = {
    originalSummary: demoResume.profile.summary,
    updatedSummary:
      '4 年搜索算法与大模型应用工程落地经验，兼具传统检索排序（双塔召回、LightGBM 精排、A/B 实验）与生产级 RAG / 受控 Agent 架构实战。擅长复杂文档解析、混合检索与 Rerank 优化、Tool Calling 稳定性治理及自动化评测闭环，注重延迟、成本与业务指标的可验证权衡。',
    originalSkills: [...demoResume.skills],
    updatedSkills: [
      'Python / FastAPI',
      'RAG（BM25 + 向量混合检索 / Rerank）',
      'Tool Calling / 受控 Agent 编排',
      'LLM 评测与 Badcase 归因',
      'PyTorch / LightGBM',
      'Qdrant / Elasticsearch',
      'BGE / Cross-Encoder',
      'SQL / Docker',
    ],
    changeNotes: [
      '个人总结突出“搜索检索基本功 + 生产级 RAG/Agent 落地”双重优势，精准贴合目标 JD。',
      '技能清单按目标岗位相关性重排，前置混合检索、Tool Calling 与评测闭环能力。',
      '移除与已建议剔除的校园小程序强绑定的 SpringBoot / 微信小程序，避免分散面试焦点。',
    ],
  };

  return {
    version: 1,
    activeStep: 'projects',
    targetTrack: 'agent',
    settings: { ...DEFAULT_LLM_SETTINGS },
    originalResume: demoResume,
    layoutProfile: {
      ...createDefaultLayoutProfile(),
      sourceFormat: 'markdown',
      sourceFileName: 'linyu_resume_demo.md',
      detectedNotes: [
        '演示简历采用单栏技术版式：个人总结 → 专业技能 → 工作经历 → 核心项目经历 → 教育背景 → 补充信息',
        '上传你自己的 .docx / .pdf / .md 简历后会自动提取原版字体、主题色、分栏与模块顺序',
      ],
    },
    jds: [demoJd],
    activeJdId: demoJd.id,
    projects,
    tailoredDiff,
    coachMode: 'explain',
    coachThreads: {},
    customSkills: [],
    pinnedSkillIds: [],
    disabledSkillIds: [],
  };
}

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  const next = reduceWorkspace(state, action);
  if (action.type === 'IMPORT_WORKSPACE' || action.type === 'LOAD_DEMO' || action.type === 'RESET_WORKSPACE') {
    return next;
  }
  const activeJd = (workspace: WorkspaceState) => workspace.jds.find((jd) => jd.id === workspace.activeJdId);
  if (state.targetTrack === next.targetTrack && activeJd(state) === activeJd(next)) return next;

  return {
    ...next,
    tailoredDiff: null,
    projects: next.projects.map((project) => ({
      ...project,
      audit: null,
      interviewQAsStale: project.interviewQAs.length > 0,
    })),
  };
}

function reduceWorkspace(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: {
          ...state.settings,
          ...action.patch,
        },
      };

    case 'SET_STEP':
      return {
        ...state,
        activeStep: action.step,
      };

    case 'SET_TRACK':
      return {
        ...state,
        targetTrack: action.track,
      };

    case 'SET_ORIGINAL_RESUME': {
      const nextLayoutProfile = action.layoutProfile
        ? normalizeLayoutProfile(action.layoutProfile)
        : extractLayoutFromText(action.resume.rawText);
      return {
        ...state,
        originalResume: action.resume,
        layoutProfile: nextLayoutProfile,
        projects: action.projects,
        coachThreads: {},
        tailoredDiff: null,
      };
    }

    case 'UPDATE_LAYOUT_PROFILE':
      return {
        ...state,
        layoutProfile: normalizeLayoutProfile({
          ...state.layoutProfile,
          ...action.patch,
          sectionTitles: {
            ...state.layoutProfile.sectionTitles,
            ...(action.patch.sectionTitles ?? {}),
          },
        }),
      };

    case 'UPDATE_RESUME_PROFILE':
      if (!state.originalResume) return state;
      return {
        ...state,
        tailoredDiff: action.patch.summary === undefined ? state.tailoredDiff : null,
        originalResume: {
          ...state.originalResume,
          profile: {
            ...state.originalResume.profile,
            ...action.patch,
          },
        },
      };

    case 'UPDATE_RESUME_DOC':
      if (!state.originalResume) return state;
      return {
        ...state,
        tailoredDiff: action.patch.skills === undefined ? state.tailoredDiff : null,
        originalResume: {
          ...state.originalResume,
          ...action.patch,
        },
      };

    case 'ADD_JD': {
      const exists = state.jds.some((jd) => jd.id === action.jd.id);
      const nextJds = exists
        ? state.jds.map((jd) => (jd.id === action.jd.id ? action.jd : jd))
        : [action.jd, ...state.jds];
      const shouldSelect = action.select ?? true;
      return {
        ...state,
        jds: nextJds,
        activeJdId: shouldSelect ? action.jd.id : state.activeJdId,
      };
    }

    case 'UPDATE_JD':
      return {
        ...state,
        jds: state.jds.map((jd) => (jd.id === action.id ? { ...jd, ...action.patch } : jd)),
      };

    case 'REMOVE_JD': {
      const nextJds = state.jds.filter((jd) => jd.id !== action.id);
      const nextActiveId =
        state.activeJdId === action.id ? (nextJds[0]?.id ?? null) : state.activeJdId;
      return {
        ...state,
        jds: nextJds,
        activeJdId: nextActiveId,
      };
    }

    case 'SELECT_JD':
      return {
        ...state,
        activeJdId: action.id,
      };

    case 'ADD_PROJECT_BY_NAME': {
      const trimmedName = action.name.trim();
      if (!trimmedName) return state;
      const newProject: ProjectItem = {
        id: action.id ?? `proj_new_${Date.now().toString(36)}_${state.projects.length + 1}`,
        name: trimmedName,
        companyOrContext: action.companyOrContext?.trim() ?? '',
        period: action.period?.trim() ?? '',
        role: action.role?.trim() ?? '',
        source: 'added_by_name',
        ...(action.repoUrl?.trim() ? { repoUrl: action.repoUrl.trim() } : {}),
        ...(action.githubAnalysis ? { githubAnalysis: action.githubAnalysis } : {}),
        userHint: action.userHint?.trim() ?? '',
        originalText: action.originalText?.trim() ?? '',
        decision: 'keep',
        audit: null,
        optimizedDraft: null,
        realismFindings: [],
        interviewQAs: [],
      };
      return {
        ...state,
        projects: [...state.projects, newProject],
      };
    }

    case 'UPDATE_PROJECT_META':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId
            ? { ...project, ...action.patch, interviewQAsStale: project.interviewQAs.length > 0 }
            : project,
        ),
      };

    case 'REMOVE_PROJECT': {
      const coachThreads = { ...state.coachThreads };
      delete coachThreads[action.projectId];
      return {
        ...state,
        coachThreads,
        projects: state.projects.filter((project) => project.id !== action.projectId),
      };
    }

    case 'APPLY_PROJECT_AUDITS':
      return {
        ...state,
        projects: state.projects.map((project) => {
          const audit = action.audits[project.id];
          if (!audit) return project;
          // A second audit may update its advice, but only the user resolves pending decisions.
          const suggestDrop = audit.recommendation === 'drop_candidate' &&
            project.decision === 'keep' && !project.decisionConfirmed;
          return {
            ...project,
            audit,
            decision: suggestDrop ? 'pending' : project.decision,
          };
        }),
      };

    case 'SET_PROJECT_DECISION':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId ? { ...project, decision: action.decision, decisionConfirmed: true } : project,
        ),
      };

    case 'UPDATE_PROJECT_DRAFT':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId
            ? {
                ...project,
                ...(action.blueprint !== undefined ? { blueprint: action.blueprint } : {}),
                optimizedDraft: action.draft,
                interviewQAsStale: project.interviewQAs.length > 0,
                realismFindings: lintProjectDraft(action.draft, project.name),
              }
            : project,
        ),
      };

    case 'UPDATE_PROJECT_BLUEPRINT':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId
            ? {
                ...project,
                blueprint: action.blueprint,
              }
            : project,
        ),
      };

    case 'SET_PROJECT_INTERVIEW_QAS':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId ? { ...project, interviewQAs: action.qas, interviewQAsStale: false } : project,
        ),
      };

    case 'SET_PROJECT_SPOKEN_PITCH':
      return {
        ...state,
        projects: state.projects.map((project) =>
          project.id === action.projectId ? { ...project, spokenPitch: action.pitch } : project,
        ),
      };

    case 'SET_TAILORED_DIFF':
      return {
        ...state,
        tailoredDiff: action.diff,
      };

    case 'SET_COACH_MODE':
      return {
        ...state,
        coachMode: action.mode,
      };

    case 'APPEND_COACH_MESSAGE': {
      const existing = state.coachThreads[action.threadKey] ?? [];
      return {
        ...state,
        coachThreads: {
          ...state.coachThreads,
          [action.threadKey]: [...existing, action.message],
        },
      };
    }

    case 'CLEAR_COACH_THREAD': {
      const nextThreads = { ...state.coachThreads };
      delete nextThreads[action.threadKey];
      return {
        ...state,
        coachThreads: nextThreads,
      };
    }

    case 'UPSERT_CUSTOM_SKILL': {
      const incoming = action.skill;
      const incomingKey = incoming.id.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
      const existingIdx = state.customSkills.findIndex(
        (s) =>
          s.id === incoming.id ||
          s.id.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '') === incomingKey,
      );
      if (existingIdx === -1) {
        return {
          ...state,
          customSkills: [...state.customSkills, incoming],
        };
      }
      const existing = state.customSkills[existingIdx];
      let nextTopics: FrameworkSkill['topics'];
      if (action.mode === 'replace') {
        nextTopics = [...incoming.topics];
      } else {
        const existingTopicMap = new Map(existing.topics.map((t) => [t.id, t]));
        for (const topic of incoming.topics) {
          existingTopicMap.set(topic.id, topic);
        }
        nextTopics = Array.from(existingTopicMap.values());
      }
      const merged: FrameworkSkill = {
        ...existing,
        ...incoming,
        aliases: Array.from(new Set([...existing.aliases, ...incoming.aliases])),
        topics: nextTopics,
      };
      const next = [...state.customSkills];
      next[existingIdx] = merged;
      return {
        ...state,
        customSkills: next,
      };
    }

    case 'REMOVE_CUSTOM_SKILL': {
      const targetKey = action.skillId.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
      return {
        ...state,
        customSkills: state.customSkills.filter(
          (s) =>
            s.id !== action.skillId &&
            s.id.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '') !== targetKey,
        ),
        pinnedSkillIds: action.keepFlags
          ? state.pinnedSkillIds
          : state.pinnedSkillIds.filter((id) => id !== action.skillId),
        disabledSkillIds: action.keepFlags
          ? state.disabledSkillIds
          : state.disabledSkillIds.filter((id) => id !== action.skillId),
      };
    }

    case 'REMOVE_CUSTOM_SKILL_TOPIC': {
      const targetKey = action.skillId.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
      return {
        ...state,
        customSkills: state.customSkills
          .map((skill) =>
            skill.id === action.skillId ||
            skill.id.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '') === targetKey
              ? { ...skill, topics: skill.topics.filter((t) => t.id !== action.topicId) }
              : skill,
          )
          .filter((skill) => skill.topics.length > 0),
      };
    }

    case 'TOGGLE_PIN_SKILL': {
      const isPinned = state.pinnedSkillIds.includes(action.skillId);
      return {
        ...state,
        pinnedSkillIds: isPinned
          ? state.pinnedSkillIds.filter((id) => id !== action.skillId)
          : [...state.pinnedSkillIds, action.skillId],
        disabledSkillIds: isPinned
          ? state.disabledSkillIds
          : state.disabledSkillIds.filter((id) => id !== action.skillId),
      };
    }

    case 'TOGGLE_DISABLE_SKILL': {
      const isDisabled = state.disabledSkillIds.includes(action.skillId);
      return {
        ...state,
        disabledSkillIds: isDisabled
          ? state.disabledSkillIds.filter((id) => id !== action.skillId)
          : [...state.disabledSkillIds, action.skillId],
        pinnedSkillIds: isDisabled
          ? state.pinnedSkillIds
          : state.pinnedSkillIds.filter((id) => id !== action.skillId),
      };
    }

    case 'LOAD_DEMO': {
      const demo = createDemoState();
      return {
        ...demo,
        settings: { ...state.settings },
        customSkills: state.customSkills,
        pinnedSkillIds: state.pinnedSkillIds,
        disabledSkillIds: state.disabledSkillIds,
      };
    }

    case 'IMPORT_WORKSPACE': {
      const base = createInitialState();
      return {
        ...base,
        ...action.state,
        layoutProfile: normalizeLayoutProfile({
          ...action.state.layoutProfile,
          // Legacy backups carry no binary identity, even if a local file has the same name.
          ...(!action.state.layoutProfile?.sourceId && {
            preservedDocxAvailable: false,
            preservedPdfAvailable: false,
          }),
        }),
        customSkills: Array.isArray(action.state.customSkills) ? action.state.customSkills : [],
        pinnedSkillIds: Array.isArray(action.state.pinnedSkillIds) ? action.state.pinnedSkillIds : [],
        disabledSkillIds: Array.isArray(action.state.disabledSkillIds)
          ? action.state.disabledSkillIds
          : [],
        settings: {
          ...base.settings,
          ...action.state.settings,
          apiKey: action.state.settings?.apiKey || (
            action.state.settings?.apiBaseUrl === state.settings.apiBaseUrl &&
            action.state.settings?.companionUrl === state.settings.companionUrl &&
            action.state.settings?.useCompanionProxy === state.settings.useCompanionProxy
              ? state.settings.apiKey : ''
          ),
        },
      };
    }

    case 'RESET_WORKSPACE': {
      const fresh = createInitialState();
      return {
        ...fresh,
        settings: { ...state.settings },
      };
    }

    default:
      return state;
  }
}

export function loadWorkspaceState(): WorkspaceState {
  const fallback = createInitialState();
  if (typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      ...fallback,
      ...parsed,
      layoutProfile: normalizeLayoutProfile(parsed.layoutProfile),
      settings: {
        ...DEFAULT_LLM_SETTINGS,
        ...(parsed.settings ?? {}),
      },
      jds: Array.isArray(parsed.jds) ? parsed.jds : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      coachThreads:
        parsed.coachThreads && typeof parsed.coachThreads === 'object' ? parsed.coachThreads : {},
      customSkills: Array.isArray(parsed.customSkills) ? parsed.customSkills : [],
      pinnedSkillIds: Array.isArray(parsed.pinnedSkillIds) ? parsed.pinnedSkillIds : [],
      disabledSkillIds: Array.isArray(parsed.disabledSkillIds) ? parsed.disabledSkillIds : [],
    };
  } catch {
    return fallback;
  }
}

export function saveWorkspaceState(state: WorkspaceState): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or restricted-mode failures cleanly.
  }
}
