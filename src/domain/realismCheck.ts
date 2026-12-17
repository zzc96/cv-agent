import type { ProjectStructuredDraft, RealismFinding } from './types';

interface BuzzwordPattern {
  label: string;
  regex: RegExp;
}

const BUZZWORD_PATTERNS: BuzzwordPattern[] = [
  { label: 'RAG', regex: /(?<![A-Za-z])rag(?![A-Za-z])/gi },
  { label: 'Agent', regex: /(?<![A-Za-z])agent(?![A-Za-z])/gi },
  { label: '多智能体', regex: /多智能体|multi-?agent/gi },
  { label: '知识图谱', regex: /知识图谱|knowledge\s*graph|graphrag/gi },
  { label: '微调', regex: /微调/g },
  { label: 'LoRA', regex: /(?<![A-Za-z])q?lora(?![A-Za-z])/gi },
  { label: 'SFT', regex: /(?<![A-Za-z])sft(?![A-Za-z])/gi },
  { label: '多模态', regex: /多模态|multimodal/gi },
  { label: '强化学习', regex: /强化学习/g },
  { label: 'RLHF', regex: /(?<![A-Za-z])(rlhf|dpo|grpo)(?![A-Za-z])/gi },
  { label: '联邦学习', regex: /联邦学习/g },
  { label: '端到端赋能', regex: /端到端赋能/g },
  { label: '全面赋能', regex: /全面赋能/g },
  { label: '颠覆性', regex: /颠覆性/g },
  { label: '全链路赋能', regex: /全链路赋能|大模型赋能/g },
  { label: '自主进化', regex: /自主进化|自进化|自主闭环/g },
  { label: 'MCP', regex: /(?<![A-Za-z])mcp(?![A-Za-z])/gi },
  { label: 'LangGraph', regex: /(?<![A-Za-z])(langgraph|autogen|crewai)(?![A-Za-z])/gi },
];

const EXTREME_METRIC_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: '99.9%+ 极端准确率/可用性', regex: /(?:99\.9\d*%|100(?:\.0+)?%|>?\s*99\.\d%)/g },
  { label: '10 倍以上极端倍率', regex: /(?:[1-9]\d+(?:\.\d+)?\s*倍|十倍|百倍)/g },
  { label: '200%+ 极端增幅', regex: /(?<![\d.])(?:[2-9]\d{2}|\d{4,})(?:\.\d+)?%/g },
  {
    label: '绝对化零失误宣称',
    regex: /(?:彻底消除幻觉|完全消除幻觉|零幻觉|零误差|零延迟|彻底解决幻觉|100%\s*准确)/g,
  },
];

const VERIFY_MARKER_REGEX = /[\[【]\s*待(?:核实|确认)/;

const VAGUE_PHRASE_PATTERNS: Array<{ phrase: string; regex: RegExp }> = [
  { phrase: '负责开发', regex: /负责开发/ },
  { phrase: '参与开发', regex: /参与开发/ },
  { phrase: '参与优化', regex: /参与优化/ },
  { phrase: '负责优化', regex: /负责优化/ },
  { phrase: '提升了性能', regex: /提升了性能/ },
  { phrase: '提升了效果', regex: /提升了效果/ },
  { phrase: '取得了良好效果', regex: /取得了?良好效果/ },
  { phrase: '效果显著', regex: /效果显著|显著提升了效果/ },
  { phrase: '进行调优', regex: /进行了?(?:参数)?调优/ },
];

const CONCRETE_EVIDENCE_REGEX =
  /(?:\d+(?:\.\d+)?\s*(?:%|ms|s|秒|qps|tps|万|亿|k|m|gb|mb|倍)|从\s*\S+\s*(?:降|提|缩短|优化|压缩)至|基线|对比|ab\s*实验|a\/b|p9[59]|auc|ks|f1|recall@\d|ndcg|ttft)/i;

const TRADEOFF_KEYWORDS = [
  '权衡',
  'tradeoff',
  'trade-off',
  '对比',
  '基线',
  'baseline',
  '延迟',
  '耗时',
  'ttft',
  'p99',
  'p95',
  '成本',
  'token',
  '边界',
  '降级',
  '兜底',
  '熔断',
  '召回',
  '吞吐',
  'qps',
  '一致性',
  '约束',
  '选型',
  '替代',
  '缺点',
  '局限',
  '瓶颈',
  '超时',
  '重试',
  '漂移',
  '泄露',
  '误杀',
  '长尾',
];

function collectSentences(draft: ProjectStructuredDraft): string[] {
  const rawChunks = [
    draft.background,
    draft.architecture,
    ...draft.challenges,
    ...draft.outcomes,
  ];
  const sentences: string[] = [];
  for (const chunk of rawChunks) {
    if (!chunk) continue;
    const parts = chunk
      .split(/[\n。；;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    sentences.push(...parts);
  }
  return sentences;
}

export function lintProjectDraft(
  draft: ProjectStructuredDraft,
  projectName = '',
): RealismFinding[] {
  const findings: RealismFinding[] = [];
  const fullText = [
    projectName,
    draft.background,
    draft.architecture,
    ...draft.challenges,
    ...draft.outcomes,
    draft.techStack.join(' '),
  ]
    .filter(Boolean)
    .join('\n');

  // 1. Grounding completeness
  const missingParts: string[] = [];
  if (draft.background.trim().length < 15) {
    missingParts.push('项目背景过短（少于 15 字）');
  }
  const nonEmptyChallenges = draft.challenges.filter((c) => c.trim().length > 0);
  if (nonEmptyChallenges.length === 0) {
    missingParts.push('缺少核心难点与解决过程');
  }
  const nonEmptyOutcomes = draft.outcomes.filter((o) => o.trim().length > 0);
  if (nonEmptyOutcomes.length === 0) {
    missingParts.push('缺少可验证的量化成果');
  }
  if (missingParts.length > 0) {
    findings.push({
      ruleId: 'missing_grounding',
      severity: 'error',
      message: `项目内容缺少落地依据：${missingParts.join('、')}。`,
      excerpt: draft.background.trim().slice(0, 60) || '(内容为空)',
      suggestion: '补充真实业务背景、至少 1 条具体工程难点以及带口径的结果（未核实数据请用 [待核实: ...] 标注）。',
    });
  }

  // 2. Buzzword stacking & repetitive buzzword padding
  const matchedLabels: string[] = [];
  let maxSingleRepeat = 0;
  let mostRepeatedLabel = '';
  for (const item of BUZZWORD_PATTERNS) {
    const matches = fullText.match(item.regex);
    if (matches && matches.length > 0) {
      matchedLabels.push(item.label);
      if (matches.length > maxSingleRepeat) {
        maxSingleRepeat = matches.length;
        mostRepeatedLabel = item.label;
      }
    }
  }

  const proseText = [draft.architecture, ...draft.challenges].join('\n').toLowerCase();
  const hasTradeoffMechanics = TRADEOFF_KEYWORDS.some((kw) => proseText.includes(kw));

  if (matchedLabels.length >= 6) {
    findings.push({
      ruleId: 'buzzword_stacking',
      severity: matchedLabels.length >= 8 ? 'error' : 'warn',
      message: `单项目堆砌了 ${matchedLabels.length} 个热门概念，容易被面试官质疑真实边界。`,
      excerpt: matchedLabels.slice(0, 8).join(' / '),
      suggestion: '只保留该项目真正落地且你能讲透底层机制的 2-4 项核心技术，删去蹭热点的泛化词汇。',
    });
  } else if (maxSingleRepeat >= 5 && !hasTradeoffMechanics) {
    findings.push({
      ruleId: 'buzzword_stacking',
      severity: 'warn',
      message: `热词「${mostRepeatedLabel}」重复出现 ${maxSingleRepeat} 次，但缺少具体工程实现细节。`,
      excerpt: `${mostRepeatedLabel}（出现 ${maxSingleRepeat} 次）`,
      suggestion: '用具体的数据流、模块职责和边界约束替代重复的概念名词。',
    });
  }

  // 3. Unverified extreme metrics
  const sentences = collectSentences(draft);
  const flaggedExtremeExcerpts = new Set<string>();
  for (const sentence of sentences) {
    if (VERIFY_MARKER_REGEX.test(sentence)) {
      continue;
    }
    for (const pattern of EXTREME_METRIC_PATTERNS) {
      pattern.regex.lastIndex = 0;
      const match = pattern.regex.exec(sentence);
      if (match) {
        const excerpt = sentence.slice(0, 80);
        if (!flaggedExtremeExcerpts.has(excerpt)) {
          flaggedExtremeExcerpts.add(excerpt);
          findings.push({
            ruleId: 'unverified_extreme_metric',
            severity: 'error',
            message: `检测到未经核实的极端指标宣称（${match[0]}），面试中极易被追问评测口径。`,
            excerpt,
            suggestion: '若该指标为真实生产数据，请补充评测集口径与基线；若尚未确认，请标注 [待核实: 填写实际口径与数值]。',
          });
        }
        break;
      }
    }
  }

  // 4. Vague verbs without concrete mechanism or baseline
  const flaggedVague = new Set<string>();
  for (const sentence of sentences) {
    if (CONCRETE_EVIDENCE_REGEX.test(sentence)) {
      continue;
    }
    for (const item of VAGUE_PHRASE_PATTERNS) {
      if (item.regex.test(sentence)) {
        const key = `${item.phrase}:${sentence.slice(0, 40)}`;
        if (!flaggedVague.has(key)) {
          flaggedVague.add(key);
          findings.push({
            ruleId: 'vague_verb',
            severity: 'warn',
            message: `表述「${item.phrase}」过于空泛，未说明具体做法或基线对比。`,
            excerpt: sentence.slice(0, 80),
            suggestion: '改为“针对什么瓶颈 -> 做了什么具体改动 -> 相对基线指标变化（或 [待核实]）”。',
          });
        }
        break;
      }
    }
  }

  // 5. Missing tradeoff / constraint vocabulary in architecture & challenges
  const archAndChallenges = [draft.architecture, ...draft.challenges].join('\n').trim();
  if (archAndChallenges.length > 0 && !hasTradeoffMechanics) {
    findings.push({
      ruleId: 'missing_tradeoff',
      severity: 'warn',
      message: '架构与难点描述中缺少工程权衡或约束（如延迟、成本、召回、基线对比、降级兜底）。',
      excerpt: archAndChallenges.slice(0, 80),
      suggestion: '补充为什么选当前方案而不是替代方案，以及线上在延迟、成本、精度或异常降级上的具体取舍。',
    });
  }

  // 6. Shallow abstraction: generic tech categories, pseudo-outcomes, or slogan-only descriptions
  const GENERIC_STACK_CATEGORIES = new Set([
    '向量数据库',
    '向量库',
    '关系型数据库',
    '数据库',
    '大模型',
    '缓存',
    '消息队列',
    '深度学习框架',
    'rag',
    'agent',
  ]);
  const genericStackHits = draft.techStack
    .map((t) => t.trim())
    .filter((t) => GENERIC_STACK_CATEGORIES.has(t.toLowerCase()));
  if (genericStackHits.length > 0) {
    findings.push({
      ruleId: 'shallow_abstraction',
      severity: 'warn',
      message: `技术栈包含过于宽泛的类别统称（${genericStackHits.join(' / ')}），看不出具体落地组件选型。`,
      excerpt: genericStackHits.join(' / '),
      suggestion: '替换为具体工程组件名（例如 Qdrant/Milvus、BGE-M3、bge-reranker、LangGraph、vLLM、Redis）。',
    });
  }

  const PSEUDO_OUTCOME_REGEX = /(?:^|[，,、；;])\s*(?:按\S{1,12})?(?:统计|监控|记录|拆解|对比分析|评估)(?:了)?[^，。；;]{2,}/;
  const RESULT_ACTION_REGEX =
    /(?:提升|提高|降低|下降|缩短|减少|压缩|压降|达到|超过|高于|低于|覆盖|上线|支撑|节省|拦截|稳定在|保持在|控制|从\s*\S+\s*(?:降|提|缩短|压))/;
  const pseudoOutcomes = nonEmptyOutcomes.filter(
    (line) => PSEUDO_OUTCOME_REGEX.test(line) && !RESULT_ACTION_REGEX.test(line),
  );
  if (pseudoOutcomes.length > 0) {
    findings.push({
      ruleId: 'shallow_abstraction',
      severity: 'warn',
      message: '成果描述写成了「监控/统计计划」，缺少可量化的变化方向或业务/工程结果。',
      excerpt: pseudoOutcomes[0].slice(0, 80),
      suggestion: '改为“基线对比下的结果变化句式”，例如「Recall@5 较纯向量基线提升 [待核实]，P95 延迟压降至 [待核实]」。',
    });
  }

  const HIGH_LEVEL_CONCEPTS_REGEX = /(?:混合检索|重排|状态机|多智能体|微调|lora|deer-?flow|weknora|langgraph|langchain|llamaindex|ragflow|dify|eino|agentscope)/i;
  const CONCRETE_MECHANISM_REGEX =
    /(?:rrf|bm25|hnsw|cross-?encoder|bge|parent|父子|sub-?chunks?|ast|chunk|overlap|滑窗|payload|前置过滤|checkpointer|state|reducer|interrupt|send|tool\s*binding|动态绑定|动态加权|动态调权|加权融合|observation|前缀缓存|prefix\s*caching|vllm|pagedattention|awq|q_proj|rank|qlora|dpo|grpo|bf16|onnx|tensorrt|redis|kafka|celery|woe|psi|shap|oot|特征穿越|蒸馏|量化|globalpointer|crf|表格|deepdoc|yolov10|tsr|dla|title\s*chunker|pagerank|metadata_condition|infinity|pageindex|to\s*skills|compose\.workflow|decision_judge|datrie|session_pool|normalize|deermem|fts5|hybrid-v1|deferred|tool_search|subagent|turn_budget|recursion_limit|dangling|loop_detection|mcp_tasks|context_snapshot|aiosandbox|sandboxprovider|hitl|tool_receipt|task_continuity|skill_activation|middleware|paradedb|mmr|jaccard|headertrackerhook|compositescore|enrichedpassage|cleanpassage|selectmmr|negativequestions|docreader|rapidocr|query_expansion|raptor|graphrag)/i;
  if (
    archAndChallenges.length >= 60 &&
    HIGH_LEVEL_CONCEPTS_REGEX.test(archAndChallenges) &&
    !CONCRETE_MECHANISM_REGEX.test(archAndChallenges)
  ) {
    findings.push({
      ruleId: 'shallow_abstraction',
      severity: 'warn',
      message: '提到了 RAG / Agent / 微调等框架或概念，但缺少具体底层机制、参数策略或框架定制细节，容易显得偏浅。',
      excerpt: archAndChallenges.slice(0, 80),
      suggestion:
        '点明具体机制：例如切片/父子索引、BM25+Dense 与 RRF/动态加权、Cross-Encoder 精排、LangGraph State/Checkpointer 断点恢复、LoRA 注入层与 vLLM 部署等。',
    });
  }

  return findings;
}

export function computeRealismScore(findings: RealismFinding[]): number {
  let score = 100;
  for (const finding of findings) {
    score -= finding.severity === 'error' ? 18 : 10;
  }
  return Math.max(0, Math.min(100, score));
}
