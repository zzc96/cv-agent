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
const CALIBRATED_EVAL_SCOPE_REGEX =
  /(?:\d+\s*条(?:评测|测试|查询|样题|样本)|同模型裁判|离线(?:评测|测试)集|覆盖层|评测报告|实测(?:口径|基准))/;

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
  { phrase: '空洞自夸结论', regex: /(?:获得了?(?:一致)?好评|深受好评|表现优异|(?:个人)?能力(?:得到|获得)了?(?:极大|显著|大幅)提升|(?:圆满|出色)完成了?(?:任务|开发|工作))/ },
];

const CONCRETE_EVIDENCE_REGEX =
  /(?:\d+(?:\.\d+)?\s*(?:%|ms|s|秒|qps|tps|万|亿|k|m|gb|mb|倍)|从\s*\S+\s*(?:降|提|缩短|优化|压缩)至|基线|对比|相比|较(?:原|传统|常规)|替代(?:了)?(?:原先|原有|传统|手工|人工)|复用到|复用至|消除(?:了)?[^，。；;]{1,16}(?:错|漏|漂移|断裂|超时|死循环|崩溃|丢失|oom)|ab\s*实验|a\/b|p9[59]|auc|ks|f1|recall@\d|ndcg|ttft)/i;

const TRADEOFF_KEYWORDS = [
  '权衡',
  'tradeoff',
  'trade-off',
  '对比',
  '相比',
  '常规',
  '原方案',
  '取舍',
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
  '顽疾',
  '攻克',
  '稳定性',
  '保障机制',
  '复用',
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
  const isVisikyStyle = draft.writingStyle === 'visiky';
  const isModularStyle = draft.writingStyle === 'modular';
  const missingParts: string[] = [];
  if (draft.background.trim().length < 15) {
    missingParts.push(
      isVisikyStyle
        ? '项目描述过短（少于 15 字）'
        : isModularStyle
          ? '项目概述过短（少于 15 字）'
          : '项目背景过短（少于 15 字）',
    );
  }
  const nonEmptyChallenges = draft.challenges.filter((c) => c.trim().length > 0);
  const nonEmptyOutcomes = draft.outcomes.filter((o) => o.trim().length > 0);
  if (isVisikyStyle) {
    if (
      nonEmptyChallenges.length === 0 &&
      nonEmptyOutcomes.length === 0 &&
      draft.architecture.trim().length < 15
    ) {
      missingParts.push('缺少主要工作内容');
    }
  } else if (isModularStyle) {
    if (nonEmptyChallenges.length < 2 && nonEmptyOutcomes.length === 0) {
      missingParts.push('缺少按技术模块拆分的要点（建议至少 3-6 条）');
    }
  } else {
    if (nonEmptyChallenges.length === 0) {
      missingParts.push('缺少核心难点与解决过程');
    }
    if (nonEmptyOutcomes.length === 0) {
      missingParts.push('缺少可验证的工程或量化结果');
    }
  }
  if (missingParts.length > 0) {
    findings.push({
      ruleId: 'missing_grounding',
      severity: 'error',
      message: `项目内容缺少落地依据：${missingParts.join('、')}。`,
      excerpt: draft.background.trim().slice(0, 60) || '(内容为空)',
      suggestion: isVisikyStyle
        ? '补充 1-2 句平实的项目描述，以及 2-4 条包含具体做法、攻克顽疾或落地变化的主要工作分条。'
        : isModularStyle
          ? '补充 1 句直击痛点的项目概述，以及 4-6 条「模块名：动作 + 具体技术/阈值 + 前后量化对比或工程结果（带口径）」分条。'
          : '补充真实业务背景、至少 1 条具体工程难点，以及带口径的量化结果或实施前后工程对比（未核实数字请用 [待核实] 标注）。',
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
    if (VERIFY_MARKER_REGEX.test(sentence) || CALIBRATED_EVAL_SCOPE_REGEX.test(sentence)) {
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
            message:
              item.phrase === '空洞自夸结论'
                ? '表述偏向自夸式结论，建议提供具体论据并把结论留给面试官自己得出。'
                : `表述「${item.phrase}」过于空泛，未说明具体做法或基线对比。`,
            excerpt: sentence.slice(0, 80),
            suggestion:
              '改为“遇到什么问题 -> 常规做法局限 -> 做了什么具体改动 -> 实施前后对比或基线指标变化”，点到为止、绝不自夸。',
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
    /(?:提升|提高|降低|下降|缩短|减少|压缩|压降|达到|超过|高于|低于|覆盖|上线|支撑|节省|拦截|稳定在|保持在|控制|从\s*\S+\s*(?:降|提|缩短|压)|沉淀|可复用|复用到|复用至|替代(?:了)?|消除(?:了)?|补齐(?:了)?|避免(?:了)?|交付|跑通|落地复用|(?:被|获)(?:团队|业务|研发|同事|下游|内部)[^，。；;]{0,6}(?:采纳|复用|认可)|解决(?:了)?[^，。；;]{1,12}(?:问题|故障|报错|错检|漏检|断裂|死循环|超时|瓶颈|痛点))/;
  const pseudoOutcomes = nonEmptyOutcomes.filter(
    (line) => PSEUDO_OUTCOME_REGEX.test(line) && !RESULT_ACTION_REGEX.test(line),
  );
  if (pseudoOutcomes.length > 0) {
    findings.push({
      ruleId: 'shallow_abstraction',
      severity: 'warn',
      message: '成果描述写成了「监控/统计计划」，缺少可量化的变化方向或实施前后的具体工程结果。',
      excerpt: pseudoOutcomes[0].slice(0, 80),
      suggestion:
        '改为“基线对比下的结果变化”或“实施前后工程对比/可复用交付”，例如「Recall@5 较纯向量基线提升 [待核实]」或「对比原固定切片消除跨页表头丢失问题，沉淀为团队可复用解析组件」。',
    });
  }

  const HIGH_LEVEL_CONCEPTS_REGEX = /(?:混合检索|重排|状态机|多智能体|微调|lora|deer-?flow|weknora|langgraph|langchain|llamaindex|ragflow|dify|eino|agentscope)/i;
  const CONCRETE_MECHANISM_REGEX =
    /(?:rrf|bm25|hnsw|cross-?encoder|bge|parent|父子|sub-?chunks?|ast|chunk|overlap|滑窗|payload|前置过滤|checkpointer|state|reducer|interrupt|send|tool\s*binding|动态绑定|动态加权|动态调权|加权融合|observation|前缀缓存|prefix\s*caching|vllm|pagedattention|awq|q_proj|rank|qlora|dpo|grpo|bf16|onnx|tensorrt|redis|kafka|celery|woe|psi|shap|oot|特征穿越|蒸馏|量化|globalpointer|crf|表格|deepdoc|yolov10|tsr|dla|title\s*chunker|pagerank|metadata_condition|infinity|pageindex|to\s*skills|compose\.workflow|decision_judge|datrie|session_pool|normalize|deermem|fts5|hybrid-v1|deferred|tool_search|subagent|turn_budget|recursion_limit|dangling|loop_detection|mcp_tasks|context_snapshot|aiosandbox|sandboxprovider|hitl|tool_receipt|task_continuity|skill_activation|middleware|paradedb|mmr|jaccard|headertrackerhook|compositescore|enrichedpassage|cleanpassage|selectmmr|negativequestions|docreader|rapidocr|query_expansion|raptor|graphrag)/i;
  if (
    !isVisikyStyle &&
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

  // 7. Implausible premises & causal logic jumps
  const proseForPremise = [
    draft.background,
    draft.architecture,
    ...draft.challenges,
    ...draft.outcomes,
  ]
    .filter(Boolean)
    .join('\n');

  const MASSIVE_EXPERT_LABEL_REGEX =
    /(?:大规模|海量|大量|数万|十万|几十万|百万)[条份级个]?(?:的)?(?:领域)?(?:专家|人工|医生|律师|风控专家)(?:手工|精细|精)?标注|(?:专家|人工)(?:手工)?标注(?:了)?(?:大规模|海量|数万|十万|几十万|百万)/;
  const NEGATED_EXPERT_LABEL_REGEX =
    /(?:无|缺乏|缺少|没有|不依赖|无法|避免|摆脱|难(?:以)?(?:拿到|获取|获得))[^，。；;]{0,8}(?:大规模|海量|大量|数万|十万|几十万|百万)[条份级个]?(?:的)?(?:领域)?(?:专家|人工|医生|律师|风控专家)/;
  const LOW_COST_LABEL_QUALIFIER_REGEX =
    /(?:主动学习|抽检|抽样|弱监督|预标|粗标|少量|半监督|伪标签)/;

  for (const sentence of sentences) {
    const massiveExpertMatch = MASSIVE_EXPERT_LABEL_REGEX.exec(sentence);
    if (
      massiveExpertMatch &&
      !NEGATED_EXPERT_LABEL_REGEX.test(sentence) &&
      !LOW_COST_LABEL_QUALIFIER_REGEX.test(sentence) &&
      !VERIFY_MARKER_REGEX.test(sentence)
    ) {
      findings.push({
        ruleId: 'implausible_premise',
        severity: 'error',
        message: `前提存疑：宣称依赖「${massiveExpertMatch[0]}」，现实业务中很难低成本拿到大规模专家精标样本。`,
        excerpt: sentence.slice(0, 80),
        suggestion:
          '改为真实的低成本标签构造路径：如业务自然闭环结果（违约/流失/结案/点击回流）、规则+弱监督/银标冷启动，或仅对高不确定性边界样本用主动学习少量专家抽检。',
      });
      break;
    }
  }

  const SUPERVISED_ML_MODEL_REGEX =
    /(?:(?<![A-Za-z])lr(?![A-Za-z])|逻辑回归|lightgbm|xgboost|catboost|gbdt|随机森林|评分卡|预测模型|分类器|排序模型)/i;
  const SUPERVISED_ML_ACTION_REGEX = /(?:预测|训练|建模|拟合|打分|二分类|多分类|排序)/;
  const EXPLICIT_SUPERVISED_REGEX = /(?:监督学习|有监督训练)/;
  const DATA_LABEL_ORIGIN_REGEX =
    /(?:正负样本|标签|标注|日志|点击|转化|成交|复购|逾期|违约|欺诈|投诉|工单|结案|退货|流失|回流|观察期|表现期|弱监督|半监督|伪标签|主动学习|规则|冷启动|银标|负采样|合成|抽检|抽样|反馈|历史记录|历史数据|基准集|评测集|黄金集|埋点|行为数据)/;

  const claimsSupervisedMl =
    (SUPERVISED_ML_MODEL_REGEX.test(proseForPremise) &&
      SUPERVISED_ML_ACTION_REGEX.test(proseForPremise)) ||
    EXPLICIT_SUPERVISED_REGEX.test(proseForPremise);
  if (claimsSupervisedMl && !DATA_LABEL_ORIGIN_REGEX.test(fullText)) {
    findings.push({
      ruleId: 'implausible_premise',
      severity: 'warn',
      message: '前提缺口：提到了监督模型预测/训练，但未说明训练样本与正负标签从何而来或冷启动如何跑通。',
      excerpt: proseForPremise.slice(0, 80),
      suggestion:
        '补齐数据与标签前提：交代原始业务日志/自然结案回流如何定义正负样本，或无标注冷启动阶段如何通过规则基线/弱监督/抽检飞轮攒出首批训练集。',
    });
  }

  const HEAVY_PARADIGM_REGEX =
    /(?:多智能体|multi-?agent|graphrag|知识图谱|强化学习|(?<![A-Za-z])(?:rlhf|grpo|dpo)(?![A-Za-z])|全参微调)/i;
  const CAUSAL_EVOLUTION_REGEX =
    /(?:基线|baseline|初版|v0|v1|演进|迭代|对比|取代|替代|针对|瓶颈|受限|不足|失真|失败|误杀|幻觉|膨胀|成本|延迟|解决|由于|因为|暴露|局限|冷启动)/i;
  if (
    archAndChallenges.length >= 40 &&
    HEAVY_PARADIGM_REGEX.test(archAndChallenges) &&
    !CAUSAL_EVOLUTION_REGEX.test(archAndChallenges)
  ) {
    findings.push({
      ruleId: 'implausible_premise',
      severity: 'warn',
      message: '逻辑跳步：直接上了重型架构或训练范式，缺少“从务实基线暴露瓶颈再演进”的因果动机。',
      excerpt: archAndChallenges.slice(0, 80),
      suggestion:
        '按故事因果线补齐前因：先说明简单基线（v0）暴露了什么具体瓶颈，再解释为什么必须引入当前重型方案及其成本/收益边界。',
    });
  }

  const allVerifyMatches = proseForPremise.match(/[\[【]\s*待(?:核实|确认)[^\]】]*[\]】]/g) ?? [];
  if (allVerifyMatches.length >= 6) {
    findings.push({
      ruleId: 'missing_grounding',
      severity: 'warn',
      message: `正文中出现了 ${allVerifyMatches.length} 处 [待核实] 占位，读起来像半成品模板。`,
      excerpt: allVerifyMatches.slice(0, 6).join(' '),
      suggestion:
        '[待核实] 仅应保留在缺失的具体量化数字处（建议单个项目 2-4 处；无显赫大数字时可改用「解题对比与成长」写法以实施前后工程对比替代硬凑占位），请把其余核对事项移至下方「面试前待核实指标清单」。',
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
