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
}

export const SUGGESTED_DOC_PRESETS: FrameworkDocUrlPreset[] = [
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 源码 · 混合检索与 Rerank 归一化 (reranker.go)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
    hint: 'GitHub 直连免代理：RerankByModel / NormalizeRerankScores / 权重融合公式',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 源码 · Agentic RAG 证据相关性判定 (decision_judge.go)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/agentic_rag/decision_judge.go',
    hint: 'GitHub 直连免代理：Step-Relevance 模板、阈值标定与熔断保护',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 源码 · Canvas Eino 工作流调度 (scheduler.go)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/agent/canvas/scheduler.go',
    hint: 'GitHub 直连免代理：DSL 编译至 CloudWeGo Eino compose.Workflow',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 源码 · 知识编译存储与队列 (storage.md)',
    url: 'https://github.com/infiniflow/ragflow/blob/main/internal/ingestion/knowledge_compile/storage.md',
    hint: 'GitHub 直连免代理：DB 事务队列 + NATS 唤醒 + compile_kwd/type_kwd',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 官网 · Dataset 配置与解析切片',
    url: 'https://ragflow.io/docs/dataset_configuration',
    hint: 'DeepDoc / General & Title Chunker / Extractor / Indexer（需本地代理或手动粘贴）',
  },
  {
    frameworkId: 'ragflow',
    frameworkName: 'RAGFlow',
    label: 'RAGFlow 官网 · 检索测试与参数调优',
    url: 'https://ragflow.io/docs/retrieval_testing',
    hint: 'keyword_similarity_weight / threshold / rerank / metadata',
  },
  {
    frameworkId: 'eino',
    frameworkName: 'Eino',
    label: 'Eino 源码 · CloudWeGo Eino Compose README',
    url: 'https://github.com/cloudwego/eino/blob/main/README.md',
    hint: 'GitHub 直连免代理：Go 强类型 Chain/Graph 编排、Stream 与 Callback',
  },
  {
    frameworkId: 'langgraph',
    frameworkName: 'LangGraph',
    label: 'LangGraph 源码 · README 与核心概念',
    url: 'https://github.com/langchain-ai/langgraph/blob/main/README.md',
    hint: 'GitHub 直连免代理：StateGraph / Reducer / Checkpointer / interrupt',
  },
  {
    frameworkId: 'agentscope',
    frameworkName: 'AgentScope',
    label: 'AgentScope 源码 · README 与多智能体架构',
    url: 'https://github.com/agentscope-ai/agentscope/blob/main/README.md',
    hint: 'GitHub 直连免代理：MsgHub 消息路由、并发与可观测',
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

export const BUILTIN_FRAMEWORK_SKILLS: FrameworkSkill[] = [RAGFLOW_BUILTIN_SKILL];

export function mergeFrameworkSkills(customSkills: FrameworkSkill[]): FrameworkSkill[] {
  const map = new Map<string, FrameworkSkill>();
  for (const builtin of BUILTIN_FRAMEWORK_SKILLS) {
    map.set(builtin.id, {
      ...builtin,
      topics: [...builtin.topics],
    });
  }

  for (const custom of customSkills) {
    const existing = map.get(custom.id);
    if (existing) {
      const existingTopicIds = new Set(existing.topics.map((t) => t.id));
      const mergedTopics = [
        ...existing.topics,
        ...custom.topics.filter((t) => !existingTopicIds.has(t.id)),
      ];
      const mergedAliases = Array.from(new Set([...existing.aliases, ...custom.aliases]));
      map.set(custom.id, {
        ...existing,
        aliases: mergedAliases,
        lastSyncedAt: custom.lastSyncedAt || existing.lastSyncedAt,
        topics: mergedTopics,
      });
    } else {
      map.set(custom.id, custom);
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
