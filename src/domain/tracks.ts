import type { LlmSettings, ProviderPresetId, TargetTrackId } from './types';

export interface TrackSpec {
  id: TargetTrackId;
  label: string;
  shortLabel: string;
  tagline: string;
  coreFocus: string[];
  engineeringSignals: string[];
  antiPatterns: string[];
  interviewThemes: string[];
}

export const TRACK_REGISTRY: Record<TargetTrackId, TrackSpec> = {
  ml_dm: {
    id: 'ml_dm',
    label: '传统机器学习 / 数据挖掘',
    shortLabel: '传统ML/数挖',
    tagline: '强调特征工程、样本构造、离线在线一致性与业务指标闭环',
    coreFocus: [
      '问题抽象与标签定义（正负样本构造、样本不均衡、数据泄露排查）',
      '特征工程与特征筛选（时序穿越校验、缺失值/长尾分布处理、特征重要性归因）',
      '模型选型与基线对比（LR/GBDT/XGBoost/LightGBM/CatBoost 与业务约束权衡）',
      '离线指标（AUC/KS/PR-AUC/NDCG）与线上 A/B 实验及核心业务转化联动',
    ],
    engineeringSignals: [
      '特征管道离线与在线一致性保障（Feature Store 或统一特征计算逻辑）',
      '推理延迟、模型体积与定时/实时打分链路稳定性',
      '数据漂移监控、周期性重训与特征回溯机制',
    ],
    antiPatterns: [
      '脱离业务标签直接堆砌深度学习或大模型名词',
      '只报离线 AUC 不谈样本泄露、上线效果或基线对比',
      '泛泛写“调参优化了模型效果”而无具体特征或样本分析',
    ],
    interviewThemes: [
      '为什么选树模型而不是神经网络，或者反之',
      '如何防止特征穿越与离线线上分布不一致',
      '线上 A/B 不显著或指标回落时怎么排查',
    ],
  },
  nlp: {
    id: 'nlp',
    label: 'NLP 算法与工程',
    shortLabel: 'NLP',
    tagline: '强调数据构建、任务建模、模型微调蒸馏与 Badcase 迭代闭环',
    coreFocus: [
      '任务拆解（分类、抽取/NER、语义检索/匹配、文本生成或纠错）与标注规范',
      '小模型微调与大/小模型协同（BERT/RoBERTa/DeBERTa、LoRA/SFT、知识蒸馏）',
      '长文本截断、领域词表、多标签/嵌套实体与边界样本治理',
      '离线黄金评测集建设、指标拆解（Macro-F1/EM/Recall@K）与 Badcase 归因',
    ],
    engineeringSignals: [
      '推理加速（ONNX/TensorRT/量化/批处理）与 P99 延迟控制',
      '规则兜底 + 模型打分 + 置信度阈值的混合流水线',
      '冷启动低资源数据增强与人工复核回流机制',
    ],
    antiPatterns: [
      '把所有 NLP 任务都硬写成“微调了大模型”却忽略成本与延迟',
      '不提数据清洗、标注一致性或具体错误类型',
      '只列模型名称（BERT/BGE/Qwen）不讲输入输出与评测方式',
    ],
    interviewThemes: [
      '数据量少或标注噪声大时如何提升模型上限',
      '为什么选择微调小模型而不是直接调用大模型 API',
      '线上最典型的一类 Badcase 是怎么定位并修复的',
    ],
  },
  agent: {
    id: 'agent',
    label: 'Agent 开发',
    shortLabel: 'Agent开发',
    tagline: '强调任务编排、工具调用稳定性、状态管理与轨迹级评测',
    coreFocus: [
      '控制流设计（显式状态机/DAG 编排 vs 自主 ReAct 循环的边界划分）',
      'Tool Calling / MCP 工具定义、参数校验、幂等性、超时重试与降级策略',
      'Context 与 Memory 管理（上下文压缩、历史摘要、短期状态与长期记忆隔离）',
      '多步执行的轨迹评测（Trajectory Eval）、成功率拆解、Token 与端到端延迟控制',
    ],
    engineeringSignals: [
      '高风险操作的人机确认（Human-in-the-loop）与权限/沙箱隔离',
      '工具调用失败时的错误回传格式与最大步数熔断机制',
      '可观测性追踪（每步输入输出、工具耗时、失败归因与回放调试）',
    ],
    antiPatterns: [
      '把单轮 Prompt 包装强行写成“多智能体自主协同系统”',
      '只堆砌 LangChain/LangGraph/AutoGen 框架名而不谈失败模式和状态设计',
      '回避幻觉调用、死循环、延迟过高和成本失控问题',
    ],
    interviewThemes: [
      '什么时候该用确定性工作流，什么时候才用自主 Agent',
      '工具调用参数错误、死循环或外部 API 超时怎么处理',
      '如何量化评测一个多步 Agent 改版后真的变好了',
    ],
  },
  llm_app: {
    id: 'llm_app',
    label: '大模型应用开发',
    shortLabel: '大模型应用',
    tagline: '强调 RAG 检索质量、结构化输出可靠性、防幻觉与成本/延迟治理',
    coreFocus: [
      'RAG 全链路优化（文档解析、语义/层级切分、混合检索 BM25+向量、Query 改写与 Rerank）',
      'Prompt 工程与结构化输出（JSON Schema 校验、自动修复重试、少样本动态检索）',
      '模型路由与成本延迟优化（大小模型分级路由、语义缓存、流式输出 TTFT 优化）',
      '幻觉抑制、引用溯源、安全护栏与自动化评测集（Faithfulness/Recall/人工盲测）',
    ],
    engineeringSignals: [
      '非结构化文档（表格、跨页 PDF、图片）解析失真治理',
      '知识库增量更新、权限过滤（ACL）与索引一致性',
      '线上日志回流、Badcase 标注飞轮与版本灰度发布',
    ],
    antiPatterns: [
      '只写“基于向量库+大模型搭建 RAG 问答”而无召回/精排/切分细节',
      '宣称“彻底消除幻觉”或“准确率 99%+”却无评测口径',
      '未区分检索失败和生成失败就盲目微调大模型',
    ],
    interviewThemes: [
      'RAG 回答错了，怎么判断是切分、召回、重排还是生成的问题',
      '怎么控制首字延迟（TTFT）和单次请求 Token 成本',
      'RAG、Prompt 工程和 SFT 微调分别适用于什么边界',
    ],
  },
};

export const TRACK_LIST: TrackSpec[] = [
  TRACK_REGISTRY.ml_dm,
  TRACK_REGISTRY.nlp,
  TRACK_REGISTRY.agent,
  TRACK_REGISTRY.llm_app,
];

export interface ProviderPreset {
  id: ProviderPresetId;
  label: string;
  apiBaseUrl: string;
  defaultApiKey?: string;
  defaultModel: string;
  suggestedModels: string[];
  corsNote: string;
}

export const PROVIDER_PRESETS: Record<ProviderPresetId, ProviderPreset> = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    corsNote: '直连通常可用；如遇浏览器跨域限制，开启本地 Python 辅助代理即可。',
  },
  siliconflow: {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    apiBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    suggestedModels: [
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
    ],
    corsNote: '支持国内直连与常见开源大模型。',
  },
  qwen: {
    id: 'qwen',
    label: '通义千问 DashScope',
    apiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    suggestedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    corsNote: '阿里云百炼兼容模式接口；若浏览器报 CORS 错误请开启本地代理。',
  },
  kimi: {
    id: 'kimi',
    label: 'Kimi (Moonshot)',
    apiBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-32k',
    suggestedModels: ['moonshot-v1-32k', 'moonshot-v1-128k'],
    corsNote: '适合长简历与多 JD 上下文处理。',
  },
  zhipu: {
    id: 'zhipu',
    label: '智谱 GLM',
    apiBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    suggestedModels: ['glm-4-plus', 'glm-4-air'],
    corsNote: '智谱开放平台 OpenAI 兼容端点。',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    apiBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    suggestedModels: [
      'deepseek/deepseek-chat',
      'openai/gpt-4o-mini',
      'anthropic/claude-3.7-sonnet',
    ],
    corsNote: '原生支持浏览器 CORS 直连，可切换多家模型。',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    apiBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1', 'o4-mini'],
    corsNote: '需本地网络可访问 OpenAI 端点。',
  },
  magpie: {
    id: 'magpie',
    label: 'Magpie 网关',
    apiBaseUrl: 'http://127.0.0.1:3425/v1',
    defaultApiKey: 'magpie',
    defaultModel: '',
    suggestedModels: [],
    corsNote:
      '在 Magpie 中安装并登录 WorkBuddy、Trae 等插件账号后，点下方「拉取模型列表」即可直接勾选对应模型。本机默认地址 http://127.0.0.1:3425/v1（密钥填 magpie，远程网关填 Gateway Key）；在 GitHub Pages 访问本机若遇跨域限制请开启本地代理。',
  },
  ollama: {
    id: 'ollama',
    label: '本地 Ollama',
    apiBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    suggestedModels: ['qwen2.5:14b', 'deepseek-r1:14b'],
    corsNote: '本地模型无需 API Key；在 GitHub Pages 访问本地需开启本地代理或配置 OLLAMA_ORIGINS。',
  },
  custom: {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口',
    apiBaseUrl: '',
    defaultModel: '',
    suggestedModels: [],
    corsNote: '填写任意兼容 /chat/completions 的 Base URL。',
  },
};

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  providerPreset: 'deepseek',
  apiBaseUrl: PROVIDER_PRESETS.deepseek.apiBaseUrl,
  apiKey: '',
  model: PROVIDER_PRESETS.deepseek.defaultModel,
  temperature: 0.35,
  companionUrl: 'http://127.0.0.1:8787',
  useCompanionProxy: false,
  magpieWebUrl: 'http://127.0.0.1:3430',
  githubToken: '',
};
