import type { JobDescription, ProjectItem, TargetTrackId } from './types';

export interface DepthModule {
  id: string;
  title: string;
  matchRegex: RegExp;
  defaultTracks: TargetTrackId[];
  shallowAvoid: string;
  deepSignals: string[];
}

export const DEPTH_MODULES: DepthModule[] = [
  {
    id: 'rag_pipeline',
    title: 'RAG 切片、混合检索权重调优与重排底层机制',
    matchRegex:
      /rag|ragflow|weknora|llamaindex|切片|分块|chunk|向量|检索|重排|rerank|知识库|embedding|bm25|milvus|qdrant|es|paradedb/i,
    defaultTracks: ['llm_app', 'agent'],
    shallowAvoid:
      '禁止只写“使用向量数据库做关键词与向量混合检索及重排”，必须写清切分粒度/结构保留、双路融合权重策略与精排开销权衡。',
    deepSignals: [
      '文档解析与切片：按版面/Markdown AST 标题树切分并独立抽取表格摘要，采用 Parent-Child 父子索引、HeaderTrackerHook 跨页表格表头保持或 Sentence-Window（小块检索、父块/邻域上下文回填），处理跨页断层与 chunk_size/overlap 权衡。',
      '混合检索与权重调优：Dense（如 BGE-M3 + HNSW efSearch/Payload 元数据前置过滤）与 Sparse/BM25（如 ES/ParadeDB/Qdrant Sparse）双路召回，用加权归一化 RRF（调优 k 值与权重）或按 Query 实体词/语义类型动态分配 α 权重，并结合免 LLM Query Expansion / Rewrite 或多路去重。',
      '重排与拒答边界：粗排 Top-50 经 Cross-Encoder（如 bge-reranker-v2-m3，ONNX/TEI 批推理控延迟）精排与 MMR 多样性去重至 Top-5，设相关度分数阈值、降级重试与证据句引用校验，低于阈值触发拒答或澄清。',
    ],
  },
  {
    id: 'agent_framework_internals',
    title: 'Agent 框架编排（DeerFlow / LangGraph / Eino / AgentScope / Dify / LangChain）与多步控制流深度',
    matchRegex:
      /agent|deer-?flow|deermem|langgraph|langchain|eino|agentscope|dify|多智能体|智能体|工作流|编排|tool\s*calling|工具调用|mcp|多轮对话|react|cot/i,
    defaultTracks: ['agent', 'llm_app'],
    shallowAvoid:
      '禁止只写“显式状态机编排”“通过 Schema 校验、幂等键、限时重试兜底”等口号串烧，必须落到框架核心机制、状态数据结构与上下文治理。',
    deepSignals: [
      '框架底层编排：在 LangGraph（TypedDict State + Annotated Reducer + Checkpointer 持久化 + interrupt_before 断点审批 + Send 动态扇出）、DeerFlow（Middleware 洋葱链 + SubagentExecutor 隔离/快照委派 + Deferred Tool Loading + DeerMem 分层记忆）或 Eino（Graph/Chain 强类型节点编排 + Callback 切面）/ AgentScope（MsgHub 消息路由与并发调度）中定制图拓扑，替代黑盒 ReAct 循环以消除无效思考步。',
      '工具调用与 Prompt/多轮调优：按前置意图路由动态裁剪注入工具集（Dynamic Tool Binding / Deferred Tool Search，避免工具数膨胀导致参数幻觉）；Pydantic/JSON Schema 强校验并将字段级错误回注给模型限次自纠；对长工具返回做 Observation 外置落盘与摘要截断，结合分层压缩与系统状态分离控多轮上下文膨胀。',
      '多智能体协作与可观测：明确 Router-Worker 或 Lead-Subagent 职责边界、并发/总派发配额与上下文隔离/快照交接协议，避免无意义 Agent 互相空转；通过框架 Callback/Hook/Middleware 采集节点级 Token、TTFT、工具失败分类与轨迹回放（Trajectory Eval）。',
    ],
  },
  {
    id: 'llm_finetuning',
    title: 'LLM 微调（PEFT / LoRA / SFT / RL）与推理部署',
    matchRegex: /微调|peft|lora|qlora|sft|dpo|grpo|rlhf|\brl\b|强化学习|对齐|蒸馏|vllm/i,
    defaultTracks: ['nlp', 'llm_app', 'agent'],
    shallowAvoid:
      '禁止只写“使用 LoRA 微调小模型完成分类/抽取”，必须说明样本构造、微调配置/对齐策略与推理部署成本收益。',
    deepSignals: [
      '数据构建与防退化：基于线上难例/低置信日志与拒答样本构建高质量指令集，按比例混入通用指令回放防灾难性遗忘；针对结构化输出/工具调用任务做 Schema 约束采样或 DPO 偏好对齐。',
      '微调配置与部署：明确基座选型（如 Qwen2.5-7B/14B）、LoRA 注入层（q/k/v/o_proj 及 MLP 投影层）与 rank/alpha/学习率退火权衡；推理侧采用 vLLM（PagedAttention + Prefix Caching + Multi-LoRA 动态挂载或 AWQ 量化）兼顾吞吐与显存。',
    ],
  },
  {
    id: 'backend_engineering',
    title: '后端工程化（API / 缓存 / 异步调度 / 高可用）',
    matchRegex: /fastapi|go\b|java|redis|kafka|celery|缓存|消息|任务调度|并发|高可用|流式|sse|后端|全栈/i,
    defaultTracks: [],
    shallowAvoid: '禁止泛泛写“具备高可用与缓存优化”，必须点明具体的异步解耦、缓存键设计与并发保护机制。',
    deepSignals: [
      '异步与增量管道：用任务队列（Celery/Kafka/Go Worker）解耦文档解析、切片与向量增量 Upsert，支持文档指纹去重与版本平滑切换。',
      '缓存与流控：Redis 语义/热点查询缓存 + 分布式锁防重复触发写操作；FastAPI/Go 异步 SSE 流式输出降低 TTFT，配上游限流熔断与超时降级。',
    ],
  },
  {
    id: 'ml_dm_internals',
    title: '传统机器学习与数据挖掘底层细节',
    matchRegex: /lightgbm|xgboost|catboost|评分卡|反洗钱|流失|风控|推荐|排序|特征工程|auc|ks|woe|psi|数据挖掘|机器学习/i,
    defaultTracks: ['ml_dm'],
    shallowAvoid: '禁止只写“做了特征工程和树模型调参”，必须讲清样本时间窗、防泄露、特征筛选与离线在线一致性。',
    deepSignals: [
      '样本与防穿越：严格按观察期/表现期切分时间窗与 OOT 跨期验证，针对极端正负样本失衡对比欠采样/Focal Loss/类别权重对概率校准（Platt/Isotonic）的影响。',
      '特征与上线闭环：基于 IV/PSI/SHAP 或递归消除筛选高稳定特征，拆分离线 T+1 批特征与在线实时滑窗特征保障特征一致性，并监控线上 PSI 漂移触发周期重训。',
    ],
  },
  {
    id: 'nlp_small_model',
    title: 'NLP 任务建模与推理加速',
    matchRegex: /bert|deberta|roberta|ner|实体抽取|序列标注|分类|crf|onnx|tensorrt|nlp|蒸馏|标注/i,
    defaultTracks: ['nlp'],
    shallowAvoid: '禁止只写“基于 BERT 微调完成实体抽取”，必须写出长文本处理、标注治理与推理加速细节。',
    deepSignals: [
      '任务建模与边界治理：长文本滑窗切分 + 跨窗边界合并、嵌套/多标签解码（如 GlobalPointer/BiLSTM-CRF），配合正则/大模型粗标 + 难例主动学习降低标注成本。',
      '推理加速与混合兜底：知识蒸馏至轻量模型 + ONNX Runtime/TensorRT FP16/INT8 动态 Batch 加速控 P99 延迟，规则校验兜底数值与格式类强约束字段。',
    ],
  },
];

export function detectMentionedFrameworks(
  jd: JobDescription | null,
  project?: Pick<ProjectItem, 'name' | 'userHint' | 'originalText' | 'optimizedDraft'> | null,
): string[] {
  const corpus = [
    jd?.title ?? '',
    ...(jd?.mustHaveSkills ?? []),
    ...(jd?.niceToHaveSkills ?? []),
    ...(jd?.domainKeywords ?? []),
    jd?.rawText ?? '',
    project?.name ?? '',
    project?.userHint ?? '',
    project?.originalText ?? '',
    project?.optimizedDraft?.architecture ?? '',
    ...(project?.optimizedDraft?.challenges ?? []),
    ...(project?.optimizedDraft?.techStack ?? []),
  ].join('\n');

  const candidates: Array<{ label: string; regex: RegExp }> = [
    { label: 'DeerFlow', regex: /deer-?flow/i },
    { label: 'WeKnora', regex: /weknora/i },
    { label: 'LangGraph', regex: /langgraph/i },
    { label: 'LangChain', regex: /langchain/i },
    { label: 'LlamaIndex', regex: /llamaindex|llamalndex/i },
    { label: 'RAGFlow', regex: /ragflow/i },
    { label: 'Dify', regex: /\bdify\b/i },
    { label: 'Eino', regex: /\beino\b/i },
    { label: 'AgentScope', regex: /agentscope/i },
    { label: 'PEFT/LoRA', regex: /peft|\bq?lora\b/i },
    { label: 'RL/DPO', regex: /\b(rl|rlhf|dpo|grpo)\b|强化学习/i },
    { label: 'vLLM', regex: /vllm/i },
    { label: 'FastAPI', regex: /fastapi/i },
    { label: 'Go', regex: /(?<![A-Za-z])go(?:lang)?(?![A-Za-z])/i },
    { label: 'Python', regex: /python/i },
    { label: 'Java', regex: /(?<![A-Za-z])java(?![A-Za-z])/i },
    { label: 'Redis', regex: /redis|缓存/i },
  ];

  return candidates.filter((c) => c.regex.test(corpus)).map((c) => c.label);
}

export function selectRelevantDepthGuidance(
  track: TargetTrackId,
  jd: JobDescription | null,
  project?: Pick<ProjectItem, 'name' | 'userHint' | 'originalText' | 'optimizedDraft'> | null,
): { modules: DepthModule[]; mentionedFrameworks: string[]; promptBlock: string } {
  const corpus = [
    jd?.title ?? '',
    ...(jd?.mustHaveSkills ?? []),
    ...(jd?.niceToHaveSkills ?? []),
    ...(jd?.domainKeywords ?? []),
    ...(jd?.responsibilities ?? []),
    jd?.rawText ?? '',
    project?.name ?? '',
    project?.userHint ?? '',
    project?.originalText ?? '',
    project?.optimizedDraft?.architecture ?? '',
    ...(project?.optimizedDraft?.challenges ?? []),
    ...(project?.optimizedDraft?.techStack ?? []),
  ].join('\n');

  const matched: DepthModule[] = [];
  for (const mod of DEPTH_MODULES) {
    if (mod.matchRegex.test(corpus)) {
      matched.push(mod);
    }
  }

  if (matched.length === 0) {
    for (const mod of DEPTH_MODULES) {
      if (mod.defaultTracks.includes(track)) {
        matched.push(mod);
      }
    }
  }

  const selected = matched.slice(0, 3);
  const mentionedFrameworks = detectMentionedFrameworks(jd, project);

  const lines: string[] = [
    '底层原理与框架深度要求（严格按 JD 与项目聚焦 2-3 个核心技术点打透，绝不写概念串烧）：',
  ];

  if (mentionedFrameworks.length > 0) {
    lines.push(
      `目标 JD / 项目显式提及的技术框架与栈：${mentionedFrameworks.join('、')}。请自然挑选 1-2 个最贴合本项目的具体框架并写出其内部机制或定制优化（禁止生硬全塞）。`,
    );
  }

  for (const mod of selected) {
    lines.push(`【${mod.title}】`);
    lines.push(`- 避坑：${mod.shallowAvoid}`);
    for (const signal of mod.deepSignals) {
      lines.push(`- 深度参考：${signal}`);
    }
  }

  return {
    modules: selected,
    mentionedFrameworks,
    promptBlock: lines.join('\n'),
  };
}
