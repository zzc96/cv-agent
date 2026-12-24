import { describe, expect, it } from 'vitest';
import { computeRealismScore, lintProjectDraft } from './realismCheck';
import type { ProjectStructuredDraft } from './types';

function makeGroundedDraft(
  overrides: Partial<ProjectStructuredDraft> = {},
): ProjectStructuredDraft {
  return {
    background:
      '面向客服与运维团队搭建内部技术文档问答系统，解决长手册和表格排障检索命中率低的问题。',
    architecture:
      '采用 BM25 + BGE 向量双路召回与 Rerank 精排，并对比纯 ReAct 基线改用前置意图路由以控制 P95 延迟与 Token 成本，超限时降级为只读检索兜底。',
    challenges: [
      '跨页 PDF 表格切分后上下文断裂，引入父子索引与表格结构化抽取，Recall@5 从 68% 提升至 84%。',
    ],
    outcomes: [
      '覆盖 3 个核心业务团队，平均首次排查耗时缩短 22% [待核实: 请确认实际统计口径]。',
    ],
    techStack: ['Python', 'FastAPI', 'BM25', 'Qdrant', 'BGE-Reranker'],
    metricsToVerify: ['平均首次排查耗时缩短 22% 的统计周期'],
    ...overrides,
  };
}

describe('realismCheck', () => {
  it('scores a grounded draft with concrete tradeoffs at 100', () => {
    const findings = lintProjectDraft(makeGroundedDraft(), '内部文档检索问答系统');
    expect(findings).toEqual([]);
    expect(computeRealismScore(findings)).toBe(100);
  });

  it('flags buzzword stacking when 6 or more hot buzzwords are stacked in one draft', () => {
    const bloated = makeGroundedDraft({
      architecture:
        '基于 RAG、多智能体 Agent、知识图谱、LoRA 微调、多模态、强化学习 RLHF 与联邦学习端到端赋能全链路，并对比基线控制延迟。',
    });
    const findings = lintProjectDraft(bloated, '多智能体全链路赋能平台');
    const ruleIds = findings.map((f) => f.ruleId);
    expect(ruleIds).toContain('buzzword_stacking');
    expect(computeRealismScore(findings)).toBeLessThan(90);
  });

  it('does not false-match English buzzword substrings like storage or average', () => {
    const draft = makeGroundedDraft({
      architecture:
        '使用对象 storage 存储离线特征快照，计算用户 7 日 average 点击率并与基线模型对比，控制 P99 延迟与成本。',
      techStack: ['Python', 'LightGBM', 'Storage', 'SQL'],
    });
    const findings = lintProjectDraft(draft, '点击率预估特征管道');
    expect(findings.some((f) => f.ruleId === 'buzzword_stacking')).toBe(false);
  });

  it('flags unverified extreme metrics but exempts claims tagged with [待核实] or [待确认]', () => {
    const unverified = makeGroundedDraft({
      outcomes: [
        '系统准确率达到 99.95%，彻底消除幻觉，业务吞吐提升 10倍。',
      ],
    });
    const unverifiedFindings = lintProjectDraft(unverified);
    expect(unverifiedFindings.some((f) => f.ruleId === 'unverified_extreme_metric')).toBe(true);

    const tagged = makeGroundedDraft({
      outcomes: [
        '核心路由命中率达到 99.9% [待核实: 请确认评测集样本量与定义]，查询吞吐提升 10倍 [待确认: 与旧单线程脚本对比]。',
      ],
    });
    const taggedFindings = lintProjectDraft(tagged);
    expect(taggedFindings.some((f) => f.ruleId === 'unverified_extreme_metric')).toBe(false);
  });

  it('flags vague verbs when lacking concrete mechanisms or baselines', () => {
    const vague = makeGroundedDraft({
      challenges: ['负责开发核心检索模块并参与优化，最终提升了性能，取得了良好效果。'],
    });
    const findings = lintProjectDraft(vague);
    expect(findings.some((f) => f.ruleId === 'vague_verb')).toBe(true);
  });

  it('flags missing_tradeoff and missing_grounding on hollow drafts and clamps score >= 0', () => {
    const hollow: ProjectStructuredDraft = {
      background: '做了一个系统',
      architecture: '使用了大模型和向量数据库搭建问答界面并部署上线。',
      challenges: [],
      outcomes: [],
      techStack: [],
      metricsToVerify: [],
    };
    const findings = lintProjectDraft(hollow);
    const ruleIds = new Set(findings.map((f) => f.ruleId));
    expect(ruleIds.has('missing_grounding')).toBe(true);
    expect(ruleIds.has('missing_tradeoff')).toBe(true);
    expect(computeRealismScore(findings)).toBeGreaterThanOrEqual(0);
    expect(computeRealismScore(findings)).toBeLessThan(80);
  });

  it('flags shallow abstractions: generic stack categories, pseudo-outcomes, and slogan-only RAG/Agent text', () => {
    const shallowDraft: ProjectStructuredDraft = {
      background:
        '面向运维告警噪声高、跨系统排查依赖人工经验的场景，个人负责诊断链路、RAG 知识库与微调评测。',
      architecture:
        '链路为告警归一化后走显式状态机编排，按系统检索运维手册并通过只读工具查询日志，改用 LoRA 小模型做分类以对比 Token 成本与端到端延迟。',
      challenges: [
        '手册多版本与工单噪声造成错检；按系统和时间过滤，采用关键词与向量混合检索及重排，检索不足时拒答。',
        '工具超时与参数幻觉易引发重复调用；通过 Schema 校验、只读沙箱、幂等键、限时重试兜底并设置最大步数熔断。',
      ],
      outcomes: [
        '按告警类型统计任务完成率、建议采纳率与平均定位时长，与原基线同口径对比 [待核实]',
        '按轨迹拆解检索命中率与拒答率，并统计 P95 端到端延迟与单告警 Token 成本 [待核实]',
      ],
      techStack: ['Python', 'RAG', 'LangGraph', '向量数据库'],
      metricsToVerify: ['任务完成率与 P95 延迟'],
    };

    const findings = lintProjectDraft(shallowDraft, '智能运维告警诊断 Agent');
    const shallowFindings = findings.filter((f) => f.ruleId === 'shallow_abstraction');
    expect(shallowFindings).toHaveLength(3);
    expect(shallowFindings.some((f) => f.excerpt.includes('向量数据库'))).toBe(true);
    expect(shallowFindings.some((f) => f.message.includes('监控/统计计划'))).toBe(true);
    expect(shallowFindings.some((f) => f.message.includes('缺少具体底层机制'))).toBe(true);
    expect(computeRealismScore(findings)).toBeLessThanOrEqual(70);

    const deepDraft: ProjectStructuredDraft = {
      background:
        '面向多集群运维告警噪声高与跨系统排查耗时的场景，在只读权限约束下负责 LangGraph 诊断编排与 RAG 检索底座建设。',
      architecture:
        '基于 LangGraph 定制 TypedDict State、Checkpointer 持久化与 interrupt_before 高危断点审批，前置路由动态裁剪工具集（Dynamic Tool Binding）；知识库按 Markdown AST 标题树切分并建父子索引，BGE-M3 + BM25 双路召回后以动态 α 加权 RRF 融合，经 bge-reranker-v2-m3（ONNX 批推理）精排 Top-5，较全量直连大模型基线压降 Token 成本与延迟。',
      challenges: [
        '多版本手册错检：引入 Qdrant Payload 元数据前置过滤与父子块回溯（小块命中、父块回填），设 Cross-Encoder 分数阈值截断拒答。',
        '工具参数幻觉导致无效重试：把 Pydantic 字段级校验错误回注模型限次自纠，长日志返回做 Observation 摘要防上下文膨胀。',
      ],
      outcomes: [
        '离线黄金评测集 Recall@5 较纯向量基线提升 [待核实]，跨版本错检率下降 [待核实]。',
        '工具参数一次通过率提升至 [待核实]，P95 端到端延迟压降至 [待核实]。',
      ],
      techStack: ['Python', 'LangGraph', 'Qdrant', 'BGE-M3', 'bge-reranker-v2-m3', 'FastAPI', 'Redis'],
      metricsToVerify: ['核对 Recall@5、工具一次通过率与 P95 延迟口径'],
    };

    const deepFindings = lintProjectDraft(deepDraft, '智能运维告警诊断 Agent');
    expect(deepFindings).toEqual([]);
    expect(computeRealismScore(deepFindings)).toBe(100);
  });

  it('flags implausible premises: massive expert labeling, ungrounded LR/LightGBM prediction, and no-baseline heavy paradigms', () => {
    const fakeExpertDraft = makeGroundedDraft({
      background: '面向设备故障预警场景，基于大规模专家标注样本构建预测模型。',
      architecture: '先用 LR 做线性基线再切换 LightGBM 进行预测并对比线上延迟。',
      challenges: ['特征维度较高，采用特征筛选并结合基线对比控制推理耗时。'],
      techStack: ['Python', 'LightGBM', 'Scikit-learn', 'SQL'],
    });
    const fakeExpertFindings = lintProjectDraft(fakeExpertDraft, '设备故障预测系统');
    const expertRule = fakeExpertFindings.find(
      (f) => f.ruleId === 'implausible_premise' && f.severity === 'error',
    );
    expect(expertRule).toBeDefined();
    expect(expertRule?.message).toContain('大规模专家标注');

    const ungroundedMlDraft = makeGroundedDraft({
      background: '面向 B2B 客户续约风险预警场景，负责预测建模与线上打分服务。',
      architecture: '使用 LR 和 LightGBM 进行预测并对比 AUC 与 P95 延迟权衡，超时降级至默认分值。',
      challenges: ['线上特征维度高且存在缺失，通过分箱编码与并行推理降低耗时。'],
      outcomes: ['相对旧方案 KS 提升 [待核实]，推理延迟控制在 50ms 内 [待核实]。'],
      techStack: ['Python', 'LightGBM', 'Scikit-learn', 'FastAPI'],
    });
    const ungroundedMlFindings = lintProjectDraft(ungroundedMlDraft, '客户续约风险预测');
    expect(
      ungroundedMlFindings.some(
        (f) => f.ruleId === 'implausible_premise' && f.message.includes('未说明训练样本与正负标签'),
      ),
    ).toBe(true);

    const groundedMlDraft = makeGroundedDraft({
      background: '面向 B2B 客户续约风险预警场景，在冷启动无大规模专家标注约束下负责建模与线上打分。',
      architecture:
        'v0 先基于历史自然流失与续约结案回流构建规则基线；v1 按观察期/表现期防穿越切分正负样本，引入 LightGBM（仅对边界不确定样本做少量专家抽检校准）替代 LR 基线以捕获非线性交互，并监控 PSI 漂移与降级兜底。',
      challenges: [
        '正负样本高度失衡且存在特征穿越：严格按时间窗切片并引入 WOE/IV 筛选与概率校准，兼顾召回与误报成本。',
      ],
      outcomes: ['跨期 OOT 验证 KS 较 v0 规则基线提升 [待核实]，高风险客户人工复核命中率提升 [待核实]。'],
      techStack: ['Python', 'LightGBM', 'SQL', 'FastAPI', 'Redis'],
    });
    expect(lintProjectDraft(groundedMlDraft, '客户续约风险预测')).toEqual([]);

    const jumpToHeavyDraft = makeGroundedDraft({
      architecture: '直接采用多智能体与 GraphRAG 知识图谱架构协同处理企业文档问答与工单编排。',
      challenges: ['协同链路长，配置超时熔断和参数校验保证服务稳定运行。'],
      techStack: ['Python', 'LangGraph', 'Neo4j', 'Qdrant'],
    });
    const jumpFindings = lintProjectDraft(jumpToHeavyDraft, '企业问答平台');
    expect(
      jumpFindings.some(
        (f) => f.ruleId === 'implausible_premise' && f.message.includes('逻辑跳步'),
      ),
    ).toBe(true);

    const placeholderSpamDraft = makeGroundedDraft({
      background: '面向设备告警降噪场景，负责预测建模[待核实]。',
      architecture: '先用规则兜底[待核实]，再按日志造样本训练LightGBM[待核实]，异常回退规则[待核实]。',
      challenges: ['右删失校准[待核实]。', '超时降级处理[待核实]。'],
      outcomes: ['PR-AUC 提升[待核实]。'],
      techStack: ['Python', 'LightGBM', 'SQL', 'FastAPI'],
    });
    expect(
      lintProjectDraft(placeholderSpamDraft).some(
        (f) => f.ruleId === 'missing_grounding' && f.message.includes('[待核实]'),
      ),
    ).toBe(true);
  });

  it('scores grounded no-big-metrics comparative & growth outcomes at 100 while flagging hollow self-praise', () => {
    const noBigMetricsDraft: ProjectStructuredDraft = {
      background:
        '面向研发与支持团队多版本手册分散、无大规模线上流量指标的内部工具场景，独立负责文档结构化解析与混合检索链路搭建。',
      architecture:
        '常规做法按固定字符长度切分文档并走单路向量检索，跨页参数表易丢表头且精确报错码漏检。我改用 Markdown AST 标题树与表格结构化抽取保留父级章节和跨页表头，结合 BM25 与 BGE-M3 双路召回及 bge-reranker-v2-m3 精排，低分时降级回原文关键词定位，在本地算力约束下兼顾精确码与语义问答。',
      challenges: [
        '跨页参数表切片失真：原固定滑窗切分拆散列名与表体，改用版面解析自动补全每页表头并建父子索引回溯，对比固定切片消除了同类参数错配。',
        '缺乏线上流量指标靠体感盲调：沉淀可重复运行的离线回放评测脚本与 Badcase 切片排查流程，替代原先人工逐条翻查。',
      ],
      outcomes: [
        '对比分析原固定切片与人工翻查流程后，消除了跨页表头丢失和精确报错码漏检两类高频问题，解析与检索模块已沉淀为团队可复用组件并在多个文档库落地复用。',
        '从零建立可复现的离线回归评测与复现手册，替代原先凭经验盲调参数的方式，获研发团队采纳用于后续版本接入验收。',
      ],
      techStack: ['Python', 'Qdrant', 'BM25', 'BGE-M3', 'bge-reranker-v2-m3', 'FastAPI'],
      metricsToVerify: [],
    };

    const groundedFindings = lintProjectDraft(noBigMetricsDraft, '内部多版本技术手册混合检索工具');
    expect(groundedFindings).toEqual([]);
    expect(computeRealismScore(groundedFindings)).toBe(100);

    const selfPraiseDraft = makeGroundedDraft({
      outcomes: ['项目圆满完成任务，获得了领导一致好评，个人能力得到了极大提升。'],
    });
    const praiseFindings = lintProjectDraft(selfPraiseDraft, '内部工具重构');
    expect(praiseFindings.some((f) => f.ruleId === 'vague_verb')).toBe(true);
  });

  it('scores grounded visiky two-part (项目描述 + 主要工作) drafts at 100 even when outcomes array is empty', () => {
    const visikyDraft: ProjectStructuredDraft = {
      writingStyle: 'visiky',
      background:
        '面向研发与支持团队的内部技术文档排障助手，支持多版本手册检索、参数对照查询和工单辅助定位，功能定位类似内部版知识库检索工具。',
      architecture: '在该项目中主要负责文档解析、混合检索建设以及离线评测治理',
      challenges: [
        '独立负责检索链路从 0 到 1 搭建，针对传统固定切片导致跨页参数表丢失表头的顽疾，改用 Markdown 标题树与表格结构化抽取保留完整父级上下文',
        '主导混合检索与精排优化，结合 BM25、BGE-M3 与 bge-reranker-v2-m3 解决精确报错码漏检问题，并设计低分降级回原文定位的稳定性保障机制',
        '建立可重复运行的离线回归评测与 Badcase 排查流程，沉淀为团队可复用解析组件并在 3 个内部文档库落地复用',
      ],
      outcomes: [],
      techStack: ['Python', 'Qdrant', 'BM25', 'BGE-M3', 'bge-reranker-v2-m3', 'FastAPI'],
      metricsToVerify: [],
    };

    expect(lintProjectDraft(visikyDraft, '内部技术文档排障助手')).toEqual([]);
    expect(computeRealismScore(lintProjectDraft(visikyDraft, '内部技术文档排障助手'))).toBe(100);

    // Visiky style mentioning LangGraph in natural senior-engineer prose without code-level field jargon must also score 100
    const naturalK8sVisiky: ProjectStructuredDraft = {
      writingStyle: 'visiky',
      background:
        '面向 Kubernetes 线上告警的智能排障与安全自愈系统，接入 Alertmanager 告警事件，为值班工程师提供根因定位、可审批修复方案与恢复验证，定位类似带人工把关的智能运维值班助手。',
      architecture: '在该项目中主要负责告警诊断编排、执行安全治理与效果评测体系建设',
      challenges: [
        '独立负责告警诊断与自愈链路从 0 到 1 搭建，基于 LangGraph 将故障排查、方案审批与恢复验证拆解为可控状态流，变更前支持人工审批把关，缺少手册依据或越权操作自动转人工处理',
        '攻克大模型在运维场景下误操作与长上下文顽疾，收敛模型决策边界并引入参数校验与防重复执行机制，异常超限时自动降级为只读排查，保障线上操作安全可控',
        '结合历史告警与预发故障回放建立离线评测闭环，系统对比规则手册、自由规划与受控编排方案的排障效果与调用成本，支撑核心链路持续迭代落地',
      ],
      outcomes: [],
      techStack: ['Python', 'LangGraph', 'Kubernetes', 'Alertmanager', 'FastAPI', 'Redis'],
      metricsToVerify: [],
    };
    expect(lintProjectDraft(naturalK8sVisiky, 'Kubernetes 智能运维自愈系统')).toEqual([]);
    expect(computeRealismScore(lintProjectDraft(naturalK8sVisiky, 'Kubernetes 智能运维自愈系统'))).toBe(100);

    const hollowVisiky: ProjectStructuredDraft = {
      writingStyle: 'visiky',
      background: '太短了',
      architecture: '',
      challenges: [],
      outcomes: [],
      techStack: [],
      metricsToVerify: [],
    };
    expect(
      lintProjectDraft(hollowVisiky).some(
        (f) => f.ruleId === 'missing_grounding' && f.message.includes('缺少主要工作内容'),
      ),
    ).toBe(true);
  });

  it('scores grounded modular (Adaptive-RAG style) drafts at 100 including calibrated offline metrics while catching hollow modular drafts', () => {
    const modularDraft: ProjectStructuredDraft = {
      writingStyle: 'modular',
      background:
        '针对传统 FAQ 客服长尾命中率低与常规 RAG 多跳推理弱、幻觉严重的痛点，设计并实现了基于 Adaptive-RAG 的多智能体电商客服系统。',
      architecture: '',
      challenges: [
        '架构设计：基于 LangGraph 搭建状态机、规划器与执行器，统一接入工具层并按复杂度分流 Direct/Single/Multi/Agent 四条路径，在 100 条测试集（含歧义覆盖层）上意图识别准确率达 97%。',
        '检索优化：实现 BM25 与本地 bge-small-zh-v1.5 混合检索并通过 RRF 融合，接入本地 Cross-Encoder（bge-reranker-base）精排，在 65 条评测集上将 Precision@1 由 76.9% 提升至 89.2%，Recall@3 由 90.0% 提升至 97.7%。',
        '上下文压缩与记忆管理：开发 128k Token 预算管理与三层压缩流水线，在上下文利用率达 50%~70% 时自动收紧工具输出体积，>85% 时触发自动压缩，避免长会话上下文膨胀。',
        '兜底与护栏机制：为写操作在服务端设计待确认动作、确认令牌与幂等指纹防止越权执行，结合 Self-RAG 自纠错在 65 条离线评测集（同模型裁判）上将忠实度由 80% 提升至 100%、幻觉率从 20% 压降至 0%。',
      ],
      outcomes: [],
      techStack: ['Python', 'LangGraph', 'BM25', 'bge-small-zh-v1.5', 'bge-reranker-base', 'FastAPI', 'Redis'],
      metricsToVerify: [],
    };
    expect(lintProjectDraft(modularDraft, '基于 Adaptive-RAG 的多智能体电商客服系统')).toEqual([]);
    expect(computeRealismScore(lintProjectDraft(modularDraft, '基于 Adaptive-RAG 的多智能体电商客服系统'))).toBe(100);

    const hollowModular: ProjectStructuredDraft = {
      writingStyle: 'modular',
      background: '太短了',
      architecture: '',
      challenges: ['架构设计：只有一条'],
      outcomes: [],
      techStack: [],
      metricsToVerify: [],
    };
    expect(
      lintProjectDraft(hollowModular).some(
        (f) => f.ruleId === 'missing_grounding' && f.message.includes('缺少按技术模块拆分的要点'),
      ),
    ).toBe(true);
  });
});

