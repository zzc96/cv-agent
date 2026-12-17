import type {
  FrameworkKnowledgeTopic,
  FrameworkSkill,
  JobDescription,
  ProjectItem,
} from './types';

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

export const SUGGESTED_DOC_PRESETS: FrameworkDocUrlPreset[] = [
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

export const RAGFLOW_BUILTIN_SKILL: FrameworkSkill = {
  id: 'ragflow',
  name: 'RAGFlow',
  source: 'builtin',
  versionNote: '结合 RAGFlow 官方文档（v1.0 / v1.1.0）与 infiniflow/ragflow 源码分析整理',
  docsHomeUrl: 'https://ragflow.io/docs/',
  repoUrl: 'https://github.com/infiniflow/ragflow',
  aliases: ['ragflow', 'deepdoc', 'infinity', 'knowledge compilation', 'to skills'],
  description:
    '锚定 RAGFlow 官方文档与 Go v1.0 / Python v0.x 真实源码：覆盖 DeepDoc ONNX 推理池（YOLOv10 DLA + TSR + LRU SessionPool）、切片与表格列角色、混合检索打分与 Rerank 分数归一化公式、Knowledge Compilation 队列与存储、基于 CloudWeGo Eino 的 Workflow Canvas 与 Agentic RAG 证据判定/熔断机制。',
  lastSyncedAt: '2026-12-16',
  topics: [
    {
      id: 'ragflow_deepdoc_parsing',
      title: 'DeepDoc 原生 ONNX 视觉解析管线（DLA / OCR / TSR）与会话池资源治理',
      keywords: [
        'deepdoc',
        'ocr',
        'tsr',
        'dlr',
        'dla',
        'pdf',
        '版面',
        '表格',
        '扫描',
        '多栏',
        '页眉',
        '页脚',
        'docling',
        'naive',
        '解析',
        'parser',
        'onnx',
        'yolov10',
        'session_pool',
        'pptx',
        'docx',
      ],
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/deepdoc/native/dla.go',
      internalsSummary:
        'DeepDoc 组合版面分析（DLA）、OCR 文本检测/识别与表格结构识别（TSR）。源码（internal/deepdoc/native/）将核心视觉模型以 Go CGO + ONNX Runtime 原生推理落地（开源 1.0 默认 CPU 推理）：1) DLA（dla.go）移植 LayoutRecognizer4YOLOv10，加载 layout.ort（1024×1024 输入，上限 300 框），识别 title/text/reference/figure/figure caption/table/table caption/equation 等区域并按原图尺寸裁剪防越界；2) TSR（tsr.go）加载 tsr.ort（640×640，8400 候选框），识别 table / table column / table row / column header / projected row header / spanning cell 六类结构元素并做行列对齐；3) 会话复用与内存控界（session_pool.go）：使用带 LRU 驱逐（maxKeys）和空闲上限（maxFree）的泛型 ONNX SessionPool，解决变尺寸 OCR 检测导致的显存/内存膨胀，并引入 isPoisoned() 标记——若推理被 Context 强行取消，释放时直接 Destroy 而不放回池中避免 ORT 污染。纯文本 PDF 可切 Naive 跳过 OCR/DLA/TSR 提速，复杂扫描件或无边框表可选 Docling（保留页码与 bounding box）、TCADP Parser、MonkeyOCRv2 或开启共享 Vision Enhancement 调外部 VLM；支持多栏阅读顺序重排与去目录（TOC）/页眉页脚。',
      codeOrConfigAnchors: [
        'internal/deepdoc/native/dla.go (YOLOv10 layout.ort 1024×1024)',
        'internal/deepdoc/native/tsr.go (tsr.ort 640×640 6类表格元素+spanning cell)',
        'internal/deepdoc/native/session_pool.go (LRU maxKeys/maxFree + isPoisoned 销毁)',
        'Naive vs DeepDoc / Docling / VLM 分级路由',
        'Remove TOC / headers & footers & Multi-column layout',
      ],
      resumeAngles: [
        '针对扫描件/双栏/跨页合并单元格 PDF 启用 DeepDoc（YOLOv10 DLA + TSR + 去目录页眉页脚），纯文本 PDF 分流至 Naive 跳过 CPU 视觉推理，并对 ONNX 推理并发与长文档页范围做资源限流，平衡解析吞吐与表格召回完整性。',
        '梳理 DeepDoc 格式解析层与领域切片层（v1.0 internal/deepdoc 与 internal/parser；v0.x deepdoc/parser 与 rag/app）边界，解决跨页表格断裂与扫描件视觉增强 Token 成本可控问题。',
      ],
      interviewProbes: [
        'RAGFlow DeepDoc 的 DLA 和 TSR 底层各自输出哪些结构标签？为什么在 ONNX SessionPool 里要设计 LRU maxKeys 和 isPoisoned 销毁机制？',
        '开源 1.0 里 DeepDoc 默认 CPU 推理导致大批量 PDF 建库慢，你在工程上如何做解析器分级路由和吞吐治理？',
      ],
    },
    {
      id: 'ragflow_chunking_subchunks_title',
      title: '模板切片、SplitOperator 策略、父子块（Sub-chunks）、Title Chunker 与表格列角色',
      keywords: [
        '切片',
        '分块',
        'chunk',
        '父子',
        'sub-chunks',
        'delimiter',
        'title chunker',
        'hierarchy',
        'group',
        '表格',
        'table',
        'column role',
        'overlap',
        'general',
        'laws',
        'manual',
        'paper',
        'qa',
        'split.go',
      ],
      sourceUrl: 'https://ragflow.io/docs/dataset_configuration',
      internalsSummary:
        'RAGFlow 1.0 提供 12 类内置模板（canonical 名称 general 替代旧版 naive，另含 manual、paper、book、laws、table、qa、presentation、picture、one、audio、email），底层切片算子（internal/parser/chunk/split.go）支持 sentence / char / paragraph / length（默认 256 runes + overlap）策略并先按 delimiter 切分再向目标 token 数合并（General 默认 512 tokens）。关键增强机制：1) Use sub-chunks for retrieval（父子块）：从父块切出更小粒度的子块用于精准匹配，命中后回填父块完整语义上下文；2) table_context_size / image_context_size 为表格和图片附带前后文窗口（DOCX 表格图可把单元格文本一并送入视觉模型）；3) Title Chunker 双模式：Hierarchy 按 H1–H5 正则构建文档树，每块注入完整父标题路径（如 Part 1 > Chapter 3 > Section 2），支持父节正文独立切分与首块作全局背景，适合法规/合同/规范；Group 在指定标题层平铺合并相邻小节，强调上下文连贯性，适合书籍/手册；4) Table Column Role（Manual 模式）可为每列指定 Indexing（进正文检索）、Metadata（仅作过滤字段不污染向量）或 Both。',
      codeOrConfigAnchors: [
        'internal/parser/chunk/split.go (sentence/char/paragraph/length + overlap)',
        'General Chunker (512 tokens + delimiter) & Use sub-chunks for retrieval',
        'Title Chunker: Hierarchy (完整父标题路径) vs Group (连续合并)',
        'table_context_size / image_context_size',
        'Table Column Role: Indexing / Metadata / Both',
      ],
      resumeAngles: [
        '按文档形态做分治切片：制度/规范文档启用 Title Chunker Hierarchy 模式保留完整父级标题路径，长运维手册开启 General Chunker 父子块（sub-chunks）与表格上下文窗口，兼顾细粒度召回与生成上下文完整性。',
        '结构化 Excel/台账知识库采用 Table Column Role，将部门/版本/年份设为 Metadata-only 过滤列、描述列设为 Indexing，消除枚举字段对向量语义空间的干扰。',
      ],
      interviewProbes: [
        'Title Chunker 的 Hierarchy 模式和 Group 模式分别解决什么召回痛点？开启父子块（sub-chunks）与调大 overlap 相比各自的收益和存储代价是什么？',
        '为什么结构化表格入库时要区分列的 Indexing 和 Metadata 角色，而不是把整行拼成一段文本直接向量化？',
      ],
    },
    {
      id: 'ragflow_ingestion_pipeline_indexer',
      title: '可编排 Ingestion Pipeline、Extractor 增强、Indexer 多字段索引与向量兼容校验',
      keywords: [
        'pipeline',
        'ingestion',
        'extractor',
        'indexer',
        'compiler',
        'auto keyword',
        'auto question',
        'summary',
        'augmented context',
        'metadata',
        'embedding',
        'filename',
        '兼容性',
        '版本',
        'datrie',
        'tokenizer',
      ],
      sourceUrl: 'https://ragflow.io/docs/v1.1.0/understand_core_ingestion_pipeline_components',
      internalsSummary:
        'RAGFlow 1.0 将文档入库重构为可版本化编排的 DAG 管道：Begin -> Parser -> Chunker（Token Chunker / Title Chunker 二选一，不可串联）-> Extractor（可选）-> Compiler（可选）-> Indexer；发布带 Alias 的版本后由 Dataset 绑定锁定，避免新版本发布静默改变线上解析行为，并支持 JSON DSL 导入导出。Extractor 在切片后提供 Auto keywords、Auto-question、Tags（基于标签库自动打标）、Summary（生成 Augmented context 补足碎片语境）与 Metadata（内置 update_time/file_name + 受限枚举值字段抽取）；每开启一项都会引入 LLM 调用与索引延迟，需按文档价值分级开启。Indexer 同步写 Embedding + Full-text 双索引，支持调节 Filename embedding weight 并选择向量化目标字段（Processed text / Questions / Augmented context）。文本侧配合自研分词与词表体系（internal/tokenizer/：Double-Array Trie datrie.go 细粒度中文分词 + BPE/SPM/WordPiece 精确 token 计数与 embedlimit 截断保护）。更换已有 Dataset 的 Embedding 模型时会抽样校验向量兼容性：仅当维度一致且平均余弦相似度 > 0.9 才允许直接切换，否则必须全量重建。',
      codeOrConfigAnchors: [
        'Begin -> Parser -> Chunker -> Extractor -> Compiler -> Indexer (Publish Alias)',
        'Extractor: Auto-question / Summary (Augmented context) / Auto Metadata',
        'Indexer Field: Processed text / Questions / Augmented context + Filename weight',
        'internal/tokenizer/ (DATrie 细粒度分词 + BPE/SPM/WordPiece embedlimit)',
        'Embedding 切换抽样余弦相似度 > 0.9 兼容检查',
      ],
      resumeAngles: [
        '以版本化 Ingestion Pipeline 管控入库迭代，针对高频 FAQ 将 Indexer 向量字段切至 Auto-question 对齐口语问法，针对零散工单用 Summary 生成 Augmented context，并对大批量低频文档关闭 LLM Extractor 控制建库成本与耗时。',
      ],
      interviewProbes: [
        '什么时候应该把 Indexer 向量化字段从 Processed text 切到 Questions 或 Augmented context？为什么需要同时配置 Filename embedding weight？',
        '已有百万级 chunk 的知识库替换 Embedding 模型时，如何判断是否能免重建切换？RAGFlow 的抽样余弦 > 0.9 策略有哪些适用边界？',
      ],
    },
    {
      id: 'ragflow_hybrid_retrieval_engine',
      title: '多字段加权 Lucene、IDF+NER+POS 词权、双层重排与 Rerank 归一化源码机制',
      keywords: [
        '检索',
        '混合检索',
        '权重',
        '重排',
        'rerank',
        'keyword',
        'vector',
        'threshold',
        'pagerank',
        'elasticsearch',
        'infinity',
        'metadata',
        '过滤',
        'bm25',
        '召回',
        'top n',
        '跨语言',
        'reranker.go',
        'query_builder',
        'term_weight',
        'normalize',
        'lucene',
        '同义词',
        'ner',
        'pos',
        'bigram',
        '标签',
      ],
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
      internalsSummary:
        '源码（internal/service/nlp/query_builder.go、term_weight.go、reranker.go）实现精细的多因子检索与双层重排闭环：1) 多字段加权 Lucene 查询（query_builder.go）：为不同语义字段赋予差异化 boost——important_kwd^30、important_tks^20、question_tks^20、title_tks^2 / title_sm_tks^2、content_ltks^2 / content_sm_ltks；叠加短语邻近增强（"phrase"~2^1.5）与自定义词典+WordNet 同义词扩展（单次上限 8 个，原词/同义词按 ^5 OR ^0.7 降权防漂移）。2) IDF + NER + POS 三因子词权（term_weight.go）：基于 DATrie 分词、term.freq（未登录英文词按首频 300 每增 2 字母折半至下限 10 估 IDF）、NER 词典加权（corp/loca/sch/stock=3、纯数字=2、toxic=2、1-2 位短缩写惩罚至 0.01）与 POS 词性加权（代词/连词/副词 r/c/d 降权至 0.3，地名/机构名 ns/nt 提权）。3) 双层重排解决 ES 向量余弦 [0,1] 与 BM25 [0,10+] 量纲不一致：阶段一规则重排（RerankStandard）在内存中以字段重复权重（title×2、important×5、question×6）计算词重叠度 tsim 与余弦相似度 vsim，按互补权重 sim = tkWeight(0.7)*tsim + vtWeight(0.3)*vsim（6 位小数舍入防浮点漂移）融合，低于 similarity_threshold(0.2) 截断，并叠加 applyRankFeatureScores（tag_score*10 + dataset PageRank）；阶段二模型重排（RerankByModel）送入保留自然语序的原文（extractNaturalText，禁用分词后 content_ltks 防止 Cross-Encoder 打分崩塌）且字段重复数设为 (1,1,1)，经 NormalizeRerankScores 统一跨厂商量纲（Cohere/Jina/Voyage 已在 [0,1] 原样保留，NVIDIA 无界/负值 logit 做批内 min-max，极差 < 1e-3 逐元素 clamp 防除零）后再与 tsim 加权融合。4) 候选池 Rerank candidates 默认 64（64-256）截断 Top N（默认 8）；ES 主检索去不必要向量拉取降延迟 50-100%，Infinity 支持元数据过滤下推；官方排障顺序：解析 -> 切片 -> Metadata -> 检索参数。',
      codeOrConfigAnchors: [
        'query_builder.go: important_kwd^30 / important_tks^20 / question_tks^20 / title_tks^2 / ("..."~2)^1.5 / 同义词 ^5 OR ^0.7',
        'term_weight.go: IDF(OOV 300/2^k) × NER(corp/stock=3, num=2, 短缩写=0.01) × POS(r/c/d=0.3)',
        'reranker.go 双层重排: sim = 0.7*tsim + 0.3*vsim + tag_score*10 + pagerank (RerankStandard 重复 title×2/important×5/question×6)',
        'RerankByModel 传自然原文 + (1,1,1) + NormalizeRerankScores([0,1]保留 / 负logit min-max / 极差<1e-3 clamp)',
        'ES 去冗余向量拉取降延迟 50-100% vs Infinity 元数据过滤下推',
      ],
      resumeAngles: [
        '基于 RAGFlow 检索内核优化企业多字段召回与重排：配置 important_kwd^30 / question_tks^20 多字段加权与 IDF+NER+POS 三因子词权（结合业务同义词典降权扩展），用内存规则重排统一 BM25 与余弦量纲，并在 Cross-Encoder 精排层传入自然原文配合 NormalizeRerankScores 解决无界 logit 破坏阈值问题。',
        '针对多知识库与多版本文档引入 tag_score×10 + Dataset PageRank 融合加权及 metadata_condition 前置过滤，按「解析->切片->Metadata->检索参数」四层二分排障定位 Badcase。',
      ],
      interviewProbes: [
        '为什么不能直接把 Elasticsearch 的 BM25 分数和向量余弦分数相加，RAGFlow 在内存双层重排里怎么统一量纲与融合 tag/PageRank？',
        'RerankByModel 为什么必须传 chunk 自然原文且取消 title/important/question 的重复计数？不同厂商 Rerank 模型输出负值 logit 时 NormalizeRerankScores 如何避免除零或单候选归零？',
      ],
    },
    {
      id: 'ragflow_citations_query_rewrite',
      title: '多轮 Query 消歧改写与双路径 / Agentic 确定性引文溯源机制',
      keywords: [
        '引文',
        '引用',
        '溯源',
        'citation',
        'citations.go',
        'id:',
        '多轮',
        '改写',
        'query rewrite',
        '指代消解',
        '时间',
        '幻觉',
        'faithfulness',
        'provenance',
        'chunk_id',
      ],
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/agentic_rag/citations.go',
      internalsSummary:
        '为解决多轮对话指代丢失与答案无据可查问题，RAGFlow 在查询侧与生成侧构建闭环：1) 多轮对话 Query 改写：仅过滤保留 user/assistant 有效对话轮次，注入绝对日期上下文（计算今天/昨天/明天的标准日期字符串消除相对时间歧义），结合 Few-shot 示范（代词消歧、链式指代、时间消歧）将依赖上下文的短句重写为独立完整检索问题。2) 常规问答双路径引文匹配（InsertCitations）：路径一在 Prompt 中把召回 chunk 编号为 [ID:0]、[ID:1]... 要求 LLM 逐句主动标注；路径二当模型漏标引用时，启用嵌入+词权兜底引擎——按标点/换行拆句（过滤过短片段且保持代码块完整）-> 批量向量化与分词 -> 计算句-块余弦相似度与词权重叠度 -> 按自适应阈值插入 [ID:N]（控制单句引用上限、同 chunk 去重并用正则修正非标准格式）-> 映射回原文档名/页码渲染底部引用列表。3) Agentic RAG 确定性引文（internal/agentic_rag/citations.go）：摒弃概率性猜引用，要求 Agent 输出显式 chunk_id: <id> 溯源元组并与 list_chunks 结果逐字符校验，由 ExtractCitedChunkIDs 按首次出现顺序去重提取、RewriteProvenance 原地机械替换为 [ID:N]（未在索引中的溯源保留原文不静默丢失，且具备幂等性）。',
      codeOrConfigAnchors: [
        '多轮 Query 改写: 绝对日期注入 + 代词/链式指代/时间消歧 Few-shot',
        '双路径引文: LLM [ID:N] 指令 + InsertCitations(拆句保代码块 + 向量/词权兜底匹配 + 正则纠偏)',
        'internal/agentic_rag/citations.go: ExtractCitedChunkIDs + RewriteProvenance 确定性 chunk_id -> [ID:N]',
        '未校验 chunk_id 保留原文不静默丢弃（幂等重写契约）',
      ],
      resumeAngles: [
        '针对多轮追问指代不明与生成幻觉，落地含绝对日期注入的 Query 改写与双路径引文溯源（LLM 主动标 [ID:N] + 拆句保代码块的向量/词权兜底补标），在 Agentic 模式下升级为基于 chunk_id 的确定性 RewriteProvenance 映射，显著提升答案可审计性。',
      ],
      interviewProbes: [
        '如果大模型经常忘记输出 [ID:N] 引用标记或输出错乱编号，RAGFlow 的嵌入+词权兜底引文引擎是如何拆句、保护代码块并做阈值匹配的？',
        'Agentic RAG 的确定性引文（chunk_id -> RewriteProvenance）相比传统向量相似度事后补引文有什么本质优势？',
      ],
    },
    {
      id: 'ragflow_knowledge_compilation_skills',
      title: 'Knowledge Compilation 知识编译（事务调度队列、双代存储模型与 To Skills 层次导航）',
      keywords: [
        'graphrag',
        'raptor',
        'knowledge compilation',
        '知识编译',
        '知识图谱',
        'graph',
        'tree',
        'wiki',
        'pageindex',
        'skills',
        'to skills',
        'use_kg',
        'artifact',
        '层次',
        '导航',
        'nats',
        'lease',
        'available_int',
      ],
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/ingestion/knowledge_compile/storage.md',
      internalsSummary:
        'RAGFlow v0.27+ / 1.0 废弃独立 GraphRAG 与 RAPTOR，收敛为统一的 Knowledge Compilation 体系（internal/ingestion/knowledge_compile/）：1) 可靠异步调度架构（storage.md）：队列持久化在数据库（knowledge_compile_docs 存 dataset 租约 lease/状态 + knowledge_compile_docs_backlog 待领表 + knowledge_compile_docs_inflight 执行中表），发布/认领/ACK/故障恢复都在锁住父 dataset 行的同一事务内完成，故障恢复将 inflight 追回 backlog，NATS 仅充当 Worker 唤醒信号，避免消息队列重启丢任务；2) 产物类型与存储隔离：引擎中通过 compile_kwd（graph/mind_map/page_index/tree/timeline/wiki）与 type_kwd（entity/relation/nav_doc/nav_cluster/wiki_page/wiki_section 等）标识产物角色，文档级编译完成后后台增量归并数据集级 Wiki（支持文档新增/重解析/删除自动更新），且导航节点（nav_doc / nav_cluster）写入 available_int=0 避免污染常规 Top-K 切片检索；3) To Skills 层次目录导航：把 Dataset 预编译成带各级目录摘要的层次结构，Agent 读摘要逐层下钻定位源证据，将扁平 Top-K 召回转为结构化主动探索；4) 真实工程边界：官方明确 use_kg 参数目前不触发图遍历或社区报告检索，需通过 Knowledge Compilation 范围或 Agentic 导航工具检索编译产物。',
      codeOrConfigAnchors: [
        'DB 事务队列 (backlog/inflight + dataset lease) + NATS 仅作唤醒',
        'compile_kwd + type_kwd (entity/relation/nav_doc/nav_cluster/wiki_page)',
        '导航行 available_int=0 与常规 Top-K 切片检索隔离',
        'To Skills 层次目录摘要导航 vs 扁平 Top-K 召回',
        'use_kg 不触发图遍历的真实版本边界',
      ],
      resumeAngles: [
        '基于 RAGFlow Knowledge Compilation（PageIndex / Tree / To Skills 层次目录导航）解决超长制度手册跨章节综述召回碎片化问题，通过数据库事务队列与租约锁保障增量编译一致性，并将导航索引（available_int=0）与常规切片库解耦避免污染高频精准查询。',
      ],
      interviewProbes: [
        'RAGFlow 知识编译为什么把待办/执行中队列放在数据库事务里、只让 NATS 做唤醒，而不是直接用消息队列存任务状态？',
        'To Skills 分层导航和传统 Top-K 混合检索的本质差异是什么？导航节点为什么要在检索引擎里标记 available_int=0？',
      ],
    },
    {
      id: 'ragflow_agentic_workflow_canvas',
      title: '基于 CloudWeGo Eino 的 Workflow Canvas 引擎与 Agentic RAG 证据判定/熔断源码机制',
      keywords: [
        'agent',
        'workflow',
        'canvas',
        'agentic',
        'eino',
        'dsl',
        'categorize',
        'switch',
        'iteration',
        'mcp',
        'tool',
        'memory',
        'reflection',
        'decision model',
        'decision_judge',
        'breaker',
        'checkpoint',
        'interrupt',
        '延迟',
        '并发',
      ],
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/agent/canvas/scheduler.go',
      internalsSummary:
        '源码揭示 RAGFlow 1.0 的双层 Agent 引擎均深度构建于字节 CloudWeGo Eino 之上：1) Workflow Canvas（internal/agent/canvas/scheduler.go）：BuildWorkflow 将画布 JSON DSL 直接编译为 Eino 强类型 DAG *compose.Workflow（严格无环，前端 React Flow 通过 hasCanvasCycle 拦截成环边，后端 Compile() 校验）；UserFillUp 人工输入节点基于 Eino 原生 Interrupt/Resume + checkpoint_store.go 断点续跑；每个节点通过 GraphAddNodeOpt 注入 statePre/statePost 包装器推送 SSE RunEvent，并支持 loop_subgraph / parallel_subgraph 并发迭代与 Categorize/Switch/Retrieval/HTTP/SQL/MCP 组件。2) Agentic RAG 工具循环（internal/agentic_rag/agent.go + decision_judge.go + decision_breaker.go）：基于 eino/adk，为 Agent 配备精细化检索工具群（bm25_chunks、semantic_chunks、grep_chunks、doc_outline、navigate_tree、graph_explore、search_metadata）；核心创新在 Evidence Relevance Decision Judge（decision_judge.go）——源码实测表明，若在多跳检索中只拿“最终问题”判断片段是否充分，会误杀 30% 必要的中间跳证据，因此改为结合「当前子步意图 + 总体问题」判定步骤级相关性（decisionStepTemplates），并用单模板标定阈值 defaultDecisionMinProb=0.30（单批 16 段 vs 四模板均值 0.15 仅 4 段）兼顾吞吐，外层套 decisionBreaker 熔断器（连续失败触发冷却与单探针恢复）；此外采用独立 SynthModel 实例执行 finalizeAnswer 防止工具调用触发的 30s failover 冷却毒害最终总结，按 ConversationKey 缓存 30 分钟动态裁剪库内缺失的编译导航工具（Dynamic Tool Pruning），且多轮历史仅传入上轮最终答案而非原始 ReAct 轨迹以控上下文膨胀。3) 延迟调优：按组件级执行日志单变量调优 Rerank/候选数/Reflection 轮次/小模型分类/有界 Maximum concurrency。',
      codeOrConfigAnchors: [
        'internal/agent/canvas/scheduler.go (DSL -> CloudWeGo Eino compose.Workflow DAG)',
        'UserFillUp Eino Interrupt/Resume + checkpoint_store + parallel_subgraph',
        'internal/agentic_rag/decision_judge.go (Step-Relevance 避免多跳误杀 30% 中间证据 + 0.30 阈值)',
        'decision_breaker.go 熔断冷却 + 独立 SynthModel 防 failover 冷却毒害总结',
        'ConversationKey 30min 动态工具裁剪 + 多轮历史去 ReAct 轨迹',
      ],
      resumeAngles: [
        '基于 RAGFlow 1.0 + CloudWeGo Eino（compose.Workflow / adk）搭建企业级 Agentic RAG 工作流：前置 Categorize/Switch 分流高频直答，复杂多跳查询引入步骤级证据相关性判定（Step-Relevance Judge + 熔断降级）与动态工具裁剪，分离主推理与兜底 SynthModel 实例并剥离历史 ReAct 轨迹，压降多轮延迟与工具空转。',
      ],
      interviewProbes: [
        '在多跳 Agentic RAG 里，为什么用“最终问题”让模型判别片段充分性会误杀大量有效证据？应该怎么设计步骤级相关性裁判与熔断兜底？',
        'RAGFlow 1.0 是如何把可视化画布 DSL 编译成 CloudWeGo Eino compose.Workflow 并实现人工中断（UserFillUp）断点恢复的？为什么多轮对话不能把上轮 ReAct 完整轨迹直接塞回历史？',
      ],
    },
    {
      id: 'ragflow_api_and_customization',
      title: 'RAGFlow 1.0 Go/Python 演进、OpenAI 兼容 API 与企业级二次开发扩展点',
      keywords: [
        'api',
        'openai',
        '二次开发',
        '源码',
        '自定义',
        'chunk_method',
        'parse_type',
        'parser_id',
        'task_executor',
        'go',
        'redis',
        'reference',
        '引用',
        '部署',
        'docker',
        '扩展',
        '多租户',
      ],
      sourceUrl: 'https://ragflow.io/docs/http_api_reference',
      internalsSummary:
        'RAGFlow 1.0 完成核心后端向 Go 架构（internal/）演进，同时保留清晰的二次开发与 API 集成契约：1) 1.0 REST & OpenAI 兼容 API：Chat 统一为 POST /api/v1/openai/{chat_id}/chat/completions，Agent 统一为 POST /api/v1/agents/chat/completions（agent_id 移入 body 并支持 session_id），通过 extra_body.reference、extra_body.reference_metadata（字段白名单）与 extra_body.metadata_condition 控制证据溯源与权限过滤；Dataset 解析改用 parse_type + parser_id/pipeline_id 与组件作用域配置（取代旧版 chunk_method: "naive"）。2) 多后端存储适配（internal/engine/）：统一抽象层适配 Elasticsearch、Infinity、OpenSearch、OceanBase、ClickHouse、OpenGauss 等，元数据过滤通过 metafilter 统一翻译并做跨引擎一致性集成测试。3) 二次开发扩展点：v1.0 Go 侧可在 internal/parser/chunk/ 扩展切片算子、internal/service/nlp/ 定制词权/重排逻辑、internal/agent/component/ 扩展画布组件；存量 v0.x Python 生产集群可在 rag/app/ 新增切片模块并注册到 ParserType 与 rag/svr/task_executor.py FACTORY、在 rag/nlp/search.py Dealer 类定制过滤与打分。',
      codeOrConfigAnchors: [
        'POST /api/v1/openai/{chat_id}/chat/completions & /api/v1/agents/chat/completions',
        'extra_body: reference / reference_metadata / metadata_condition',
        'v1.0 Go 架构: internal/engine/metafilter + internal/service/nlp/ + internal/agent/',
        'v0.x Python 二开: rag/app/ + task_executor.py FACTORY + rag/nlp/search.py Dealer',
        'parse_type + parser_id / pipeline_id (1.0 组件作用域配置)',
      ],
      resumeAngles: [
        '围绕 RAGFlow（Go v1.0 / Python v0.x）完成企业级二次开发与系统集成：定制领域切片与多租户 metadata_condition 权限隔离，封装 OpenAI 兼容 SSE 流式接口并透传 reference_metadata 字段白名单实现前端证据高亮溯源。',
      ],
      interviewProbes: [
        'RAGFlow 从 v0.x Python 演进到 v1.0 Go 后端解决了哪些核心性能与工程痛点？在你们业务里如果要做自定义切片器或租户级检索隔离，你会切入源码的哪一层？',
        '多引擎支持（Elasticsearch / Infinity / OceanBase）时，如何保证元数据过滤语义一致且不牺牲检索延迟？',
      ],
    },
  ],
};

export const DEERFLOW_BUILTIN_SKILL: FrameworkSkill = {
  id: 'deerflow',
  name: 'DeerFlow',
  source: 'builtin',
  versionNote: '结合 DeerFlow 2.0 官方架构指南与 bytedance/deer-flow 源码分析整理',
  docsHomeUrl: 'https://github.com/bytedance/deer-flow/tree/main/docs',
  repoUrl: 'https://github.com/bytedance/deer-flow',
  aliases: ['deerflow', 'deer-flow', 'deer flow', 'deerflow 2.0', 'deermem', 'langmanus'],
  description:
    '锚定 ByteDance DeerFlow 2.0（SuperAgent Harness）官方架构文档与源码：覆盖 Harness/App 分层与 Middleware 洋葱链、上下文工程（分块压缩/Tool Output 外置/Task Continuity/`/goal` 闭环）、DeerMem 长期记忆（SQLite FTS5 衰减排序 + Hybrid-v1 淘汰 + 写入门禁）、Deferred Tool Loading 与渐进式 Skills、MCP 会话池/持久化异步任务、多 Agent Subagent 协作（isolated/snapshot 上下文 + turn_budget 换算 + 并发门禁）以及隔离沙箱租约与零信任运行边界。',
  lastSyncedAt: '2026-12-16',
  topics: [
    {
      id: 'deerflow_harness_middleware_architecture',
      title: 'Harness/App 单向分层架构、ThreadState 与 Lead Agent Middleware 洋葱链',
      keywords: [
        'deerflow',
        'architecture',
        'harness',
        'middleware',
        'lead_agent',
        'threadstate',
        'langgraph',
        'streambridge',
        'runmanager',
        'gateway',
        '编排',
        '架构',
        '演进',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/ARCHITECTURE.md',
      internalsSummary:
        'DeerFlow 2.0 相对 1.x（多节点 Deep Research 固定 StateGraph：Coordinator/Planner/Researcher/Coder/Reporter）做了零复用重写，演进为通用 SuperAgent Harness：1) 严格单向分层：可发布框架层 Harness（backend/packages/harness/deerflow/）与业务应用层 App（backend/app/，含 FastAPI Gateway 与 IM Channels）单向解耦，CI 用 test_harness_boundary.py 禁止 deerflow 反向依赖 app；独立扩展契约包 deerflow-extension-api 隔离第三方插件。2) 统一运行时与协议兼容：Nginx（2026）将 /api/langgraph/* 代理至 Gateway（8001）内嵌的 LangGraph 兼容运行时（RunManager + run_agent() + StreamBridge），无需额外 LangGraph Server 即可对接 @langchain/langgraph-sdk 与嵌入式 DeerFlowClient；stream_subgraphs 通过 namespaced SSE（values|<ns>）避免子图帧覆写父线程视图。3) ThreadState 扩展 AgentState（含 sandbox、artifacts、thread_data、title、todos、viewed_images），make_lead_agent()（agents/lead_agent/agent.py）与 build_lead_runtime_middlewares() 严格按序装配中间件链：ThreadDataMiddleware -> UploadsMiddleware -> SandboxMiddleware -> DanglingToolCallMiddleware -> ToolOutputBudgetMiddleware -> DynamicContextMiddleware -> SkillActivationMiddleware -> SummarizationMiddleware -> TodoListMiddleware -> MemoryMiddleware -> DeferredToolFilterMiddleware -> LoopDetectionMiddleware -> SubagentLimitMiddleware -> TokenBudgetMiddleware -> ContextBudgetMiddleware -> ClarificationMiddleware（可选按位插入 ToolApprovalMiddleware）。',
      codeOrConfigAnchors: [
        'docs/ARCHITECTURE.md & backend/tests/test_harness_boundary.py',
        'backend/packages/harness/deerflow/agents/lead_agent/agent.py (make_lead_agent)',
        'deerflow/agents/middlewares/tool_error_handling_middleware.py (build_lead_runtime_middlewares)',
        'deerflow/agents/thread_state.py (ThreadState)',
        'RunManager + run_agent() + StreamBridge (values|<ns> SSE)',
      ],
      resumeAngles: [
        '参考 DeerFlow 2.0 SuperAgent Harness 架构重构单体 Agent：将领域业务（Gateway/IM）与内核编排（Harness）单向解耦，通过有序 Middleware 洋葱链统一收敛沙箱租约、上下文压缩、延迟工具裁剪、死循环熔断与 Token 预算控制，并向前端兼容 LangGraph SSE 协议。',
      ],
      interviewProbes: [
        'DeerFlow 2.0 为什么放弃 1.x 固定的 Coordinator-Planner-Researcher 多节点 StateGraph，改用单一 Lead Agent + Middleware 链 + 按需 Subagent？',
        '为什么 ThreadDataMiddleware 必须排在 SandboxMiddleware 和 UploadsMiddleware 之前，而 DanglingToolCallMiddleware 必须排在模型调用之前？中间件顺序错位会引发什么故障？',
      ],
    },
    {
      id: 'deerflow_context_engineering_compaction',
      title: '上下文工程：分块压缩、Tool Output 外置、Task Continuity 与 /goal 闭环',
      keywords: [
        'context',
        '上下文',
        'compaction',
        'compact',
        'summarization',
        'tool_output_budget',
        'dangling',
        'loop_detection',
        'task_continuity',
        'history_search',
        'goal',
        'artifact',
        'token_budget',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/context.md',
      internalsSummary:
        'DeerFlow 将长时任务上下文治理拆为五道防线：1) 分块摘要压缩（summarization_middleware.py）：按时间顺序分块压缩历史，summarization.trim_tokens_to_summarize（默认 4000）限定每步原始输入，生成摘要最多占一半以预留源文空间，单轮最多 64 个 chunk；超限触发 5 分钟进程内冷却（按 thread/窗口/策略维度）；仅对主模型命中同 prompt 复用缓存（绝不缓存 fallback 模型以防屏蔽主模型恢复），且始终保留当前用户请求，失败时原消息零损坏。2) 工具输出外置与写内容省略（tool_output_budget_middleware.py）：超大输出落盘至 /mnt/user-data/outputs（或 BlobStore）并替换为结构化 Synopsis + read_file 指引（不可写盘时 head+tail 截断）；对已被后续 read_file/write_file 覆盖的历史 write_file(content) 参数，仅在发往模型的 request.override 中替换为占位符（保留 keep_recent_writes，不改动 checkpoint/receipts/loop_detection）。3) 跨压缩溯源（task_continuity/ + tool_artifacts）：history_search 支持按 role 过滤返回最多 8 个独立源的 600 字符摘要（带 excerpt_start/excerpt_end 供 history_read 续读）；每任务最多 8 条 Note（<=750 字、<=4 源）；tool_artifacts 短句柄跨压缩保活（<=4096 字节 JSON 保留）。4) 中断修复与死循环熔断：DanglingToolCallMiddleware 为中断调用补齐占位 ToolMessage，并按最近调用与工具名消解 provider 复用 call_0 冲突；LoopDetectionMiddleware（warn=3、hard_limit=5、window=20）硬停时不抛异常而是剥离 tool_calls 并通过 consume_stop_reason() 暴露 loop_capped。5) /goal 持续评估闭环：每轮用独立非 thinking 裁判模型输出 typed blocker（goal_not_met_yet/needs_user_input 等），仅在 checkpoint 落盘且线程未变更时注入隐藏续跑，默认上限 8 次、连续 2 次无新操作进展即熔断。',
      codeOrConfigAnchors: [
        'deerflow/agents/middlewares/summarization_middleware.py (trim_tokens_to_summarize=4000, 64 chunks, 5min cooldown)',
        'deerflow/agents/middlewares/tool_output_budget_middleware.py (request.override write_file elision + /mnt/user-data/outputs offload)',
        'deerflow/agents/middlewares/dangling_tool_call_middleware.py (call_0 reuse disambiguation)',
        'deerflow/agents/middlewares/loop_detection_middleware.py (warn=3, hard_limit=5, window=20, loop_capped)',
        'deerflow/agents/task_continuity/ (history_search 8 sources / 600 chars, 8 notes <= 750 chars)',
      ],
      resumeAngles: [
        '建设长程 Agent 多层上下文工程：通过 ToolOutputBudget 外置大工具返回与已覆盖 write_file 参数动态省略压降输入 Token，叠加 64-chunk 上限分段压缩与 history_search/read 跨压缩溯源，并用 DanglingToolCall 修复 + LoopDetection 无异常剥离（3 警告/5 熔断）保障长链路稳定收敛。',
      ],
      interviewProbes: [
        '长程 Agent 执行写文件与大日志工具时，如何在不破坏 Checkpoint 审计和 Loop Detection 指纹的前提下避免历史大文本撑爆上下文？',
        '如果模型中途被取消或 Provider 每次回复都从 call_0 重新编号 tool_call_id，下一轮历史回放为什么会触发 400 错误？DanglingToolCallMiddleware 是怎么精确配对修复的？',
      ],
    },
    {
      id: 'deerflow_memory_deermem_backends',
      title: '长期记忆系统：DeerMem 双层存储、SQLite FTS5 衰减排序与 Hybrid-v1 淘汰',
      keywords: [
        'memory',
        '记忆',
        'deermem',
        'fts5',
        'bm25',
        'eviction',
        'hybrid-v1',
        'debounce',
        'mem0',
        'honcho',
        'openviking',
        'memory_search',
        'memory_get',
        '长期记忆',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/memory.md',
      internalsSummary:
        'DeerFlow 默认内置本地可控的 DeerMem 引擎，并支持插件化多记忆后端：1) 用户摘要与 Agent 事实物理分离：每用户一份 memory.json 仅保存跨项目 user/history 摘要；每条事实以规范 Markdown 落在 agents/{agent_name}/facts/（默认桶 __default__），按 SHA-256(fact_id) 前两位十六进制分片，通过共享用户锁 + journaled 增量写入 + 乐观 revision（冲突返回 409）避免并发丢更新。2) 异步防抖与确定性写门禁（queue.py / updater.py）：按 (conversation, user, agent) 独立防抖（默认 debounce_seconds=30s、max_wait_seconds=300s），避免别的会话延后写入；压缩触发的紧急快照按到达顺序保活且允许突破 queue_max_depth（积压 32/64 条告警）；自动提取严格执行 scope/durability/authority 写门禁（fail-closed，拒绝临时任务状态与越权写入），仅提取用户输入与最终回复（跳过带 tool_calls 的中间轮次）；可选词/CJK-bigram 局部去重（默认阈值 0.7）。3) 派生 SQLite FTS5/BM25 检索（retrieval.py）：索引落于 .retrieval/（多实例部署须改置本地盘避开 NFS+WAL），全量匹配后用 heapq.nlargest(top_k) 取 Top-K，综合公式 score = (-bm25_score) * time_decay + confidence * 0.2（age_days < 30 时 time_decay=1.0，否则 exp(-0.01*(age_days-30))，非有限置信度回退 0.5）；也支持 retrieval_relevance_enabled（IDF 覆盖度 + 多样性惩罚，上限 4096 字符/128 词）。4) Hybrid-v1 淘汰公式（eviction.py）：达到 max_facts 时按 0.65*confidence + 0.25*confirmation_freshness(半衰期 90d，未确认系数 0.5) + 0.10*access_heat(半衰期 30d，min(1, log1p(heat)/log(9))) 排序，并从尾部保留 10%（上限 10 槽）优先保护 correction 类事实。5) 双模式与多后端：middleware 模式自动注入摘要+事实，tool 模式仅注入摘要、按需调 memory_search/memory_get 防上下文重复；支持切换 mem0（fail_open/fail_closed）、honcho、openviking、noop，且单个 Custom Agent 可配 memory_enabled: false 独立关闭。',
      codeOrConfigAnchors: [
        'deerflow/agents/memory/backends/deermem/deermem/core/retrieval.py (score = -bm25 * time_decay + conf * 0.2)',
        'deerflow/agents/memory/backends/deermem/deermem/core/eviction.py (hybrid-v1: 0.65 conf + 0.25 fresh(90d) + 0.10 heat(30d), 10% correction reserve)',
        'deerflow/agents/memory/backends/deermem/deermem/core/queue.py (debounce=30s, max_wait=300s, emergency snapshot)',
        'SHA-256(fact_id)[:2] sharded Markdown + SQLite FTS5 (.retrieval/) + scope/durability/authority fail-closed gate',
        'memory.mode: middleware vs tool (memory_search / memory_get) + mem0 / honcho / openviking',
      ],
      resumeAngles: [
        '基于 DeerMem 设计 Agent 长期记忆子系统：将用户摘要与按 SHA-256 分片的 Agent Markdown 事实解耦，写入侧结合 30s/300s 会话级防抖与 scope/durability/authority 确定性写门禁过滤临时噪声，检索侧用 SQLite FTS5 BM25×时间衰减+置信度打分，并落地 65/25/10 Hybrid-v1 淘汰与 10% 纠错事实保护槽。',
      ],
      interviewProbes: [
        '为什么长期记忆不能直接把所有历史对话丢给向量库，而要做 scope/durability/authority 写门禁、跳过带 tool_calls 的中间回复，以及区分 middleware 自动注入与 tool 按需检索两种模式？',
        '在记忆容量触顶（max_facts）做淘汰时，纯按 confidence 排序有什么缺陷？DeerMem hybrid-v1 如何结合确认新鲜度（90天半衰期）、访问热度与 correction 尾部保留槽做平衡？',
      ],
    },
    {
      id: 'deerflow_tools_deferred_skills',
      title: '工具治理：Deferred Tool Loading、Progressive Skills 与 HITL 运行时审批',
      keywords: [
        'tool',
        'tools',
        '工具',
        'deferred',
        'tool_search',
        'skill',
        'skills',
        'progressive',
        'hitl',
        'approval',
        'tool_receipt',
        'inspect_run_status',
        '技能',
        '审批',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/skills-and-tools.md',
      internalsSummary:
        '面对数十乃至上百个 MCP/业务工具导致的 Schema Token 膨胀与选错工具问题，DeerFlow 构建了延迟发现 + 渐进技能 + 审批溯源三层治理：1) 三源工具融合（get_available_tools）：合并内置工具（present_files/ask_clarification/view_image/inspect_run_status/task/batch_task）、配置工具（bash/read_file/write_file/str_replace/ls/检索）与 MCP 工具。2) Deferred Tool Loading（deferred_tool_filter_middleware.py + tools/builtins/tool_search.py）：所有 MCP 工具保留在 ToolNode 供执行路由，但默认不随 bind_tools 发往 LLM，仅在 prompt 中列出轻量名称目录；LLM 通过 tool_search 动态提升本轮可见 Schema：支持 select:a,b（精确匹配无上限）、keywords:（最多 16 词/256 字符按覆盖度与名称命中返回 Top-5）、+required 与正则（256 字符上限 + 100ms 执行超时预算防 ReDoS，非法正则回退字面子串）。提升状态写入图状态 state["promoted"] 并绑定 (catalog_hash, genuine_user_turn_id)，本轮多步循环与 Checkpoint 恢复内有效，下一条新用户消息自动重置回延迟态，彻底隔离工具膨胀。3) 渐进式 Skills（deerflow/skills/ + skill_activation_middleware.py）：将能力封装为带 YAML frontmatter 的 SKILL.md 目录包（public/custom/integrations），启动仅加载元数据摘要，命中任务才按需读取正文与脚本（挂载只读 /mnt/skills）；配备静态安全扫描器（skillscan/）与 review_skill_package 质量审查工具。4) 运行时审批与凭据账本（approvals/ + tool_receipt_middleware.py）：hitl_approval 支持 Ask（人工审完整参数，支持允许/拒绝/修改参数/精确授权）/ Auto（独立无工具裁判模型预审，不确定风险再交人工）/ Full 三档，主线程审批持久化到 Checkpoint 跨重启存活，子 Agent 审批随取消/重启失效；ToolReceipt 为每次工具调用和委托结果记录确定性回执 ID，供报告引用核验。',
      codeOrConfigAnchors: [
        'deerflow/agents/middlewares/deferred_tool_filter_middleware.py (state["promoted"] scoped by catalog_hash + genuine_user_turn_id)',
        'deerflow/tools/builtins/tool_search.py (MAX_RESULTS=5, select:/keywords:/+required, 100ms regex budget)',
        'deerflow/skills/ & skill_activation_middleware.py (progressive SKILL.md loading + skillscan)',
        'deerflow/approvals/middleware.py (ToolApprovalMiddleware: Ask / Auto / Full)',
        'deerflow/agents/middlewares/tool_receipt_middleware.py (deterministic provenance receipts)',
      ],
      resumeAngles: [
        '落地 Deferred Tool Loading 与 Progressive Skills 治理工具膨胀：通过 DeferredToolFilterMiddleware 结合 state["promoted"](catalog_hash + turn_id) 按需暴露 MCP Schema，配合 100ms 超时保护的 tool_search（select/keywords/regex）与渐进式 SKILL.md 挂载，压降首轮 Prompt Token 与工具参数幻觉，并接入 Ask/Auto 两级 HITL 审批门禁。',
      ],
      interviewProbes: [
        '当 Agent 接入 50+ MCP 工具时，直接全量 bind_tools 有什么后果？DeerFlow 如何保证 ToolNode 能执行延迟工具，同时模型侧按用户轮次（turn_id + catalog_hash）自动收回已提升的 Schema？',
        'HITL 审批的 Auto 模式为什么要用独立的“无工具裁判模型”做预审？主 Agent 审批和子 Agent 审批在 Checkpoint 重启恢复语义上有什么本质差异？',
      ],
    },
    {
      id: 'deerflow_mcp_session_pool_tasks',
      title: 'MCP 协议治理：OAuth 隔离、Stdio 会话池与持久化异步 MCP Tasks',
      keywords: [
        'mcp',
        'stdio',
        'sse',
        'streamable http',
        'oauth',
        'session_pool',
        'mcp_tasks',
        'background_task',
        'task_toolsets',
        'interceptor',
        'extensions_config',
        'lease',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/mcp.md',
      internalsSummary:
        'DeerFlow 把生产级 MCP 接入从简单脚本升级为可多租户、可恢复的长链路基础设施：1) 配置原子性与传输安全：支持 stdio（默认仅放行 npx/uvx 命令白名单，阻断代码求值参数与危险环境变量）与 Streamable HTTP/SSE；默认加 <server_name>_ 前缀防跨 Server 工具重名；extensions_config.json 采用原子替换 + 内容摘要防多副本脏读，全局 mcpInterceptors 改动自动重建所有工具包装器；单请求密钥强制走 config.context.secrets，严禁塞入 metadata.auth_token。2) OAuth 与 Stdio 会话池（mcp/session_pool.py + mcp/oauth.py）：支持 client_credentials、refresh_token（异常 expires_in 回退 1 小时）与个人浏览器 OAuth；建连/初始化由 session_init_timeout 单独限流，工具执行由 tool_call_timeout 独立限流；持久化 stdio 会话池满容时仅淘汰空闲会话，全部忙碌时返回可重试容量错误，绝不强杀在途工具。3) 持久化异步 MCP Tasks（mcp/tasks/）：面对分钟/小时级远端 MCP 作业，Gateway 将外部 submit/status/cancel 三元组适配为数据库（SQLite/PostgreSQL）持久化后台任务（McpTaskService）。Agent 只看到 submit 工具与本地 task_id（搭配 list_background_tasks / cancel_background_task），远端句柄与轮询彻底剥离出 LLM 循环；Worker 采用跨进程控制租约续期（防止慢查询丢锁）、指数退避（远程轮询建议上限 24h，通知重试 5 次止损，已删会话直接 dead-letter）、artifact JSON 64KiB 上限，以及可信指令与不可信远端事件载荷分离的安全唤醒。',
      codeOrConfigAnchors: [
        'deerflow/mcp/session_pool.py (idle-only eviction, session_init_timeout vs tool_call_timeout)',
        'deerflow/mcp/tasks/ (McpTaskService: SQLite/PG durable tasks, control-call leases, 5-attempt backoff)',
        'deerflow/mcp/oauth.py & mcp/interceptors.py (config.context.secrets isolation)',
        'extensions_config.json atomic replace + content digest + DEER_FLOW_MCP_STDIO_COMMAND_ALLOWLIST',
      ],
      resumeAngles: [
        '搭建生产级 MCP 运行时治理层：通过持久化 Stdio 会话池（仅淘汰空闲连接 + 建连/调用双超时隔离）与 config.context.secrets 凭证隔离提升稳定性，并落地数据库持久化的 McpTaskService 将小时级长耗时 MCP 调用移出 Agent 循环，借助租约续期与指数退避实现崩溃可恢复。',
      ],
      interviewProbes: [
        '如果一个 MCP 工具执行需要 15 分钟，为什么不能让 LLM 同步等待或在 Agent 循环里 sleep 轮询？McpTaskService 如何用数据库租约和隔离唤醒解决长任务与重启恢复？',
        '高并发下 Stdio MCP 会话池打满时，为什么不能直接 LRU 淘汰最老会话？如何区分建连超时与单次工具调用超时？',
      ],
    },
    {
      id: 'deerflow_subagents_multi_agent',
      title: '多 Agent 协作与 Subagent 编排：双上下文模式、并发门禁与 Turn Budget 换算',
      keywords: [
        'subagent',
        'subagents',
        'multi-agent',
        '多agent',
        '多智能体',
        '协作',
        '子智能体',
        'executor',
        'context_snapshot',
        'isolated',
        'snapshot',
        'batch_task',
        'turn_budget',
        'recursion_limit',
        'subagent_limit',
        'delegation',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/subagents.md',
      internalsSummary:
        'DeerFlow 的多 Agent 协作强调“按需委派 + 硬边界控制”，而非无脑扇出：1) 委派原则与防重账本（subagents/executor.py）：仅当存在真实并行延迟收益、专家能力隔离或上下文隔离净收益时才调用 task 派生子 Agent；服务端签发唯一 execution_id，持久委托账本以 (run_id, tool_call_id, dispatch_message_id) 联合定键，防止 Provider 复用 call_0 覆盖历史任务或绕过配额，也防止取消后误判状态。2) 双上下文交接模式（subagents/context_snapshot.py）：默认 context_mode="isolated" 仅传递委派指令保持上下文纯净；需要承接前期讨论或失败尝试时可选 context_mode="snapshot"，在派发瞬间捕获父会话保留对话与压缩摘要，自动剥离父级 system prompt、隐藏记忆/todo 提醒、reasoning 块、执行元数据与未闭合 tool_call，并中和保留标签，父子后续历史完全独立演进。3) 并发/总量门禁与 max_turns 精确换算：SubagentLimitMiddleware（subagents_config.py）把单次并发夹紧在 [1, 64] 并对齐运行时槽位（max_running 默认 3），单轮总委派上限默认 DEFAULT_MAX_TOTAL_SUBAGENTS_PER_RUN=6（范围 [1, 50]），超限注入 [SUBAGENT LIMIT REACHED] 引导主 Agent 收敛；尤为关键的是 turn_budget.py 揭示了 LangGraph 坑点——LangChain create_agent 会把每个覆写 before_model/after_model 的中间件编译成独立图节点，直接把 max_turns=150 传作 recursion_limit 会被 7-8 层中间件暗缩成约 18 轮，因此源码通过类级钩子身份检测动态计算每轮节点乘数（_LOOP_NODES_PER_TURN = 2 + active_hooks）再换算 recursion_limit。4) 持久化与批调度：支持独立 SQLite child saver 写非根命名空间 Checkpoint（subagent_runtime.checkpoint_enabled）；子 Agent 步历史异步落库与实时 SSE 解耦（连续 3 次失败或不确定写即释缓冲不阻塞主流程）；batch_task 支持跨 run 异步批处理并锁定线程 skill projection revision 保证沙箱视图一致。',
      codeOrConfigAnchors: [
        'deerflow/subagents/executor.py (SubagentExecutor + server execution_id + durable delegation ledger)',
        'deerflow/subagents/context_snapshot.py (context_mode: isolated vs snapshot sanitization)',
        'deerflow/subagents/turn_budget.py (_LOOP_NODES_PER_TURN = 2 + active middleware hook nodes -> recursion_limit)',
        'deerflow/agents/middlewares/subagent_limit_middleware.py (max_running=3, max_total_per_run=6 [1..50])',
        'deerflow/subagents/batch_runtime.py (batch_task + skill projection revision pinning)',
      ],
      resumeAngles: [
        '设计可控的多 Agent Subagent 编排机制：提供 isolated/snapshot 双上下文交接（派发剥离父级系统提示与未闭合工具调用）、基于 (run_id, tool_call_id, dispatch_message_id) 的防重委派账本及并发/总量双门禁（默认并发 3 / 单轮上限 6），并按实际中间件钩子数动态换算 LangGraph recursion_limit 消除真实轮次暗缩问题。',
      ],
      interviewProbes: [
        '为什么在 LangGraph + Middleware 架构下，直接把 max_turns 传给 recursion_limit 会导致子 Agent 实际可运行轮数缩水 7-8 倍？应该怎么精确换算？',
        '主 Agent 派发子 Agent 时，全隔离上下文（isolated）和父历史快照（snapshot）各自适合什么场景？构造 snapshot 时必须剥离哪些消息块以防提示词污染和状态错乱？',
      ],
    },
    {
      id: 'deerflow_sandbox_virtual_fs_lease',
      title: '隔离沙箱、虚拟路径映射与租约代际恢复（Local / AIO Docker / K8s / Cloud）',
      keywords: [
        'sandbox',
        '沙箱',
        'docker',
        'kubernetes',
        'k8s',
        'provisioner',
        'aiosandbox',
        'vefaas',
        'e2b',
        'opensandbox',
        'virtual path',
        'lease',
        'generation',
        'prewarm',
        '虚拟文件系统',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/sandbox.md',
      internalsSummary:
        'DeerFlow 为每个对话线程提供可替换的隔离计算与文件系统环境：1) 统一 SandboxProvider 抽象：支持 Local（仅文件工具，默认关闭宿主 Bash）、AIO Docker（本地容器或 K8s Provisioner Pod，默认资源配额 CPU 100m/1000m、内存 256Mi/1Gi、临时盘 500Mi），以及多云无服务器沙箱（BytePlus veFaaS SigV4、E2B、OpenSandbox、Boxd、BoxLite、Tenki）。2) 虚拟路径与文件安全边界：线程数据物理隔离在 threads/{thread_id}/，沙箱内统一映射为 /mnt/user-data/{workspace,uploads,outputs} 与只读 /mnt/skills；上传先写 .upload-*.part 校验路径穿越再原子替换；本地 read_file 拒绝命名管道（FIFO）防进程死锁；远程 Copy 型沙箱释放同步时跳过非法 UTF-8 文件名与大小写/Unicode 别名冲突。3) 租约与代际一致性恢复（sandbox/lease.py + aio_sandbox/）：每次工具调用持独立 lease，连接中断立即停借旧客户端，下次获取校验容器物理 ID 与 deerflow.generation 标签防止误复用到重建实例；若已发出的 Shell/Bash 命令响应丢失或回执损坏，AIO 显式回报 outcome unknown 并退役会话，绝不盲目重放有副作用命令；多 Worker 共享云沙箱支持 sandbox.ownership.type: redis，托管异步运行可开启 sandbox.prewarm 预热与首轮模型推理重叠降首字延迟。',
      codeOrConfigAnchors: [
        'deerflow/sandbox/sandbox_provider.py & sandbox/lease.py (per-tool lease + instance recovery)',
        'deerflow/community/aio_sandbox/ (Docker / K8s Provisioner + deerflow.generation label + Redis ownership)',
        'Virtual path isolation: /mnt/user-data/{workspace,uploads,outputs} + read-only /mnt/skills',
        'No blind retry on lost shell receipt + .upload-*.part atomic staging + sandbox.prewarm',
      ],
      resumeAngles: [
        '构建面向长程编码/调研 Agent 的隔离沙箱与虚拟文件系统：通过统一 SandboxProvider 适配本地开发与 Docker/K8s/云沙箱，按 thread_id 映射虚拟路径与只读技能目录，以工具级 Lease + 实例代际校验解决断连恢复与并发释放，并在命令回执丢失时退役会话避免副作用重放。',
      ],
      interviewProbes: [
        'Agent 在远程容器沙箱里执行一条带副作用的 Bash 命令时如果网络断连导致响应丢失，为什么不能自动重试？应该如何做实例代际校验与安全恢复？',
        '高并发多副本 Gateway 共享云沙箱池时，如何通过 Redis 所有权租约和 sandbox.prewarm 兼顾资源隔离与首轮响应延迟？',
      ],
    },
    {
      id: 'deerflow_runtime_security_extensibility',
      title: '多端统一运行时、可插拔知识检索契约与零信任安全边界',
      keywords: [
        'security',
        '安全',
        'channel',
        'feishu',
        'slack',
        'steer',
        'queue',
        'knowledge_search',
        'ragflow',
        'lightrag',
        'pii_redaction',
        'trust boundary',
        'rbac',
        'authz',
        'im',
      ],
      sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/security.md',
      internalsSummary:
        'DeerFlow 在企业多端落地时把通道、检索与安全收敛到同一运行时边界：1) 全通道统一内核：Web UI、TUI、定时调度器与飞书/Slack/Telegram/Discord/钉钉/企微/微信/GitHub 通道全部经 Gateway 复用同一 RunManager/StreamBridge；运行中支持 Queue（附带上传文件排入下一轮）与 Steer（在安全工具边界暂停子 Agent 并动态纠偏当前任务）。2) 只读知识检索扩展契约（deerflow/knowledge/）：统一抽象 knowledge_search / knowledge_entries_search / entity_relations_search，原生对接 RAGFlow、LightRAG 等外部知识库；TLS 证书加载移至工作线程避开阻塞异步事件循环；共享 scope admission（不支持的过滤条件 fail-closed 绝不擅自放大检索范围）与引用预算裁剪。3) 零信任运行边界（docs/guide/security.md + authz/）：外部 API 严禁客户端提交 system/developer 角色消息（HTTP 400 防 Prompt 注入持久化）；对 body.context 与 body.config 双向清洗 non_interactive、disable_clarification、github_token 与 sandbox 句柄（仅内部鉴权调用方放行，普通调用一律按鉴权态重写）；默认仅监听 127.0.0.1 回环地址（CI 强门禁防误暴露）；可选 pii_redaction 使用键控稳定占位符对用户消息、远程工具输出、压缩摘要、记忆写入与 /goal 裁判统一脱敏且不落盘明文映射。',
      codeOrConfigAnchors: [
        'deerflow/knowledge/ (contract.py + scope admission fail-closed + RAGFlow/LightRAG adapters)',
        'backend/app/channels/ (Feishu/Slack/DingTalk/WeCom/GitHub unified over Gateway RunManager)',
        'docs/guide/security.md (HTTP 400 on external system/developer role + dual context/config scrubbing)',
        'Queue & Steer mid-run control + pii_redaction keyed placeholders + loopback-by-default CI guard',
      ],
      resumeAngles: [
        '建设企业级 Agent 运行时安全与多端扩展底座：将 Web/IM/定时任务统一收敛至支持 Queue/Steer 干预的 Gateway 运行时，对接遵循 fail-closed 权限门禁的 RAGFlow 检索契约，并在入口层落地 external system role 拦截、context/config 双向字段清洗与键控 PII 脱敏。',
      ],
      interviewProbes: [
        '为什么企业级 Agent 网关必须同时在 body.context 和 body.config 两个入口清洗客户端传入的 sandbox、non_interactive 等控制字段，并拦截外部 system role 消息？',
        '当用户在一个运行长达几分钟的 Agent 任务中途发来纠偏消息（Steer）时，系统应该在哪个边界暂停主 Agent 和子 Agent，才能既响应及时又不破坏进行中的工具副作用？',
      ],
    },
  ],
};

export const BUILTIN_FRAMEWORK_SKILLS: FrameworkSkill[] = [
  RAGFLOW_BUILTIN_SKILL,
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
  const maxPerSkill = params.maxTopicsPerSkill ?? 3;
  const maxTotal = params.maxTotalTopics ?? 4;

  const activeEntries: Array<{ skill: FrameworkSkill; reason: 'pinned' | 'auto_matched' }> = [];
  for (const skill of params.skills) {
    if (disabledSet.has(skill.id) || skill.topics.length === 0) continue;
    if (pinnedSet.has(skill.id)) {
      activeEntries.push({ skill, reason: 'pinned' });
    } else if (skillMatchesCorpus(skill, corpusLower)) {
      activeEntries.push({ skill, reason: 'auto_matched' });
    }
  }

  if (activeEntries.length === 0) {
    return { matches: [], promptBlock: '' };
  }

  const matches: RetrievedSkillMatch[] = [];
  let remainingBudget = maxTotal;

  for (const entry of activeEntries) {
    if (remainingBudget <= 0) break;
    const ranked = entry.skill.topics
      .map((topic, index) => ({ topic, score: scoreTopic(topic, corpusLower, index) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(maxPerSkill, remainingBudget))
      .map((item) => item.topic);

    if (ranked.length > 0) {
      matches.push({
        skill: entry.skill,
        reason: entry.reason,
        topics: ranked,
      });
      remainingBudget -= ranked.length;
    }
  }

  if (matches.length === 0) {
    return { matches: [], promptBlock: '' };
  }

  const lines: string[] = [
    '已挂载的官方框架技术知识库（Framework Docs & Source Skills，以下技术原理、公式、配置项与源码路径均经官方文档与仓库源码核实，请优先准确引用最贴合当前项目的 1-2 个核心机制，严禁篡改参数含义或生硬堆砌全部主题）：',
  ];

  for (const match of matches) {
    lines.push(
      `=== 框架知识库：${match.skill.name}（${match.skill.versionNote || '官方文档/源码'} | ${match.skill.docsHomeUrl}）===`,
    );
    for (const topic of match.topics) {
      lines.push(`【${topic.title}】（来源：${topic.sourceUrl}）`);
      lines.push(`- 官方文档与源码底层机制：${topic.internalsSummary}`);
      if (topic.codeOrConfigAnchors.length > 0) {
        lines.push(`- 关键源码/参数锚点：${topic.codeOrConfigAnchors.join('；')}`);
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
