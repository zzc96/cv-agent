import { createDemoState } from '../state/workspaceStore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LLM_SETTINGS, PROVIDER_PRESETS } from '../domain/tracks';
import type { LlmSettings } from '../domain/types';
import {
  chatCompletion,
  chatCompletionJson,
  chatCompletionStream,
  extractJsonFromText,
  fetchAvailableModels,
  parseJsonBoundary,
  repairJsonStringEscapes,
  salvageTruncatedJsonObjects,
} from './llmClient';
import { detectMentionedFrameworks, selectRelevantDepthGuidance } from '../domain/depthRubric';
import {
  BUILTIN_FRAMEWORK_SKILLS,
  DEERFLOW_BUILTIN_SKILL,
  WEKNORA_BUILTIN_SKILL,
  mergeFrameworkSkills,
  retrieveFrameworkSkillContext,
} from '../domain/frameworkSkills';
import { lintProjectDraft, computeRealismScore } from '../domain/realismCheck';
import {
  askInterviewCoachWithLlm,
  condenseProjectDraftWithLlm,
  countDraftCharacters,
  deepenProjectDraftWithLlm,
  distillFrameworkDocToTopicWithLlm,
  distillFrameworkDocToTopicsWithLlm,
  expandProjectWithBlueprintLlm,
  expandProjectWithLlm,
  generateInterviewQAsWithLlm,
  tailorSummaryAndSkillsWithLlm,
} from './agentWorkflows';
import {
  discoverDocsSite,
  discoverGithubRepoDocs,
  fetchDocsSiteBundle,
  fetchGithubRepoBundle,
  fetchOfficialDocContent,
  normalizeOfficialDocUrl,
  parseGithubPagesUrl,
  parseGithubRepoUrl,
  scoreAndSelectRepoFiles,
} from './frameworkDocsFetcher';
import {
  buildJdBookmarkletCode,
  detectPlatformFromUrl,
  parseBookmarkletPayload,
} from './jdExtractor';
import { parseResumeHeuristically } from './resumeParser';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function makeSettings(overrides: Partial<LlmSettings> = {}): LlmSettings {
  return {
    ...DEFAULT_LLM_SETTINGS,
    apiKey: 'sk-test-secret',
    ...overrides,
  };
}

describe('llmClient JSON extraction and boundary parsing', () => {
  it('extracts JSON from markdown fences, prose wrappers, and strings with braces', () => {
    const fenced = '下面是结果：\n```json\n{"name":"检索系统","note":"含 {大括号} 字符串"}\n```\n请查收。';
    const parsed = parseJsonBoundary(
      fenced,
      (v): v is { name: string; note: string } =>
        v !== null && typeof v === 'object' && 'name' in v && 'note' in v,
      '测试',
    );
    expect(parsed).toEqual({ name: '检索系统', note: '含 {大括号} 字符串' });

    const inline = '好的，JSON如下：{"ok":true,"items":[1,2,3]} 完毕。';
    expect(JSON.parse(extractJsonFromText(inline))).toEqual({ ok: true, items: [1, 2, 3] });
  });

  it('retries once to repair malformed LLM JSON output in chatCompletionJson', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '抱歉，这里输出坏掉了 { "score": 88 ' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"score": 88, "ok": true}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    globalThis.fetch = fetchMock;

    const result = await chatCompletionJson(
      makeSettings(),
      [{ role: 'user', content: '返回评分 JSON' }],
      (val): val is { score: number; ok: boolean } =>
        Boolean(val) &&
        typeof val === 'object' &&
        typeof (val as { score?: unknown }).score === 'number' &&
        typeof (val as { ok?: unknown }).ok === 'boolean',
      '评分结果',
    );

    expect(result).toEqual({ score: 88, ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondCallBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(secondCallBody.messages.at(-1)?.content).toContain('未通过严格 JSON 校验');
  });

  it('routes through local companion proxy when useCompanionProxy is enabled', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock;

    const reply = await chatCompletion(
      makeSettings({
        useCompanionProxy: true,
        companionUrl: 'http://127.0.0.1:8787/',
      }),
      [{ role: 'user', content: 'ping' }],
      { jsonMode: true },
    );

    expect(reply).toBe('OK');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:8787/api/llm/proxy');
    const proxyBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      api_base_url: string;
      api_key: string;
      payload: { response_format?: { type: string } };
    };
    expect(proxyBody.api_base_url).toBe(DEFAULT_LLM_SETTINGS.apiBaseUrl);
    expect(proxyBody.api_key).toBe('sk-test-secret');
    expect(proxyBody.payload.response_format).toEqual({ type: 'json_object' });
  });

  it('gives actionable Chinese guidance on CORS / network failure and HTTP 401', async () => {
    globalThis.fetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(
      chatCompletion(makeSettings(), [{ role: 'user', content: 'hi' }]),
    ).rejects.toThrow(/CORS|本地代理/);

    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }),
    );
    await expect(
      chatCompletion(makeSettings(), [{ role: 'user', content: 'hi' }]),
    ).rejects.toThrow(/HTTP 401/);
  });

  it('fetches available models from Magpie direct /v1/models and via companion proxy', async () => {
    expect(PROVIDER_PRESETS.magpie.apiBaseUrl).toBe('http://127.0.0.1:3425/v1');
    expect(PROVIDER_PRESETS.magpie.defaultApiKey).toBe('magpie');

    const directFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ id: 'deepseek/deepseek-chat' }, { id: 'claude/claude-sonnet-4-5' }],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = directFetch;

    const directModels = await fetchAvailableModels(
      makeSettings({
        providerPreset: 'magpie',
        apiBaseUrl: PROVIDER_PRESETS.magpie.apiBaseUrl,
        apiKey: 'magpie',
      }),
    );
    expect(directModels).toEqual(['deepseek/deepseek-chat', 'claude/claude-sonnet-4-5']);
    expect(directFetch.mock.calls[0][0]).toBe('http://127.0.0.1:3425/v1/models');

    const proxyFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ id: 'openai/gpt-4o' }],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = proxyFetch;

    const proxiedModels = await fetchAvailableModels(
      makeSettings({
        providerPreset: 'magpie',
        apiBaseUrl: PROVIDER_PRESETS.magpie.apiBaseUrl,
        apiKey: 'magpie',
        useCompanionProxy: true,
        companionUrl: 'http://127.0.0.1:8787/',
      }),
    );
    expect(proxiedModels).toEqual(['openai/gpt-4o']);
    expect(proxyFetch.mock.calls[0][0]).toBe('http://127.0.0.1:8787/api/llm/models');
  });
});

describe('heuristic resume parser and JD bookmarklet extractor', () => {
  it('parses a Chinese resume offline into profile, skills, education, work, and projects', () => {
    const sample = `
张明 | NLP / 大模型算法工程师 | 3年经验
上海 | 13900001111 | zhangming@example.com

## 个人总结
专注中文语义检索与 RAG 工程落地，熟悉混合检索与评测体系。

## 专业技能
- 语言与框架：Python、PyTorch、FastAPI
- 检索与模型：BM25、Qdrant、BGE、LightGBM

## 教育背景
2018.09 - 2021.06 | 南京大学 | 计算机技术 | 硕士

## 工作经历
2021.07 - 至今 | 星河科技 | 算法工程师
负责客服知识库问答与意图识别系统迭代。

## 项目经历
1. 企业文档混合检索问答平台 | 算法负责人 | 2023.04 - 至今
- 搭建 BM25 + 向量双路召回与 Cross-Encoder 精排链路
- 构建 200 条黄金评测集并将 Recall@5 提升 14%

2. 商品标题实体抽取与归一化 | NLP 工程师 | 2021.09 - 2023.02
- 基于 MacBERT 序列标注完成 18 类属性抽取，ONNX 量化后 P99 耗时 22ms
`;

    const { resume, projects } = parseResumeHeuristically(sample);
    expect(resume.profile.name).toBe('张明');
    expect(resume.profile.yearsOfExperience).toContain('3年');
    expect(resume.profile.summary).toContain('语义检索');
    expect(resume.skills).toEqual(expect.arrayContaining(['Python', 'PyTorch', 'BM25', 'LightGBM']));
    expect(resume.education).toHaveLength(1);
    expect(resume.education[0].school).toContain('南京大学');
    expect(resume.workExperiences).toHaveLength(1);
    expect(resume.workExperiences[0].company).toBe('星河科技');
    expect(projects).toHaveLength(2);
    expect(projects[0].name).toBe('企业文档混合检索问答平台');
    expect(projects[0].period).toContain('2023.04');
    expect(projects[1].name).toBe('商品标题实体抽取与归一化');
  });

  it('detects job platforms and parses bookmarklet JSON payload cleanly', () => {
    expect(detectPlatformFromUrl('https://www.zhipin.com/job_detail/abc.html')).toBe('boss');
    expect(detectPlatformFromUrl('https://sou.zhaopin.com/jobs/123')).toBe('zhilian');
    expect(detectPlatformFromUrl('https://jobs.51job.com/shanghai/1.html')).toBe('51job');
    expect(detectPlatformFromUrl('https://www.lagou.com/wn/jobs/1.html')).toBe('lagou');
    expect(detectPlatformFromUrl('https://www.liepin.com/job/1.shtml')).toBe('liepin');
    expect(detectPlatformFromUrl('https://careers.example.com/ai')).toBe('other');

    const code = buildJdBookmarkletCode();
    expect(code.startsWith('javascript:(function(){')).toBe(true);
    expect(code).toContain('__cv_agent_jd');

    const payload = JSON.stringify({
      __cv_agent_jd: true,
      platform: 'boss',
      sourceUrl: 'https://www.zhipin.com/job_detail/xyz.html',
      title: 'Agent 研发工程师',
      company: '某 AI 公司',
      salary: '40k-60k',
      location: '北京',
      rawText: '负责企业级多工具调用 Agent 编排与轨迹评测。',
    });

    const parsed = parseBookmarkletPayload(payload);
    expect(parsed).toMatchObject({
      platform: 'boss',
      source: 'bookmarklet',
      title: 'Agent 研发工程师',
      company: '某 AI 公司',
      salary: '40k-60k',
    });

    expect(parseBookmarkletPayload('普通手动粘贴的职位描述文本')).toBeNull();
  });
});

describe('deep project expansion, depth rubric, deepen and condense workflows', () => {
  const sampleJd = {
    id: 'jd_agent_rag',
    title: 'AI Agent / RAG 开发工程师',
    company: '示例科技',
    salary: '',
    location: '',
    platform: 'other' as const,
    source: 'manual' as const,
    sourceUrl: '',
    rawText:
      '熟悉主流 AI Agent 生态工具与框架，如 RAGFlow、Eino、AgentScope、LangChain、LlamaIndex、Dify，具备深度优化能力；掌握文档切片、向量化、检索权重调优与重排优化；有 PEFT、LoRA、RL 微调经验加分。',
    mustHaveSkills: ['Python', 'RAG', 'Agent 编排'],
    niceToHaveSkills: ['PEFT / LoRA'],
    domainKeywords: ['企业知识库', '重排优化'],
    responsibilities: ['负责企业文档知识库与多工具 Agent 架构落地'],
    suggestedTrack: 'agent' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const sampleProject = {
    id: 'p_concise',
    name: '售后工单排障 Agent',
    companyOrContext: '',
    period: '',
    role: '',
    source: 'added_by_name' as const,
    userHint: '',
    originalText: '',
    decision: 'keep' as const,
    audit: null,
    optimizedDraft: null,
    realismFindings: [],
    interviewQAs: [],
  };

  it('extracts JD frameworks and selects matching depth modules from raw JD requirements', () => {
    const frameworks = detectMentionedFrameworks(sampleJd);
    expect(frameworks).toEqual(
      expect.arrayContaining(['LangChain', 'LlamaIndex', 'RAGFlow', 'Dify', 'Eino', 'AgentScope', 'PEFT/LoRA', 'RL/DPO']),
    );

    const guidance = selectRelevantDepthGuidance('agent', sampleJd, sampleProject);
    expect(guidance.modules.map((m) => m.id)).toEqual([
      'rag_pipeline',
      'agent_framework_internals',
      'llm_finetuning',
    ]);
    expect(guidance.promptBlock).toContain('Markdown AST');
    expect(guidance.promptBlock).toContain('Dynamic Tool Binding');
    expect(guidance.promptBlock).toContain('vLLM');
  });

  it('defaults expandProjectWithLlm to standard depth mode, injects JD rawText + rubric, and respects concise mode caps', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    background: '面向售后工单排障场景，在只读权限约束下负责 LangGraph 编排与 RAG 检索底座。',
                    architecture:
                      '基于 LangGraph 定制 TypedDict State + Checkpointer 持久化并做前置意图路由动态绑定工具（Dynamic Tool Binding）；知识库采用 Markdown AST 标题切分 + 父子索引，BGE-M3 与 BM25 双路召回后以动态 α 加权 RRF 融合，经 bge-reranker-v2-m3 精排 Top-5，较全量直连基线压降延迟与 Token 成本。',
                    challenges: [
                      '跨页表格切分断层：引入版面解析与父子块回溯，Recall@5 较纯向量基线提升 [待核实]。',
                      '工具参数幻觉引发重复重试：将 Pydantic 字段校验错误回注模型限次自纠，并设 3s 超时降级只读检索。',
                      '长工具日志撑爆上下文：对 Observation 做结构化摘要截断，降低多轮 Token 膨胀。',
                      '第四条应被深度版截断。',
                    ],
                    outcomes: [
                      '覆盖 3 条核心业务线，工单首次排查耗时较基线缩短 [待核实]。',
                      '离线评测 Recall@5 提升 [待核实]，工具参数一次通过率提升至 [待核实]。',
                      '第三条冗余成果应被截断。',
                    ],
                    techStack: ['Python', 'LangGraph', 'FastAPI', 'Qdrant', 'BGE-M3', 'bge-reranker-v2-m3', 'Redis', 'vLLM', 'Extra9'],
                    metricsToVerify: ['核对 Recall@5 提升幅度与工单耗时变化'],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    background: '面向售后工单排障场景，负责混合检索与受控工具调用编排。',
                    architecture:
                      '采用轻量路由 + BM25/BGE-M3 双路 RRF 融合 + LangGraph State 状态机，替代纯 ReAct 循环以压降延迟和 Token 成本。',
                    challenges: [
                      '跨页表格切分断层：引入版面解析与父子索引，Recall@5 较基线提升 [待核实]。',
                      '工具调用超时死循环：将 Pydantic 校验错误回注模型自纠并设 3s 超时降级只读检索。',
                      '第三条冗余难点应被精炼版截断。',
                    ],
                    outcomes: [
                      '覆盖 3 条业务线，工单首排耗时较基线缩短 [待核实]。',
                      '离线评测 Recall@5 提升 [待核实]。',
                      '第三条冗余成果应被截断。',
                    ],
                    techStack: ['Python', 'FastAPI', 'Qdrant', 'BM25', 'BGE-M3', 'LangGraph', 'ExtraTag'],
                    metricsToVerify: ['核对 Recall@5 与工单耗时变化'],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const standardDraft = await expandProjectWithLlm(makeSettings(), {
      project: sampleProject,
      track: 'agent',
      resume: null,
      jd: sampleJd,
    });

    const standardBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(standardBody.messages[0].content).toContain('320-440');
    expect(standardBody.messages[0].content).toContain('RAGFlow');
    expect(standardBody.messages[0].content).toContain('Eino');
    expect(standardBody.messages[1].content).toContain('JD 原文要求摘录');
    expect(standardBody.messages[1].content).toContain('AgentScope');
    expect(standardDraft.challenges).toHaveLength(3);
    expect(standardDraft.outcomes).toHaveLength(2);
    expect(standardDraft.techStack).toHaveLength(8);
    expect(computeRealismScore(lintProjectDraft(standardDraft))).toBe(100);

    const conciseDraft = await expandProjectWithLlm(makeSettings(), {
      project: sampleProject,
      track: 'agent',
      resume: null,
      jd: null,
      conciseness: 'concise',
    });

    const conciseBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(conciseBody.messages[0].content).toContain('210-290');
    expect(conciseDraft.challenges).toHaveLength(2);
    expect(conciseDraft.outcomes).toHaveLength(2);
    expect(conciseDraft.techStack).toHaveLength(6);
    expect(countDraftCharacters(conciseDraft)).toBeLessThan(310);
    expect(computeRealismScore(lintProjectDraft(conciseDraft))).toBe(100);
  });

  it('deepens a shallow draft via deepenProjectDraftWithLlm into a mechanism-rich draft', async () => {
    const shallowDraft = {
      background: '面向运维告警噪声高的场景，个人负责诊断链路、RAG知识库与微调。',
      architecture: '采用显式状态机编排，混合检索及重排运维手册，改用 LoRA 小模型降延迟与成本。',
      challenges: [
        '手册多版本造成错检，采用关键词与向量混合检索及重排并拒答。',
        '工具参数幻觉引发重试，通过 Schema 校验、幂等键、限时重试兜底。',
      ],
      outcomes: ['按告警类型统计任务完成率与平均定位时长 [待核实]'],
      techStack: ['Python', 'RAG', '向量数据库'],
      metricsToVerify: ['任务完成率'],
    };

    expect(computeRealismScore(lintProjectDraft(shallowDraft))).toBeLessThanOrEqual(70);

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  background: '面向多集群运维告警噪声高的场景，在只读约束下负责 LangGraph 诊断编排与 RAG 检索底座。',
                  architecture:
                    '基于 LangGraph 定制 TypedDict State + Checkpointer 持久化与 interrupt_before 高危断点审批；手册按 Markdown AST 标题树切分并建父子索引，BGE-M3 + BM25 经动态 α 加权 RRF 融合与 bge-reranker-v2-m3 精排 Top-5，小模型 LoRA（注入 q/v_proj，vLLM 推理）分流简单分类以压降 Token 成本与延迟。',
                  challenges: [
                    '多版本手册错检：在 Qdrant 层前置 Payload 版本过滤并回溯父块上下文，设 Cross-Encoder 分数阈值截断拒答。',
                    '工具参数幻觉：按意图动态裁剪工具集（Dynamic Tool Binding），把 Pydantic 字段校验错误回注模型限次自纠。',
                  ],
                  outcomes: [
                    '离线评测 Recall@5 较纯向量基线提升 [待核实]，跨版本错检率下降 [待核实]。',
                    '单告警 Token 成本较全量直连大模型基线下降 [待核实]，P95 延迟压降至 [待核实]。',
                  ],
                  techStack: ['Python', 'LangGraph', 'Qdrant', 'BGE-M3', 'bge-reranker-v2-m3', 'vLLM', 'Redis'],
                  metricsToVerify: ['Recall@5 提升幅度与单告警 Token 降幅口径'],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchMock;

    const deepened = await deepenProjectDraftWithLlm(makeSettings(), {
      project: sampleProject,
      track: 'agent',
      resume: null,
      jd: sampleJd,
      draft: shallowDraft,
    });

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(sentBody.messages[0].content).toContain('底层原理与框架深度重构');
    expect(sentBody.messages[1].content).toContain('向量数据库');
    expect(computeRealismScore(lintProjectDraft(deepened))).toBe(100);
  });

  it('condenses an existing verbose draft via condenseProjectDraftWithLlm', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  background: '负责企业合同要素抽取与合规校验服务落地。',
                  architecture: '采用 BERT+BiLSTM+CRF 抽取叠加规则库校验，相对纯大模型方案降低 P99 延迟与调用成本。',
                  challenges: [
                    '200+ 合同模板长文本截断：按段落滑窗分块并合并跨段实体边界。',
                    '标注冷启动成本高：正则粗标结合人工复核构建训练集。',
                  ],
                  outcomes: ['1000 份测试集准确率超 90%，平均响应 60s 内。'],
                  techStack: ['Python', 'BERT', 'BiLSTM-CRF', 'Docker'],
                  metricsToVerify: [],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchMock;

    const verboseDraft = {
      background: '这是一个非常非常长的项目背景说明，包含大量铺垫与上下文介绍，用于测试一键精简功能是否正常工作。'.repeat(3),
      architecture: '采用了非常冗长的架构说明并反复重复各种模块细节。'.repeat(4),
      challenges: ['难点1很长很长', '难点2很长很长', '难点3很长很长'],
      outcomes: ['成果1 [待核实: 这里写了一大段很长的核实说明塞在正文里]'],
      techStack: ['Python', 'BERT', 'BiLSTM-CRF', 'Docker'],
      metricsToVerify: ['核对准确率'],
    };

    const condensed = await condenseProjectDraftWithLlm(makeSettings(), {
      project: {
        id: 'p_nlp',
        name: '智能合同审批',
        companyOrContext: '',
        period: '',
        role: '',
        source: 'original',
        userHint: '',
        originalText: '',
        decision: 'keep',
        audit: null,
        optimizedDraft: verboseDraft,
        realismFindings: [],
        interviewQAs: [],
      },
      track: 'nlp',
      draft: verboseDraft,
    });

    expect(countDraftCharacters(condensed)).toBeLessThan(countDraftCharacters(verboseDraft));
    expect(condensed.challenges).toHaveLength(2);
    expect(condensed.outcomes).toHaveLength(1);
    expect(computeRealismScore(lintProjectDraft(condensed))).toBe(100);
  });

  it('streams OpenAI SSE chunks incrementally and falls back cleanly on JSON responses', async () => {
    const encoder = new TextEncoder();
    const sseStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"### 核心"}}]}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"原理\\n- 第一点"}}]}\n\ndata: [DONE]\n\n'),
        );
        controller.close();
      },
    });

    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(sseStream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      }),
    );

    const deltas: string[] = [];
    const finalText = await chatCompletionStream(
      makeSettings(),
      [{ role: 'user', content: '讲一下原理' }],
      {
        onDelta: (delta) => deltas.push(delta),
      },
    );

    expect(deltas).toEqual(['### 核心', '原理\n- 第一点']);
    expect(finalText).toBe('### 核心原理\n- 第一点');

    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '**加粗回答**' } }],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const fallbackDeltas: string[] = [];
    const fallbackText = await chatCompletionStream(
      makeSettings(),
      [{ role: 'user', content: 'test' }],
      { onDelta: (d) => fallbackDeltas.push(d) },
    );
    expect(fallbackText).toBe('**加粗回答**');
    expect(fallbackDeltas).toEqual(['**加粗回答**']);
  });

  it('grounds overall coaching in the tailored resume and retained projects only', async () => {
    const state = createDemoState();
    state.projects.push({ ...state.projects[2], id: 'removed', name: '已排除经历', decision: 'drop' });
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: { content: '练习' } }],
    }));
    globalThis.fetch = mock;
    await askInterviewCoachWithLlm(makeSettings(), {
      project: null, projects: state.projects, tailoredDiff: state.tailoredDiff,
      resume: state.originalResume, mode: 'explain', track: state.targetTrack,
      userMessage: '帮我做自我介绍', history: [], jd: null,
    });
    const prompt = JSON.parse(String(mock.mock.calls[0][1]?.body)).messages[0].content;
    expect(prompt).toContain(state.tailoredDiff!.updatedSummary);
    expect(prompt).toContain(state.tailoredDiff!.updatedSkills.join('、'));
    expect(prompt).toContain(state.projects[0].optimizedDraft!.background);
    expect(prompt).toContain(state.projects[1].originalText);
    expect(prompt).toContain(state.originalResume!.education[0].school);
    expect(prompt).not.toContain(state.originalResume!.profile.summary);
    expect(prompt).not.toContain(state.originalResume!.profile.contact);
    expect(prompt).not.toContain(state.projects[2].name);
    expect(prompt).not.toContain('已排除经历');
  });

  it('deduplicates interview questions and rejects an empty replacement bank', async () => {
    const response = (qas: unknown[]) => Response.json({
      choices: [{ message: { content: JSON.stringify({ qas }) } }],
    });
    const qa = { question: '如何评估召回？', spokenAnswer: '先确定基线。' };
    globalThis.fetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response([{}, qa, { ...qa, question: '如何 评估召回？' }]))
      .mockResolvedValueOnce(response([{}, { question: '缺少示范' }]));
    const params = { project: createDemoState().projects[0], track: 'agent' as const, jd: null };
    expect(await generateInterviewQAsWithLlm(makeSettings(), params)).toHaveLength(1);
    await expect(generateInterviewQAsWithLlm(makeSettings(), params)).rejects.toThrow('原题库已保留');
  });

  it('injects framework depth guidance into interview QA generation, streaming coach, and summary tailoring', async () => {
    const deepenedProject = {
      ...sampleProject,
      optimizedDraft: {
        background: '负责运维诊断 Agent 与知识库检索链路落地。',
        architecture:
          '基于 LangGraph State + Checkpointer 编排，采用 BGE-M3 + BM25 动态 α 加权 RRF 融合，并用 vLLM 挂载 LoRA 小模型分流简单意图。',
        challenges: ['跨版本手册错检：引入 Qdrant Payload 前置过滤与父子块回溯。'],
        outcomes: ['Recall@5 较纯向量基线提升 [待核实]。'],
        techStack: ['Python', 'LangGraph', 'Qdrant', 'BGE-M3', 'vLLM'],
        metricsToVerify: ['核对 Recall@5 提升幅度'],
      },
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    qas: [
                      {
                        category: 'algorithm_internals',
                        question: 'LangGraph Checkpointer 状态恢复和 RRF 动态权重是如何联动的？',
                        interviewerIntent: '考察框架底层机制与检索融合调权理解',
                        answerFramework: '结论 -> State 结构 -> RRF 权重策略',
                        spokenAnswer: '我们把检索中间态保存在 TypedDict State 中……',
                        followUpQuestions: ['如果某个节点中途超时怎么幂等恢复？'],
                        redFlags: ['只背 API 名字讲不出状态序列化边界'],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '### LangGraph Checkpointer 原理' } }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    updatedSummary: '专注 Agent 编排与 RAG 检索底层优化。',
                    updatedSkills: ['Python', 'LangGraph', 'Qdrant', 'BGE-M3', 'vLLM'],
                    changeNotes: ['替换为具体落地组件并按 JD 相关度排序'],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const qas = await generateInterviewQAsWithLlm(makeSettings(), {
      project: deepenedProject,
      track: 'agent',
      jd: sampleJd,
    });
    expect(qas).toHaveLength(1);
    const qaSystemPrompt = (
      JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(qaSystemPrompt).toContain('LangGraph');
    expect(qaSystemPrompt).toContain('Dynamic Tool Binding');

    const coachReply = await askInterviewCoachWithLlm(makeSettings(), {
      project: deepenedProject,
      track: 'agent',
      resume: null,
      jd: sampleJd,
      mode: 'explain',
      history: [],
      userMessage: '讲透 Checkpointer 和 RRF 权重调优',
    });
    expect(coachReply).toContain('Checkpointer');
    const coachSystemPrompt = (
      JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(coachSystemPrompt).toContain('Markdown AST');
    expect(coachSystemPrompt).toContain('vLLM');

    const diff = await tailorSummaryAndSkillsWithLlm(makeSettings(), {
      resume: {
        profile: { name: '示例', contact: '', targetTitle: '', yearsOfExperience: '', summary: '旧摘要' },
        education: [],
        skills: ['Python', '向量数据库'],
        workExperiences: [],
        extraNotes: '',
        rawText: '',
      },
      keptProjects: [deepenedProject],
      track: 'agent',
      jd: sampleJd,
    });
    expect(diff.updatedSkills).toContain('LangGraph');
    const tailorSystemPrompt = (
      JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(tailorSystemPrompt).toContain('RAGFlow');
    expect(tailorSystemPrompt).toContain('具体组件与机制名');
  });
});

describe('framework official-docs knowledge base skills (RAGFlow anchored)', () => {
  const ragflowJd = {
    id: 'jd_ragflow',
    title: 'AI 应用开发工程师（RAGFlow / Agent）',
    company: '示例科技',
    salary: '',
    location: '',
    platform: 'other' as const,
    source: 'manual' as const,
    sourceUrl: '',
    rawText:
      '熟悉 RAGFlow 源码架构、DeepDoc 版面解析、混合检索与重排归一化、Eino 工作流编排。',
    mustHaveSkills: ['Python', 'Go', 'RAGFlow'],
    niceToHaveSkills: ['Eino'],
    domainKeywords: ['知识库', '重排'],
    responsibilities: ['负责企业文档知识库检索与 Agentic RAG 优化'],
    suggestedTrack: 'agent' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const unrelatedMlJd = {
    ...ragflowJd,
    id: 'jd_ml',
    title: '推荐风控算法工程师',
    rawText: '负责 LightGBM、XGBoost 特征工程与反欺诈建模，不涉及 RAG。',
    mustHaveSkills: ['LightGBM', 'Spark', 'SQL'],
    niceToHaveSkills: ['Flink'],
    domainKeywords: ['风控建模'],
    responsibilities: ['负责信贷风控模型迭代'],
    suggestedTrack: 'ml_dm' as const,
  };

  it('auto-matches RAGFlow topics by keyword specificity, avoids polluting unrelated projects, and honors pin/disable flags', () => {
    const mlResult = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: [],
      disabledSkillIds: [],
      jd: unrelatedMlJd,
      queryText: '信用卡反欺诈 LightGBM 样本不均衡',
    });
    expect(mlResult.matches).toHaveLength(0);
    expect(mlResult.promptBlock).toBe('');

    const rerankResult = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: [],
      disabledSkillIds: [],
      jd: ragflowJd,
      queryText: '混合检索 重排 rerank 归一化 词权 同义词 权重',
    });
    expect(rerankResult.matches).toHaveLength(1);
    expect(rerankResult.matches[0].reason).toBe('auto_matched');
    expect(rerankResult.matches[0].topics[0].id).toBe('ragflow_hybrid_retrieval_engine');
    expect(rerankResult.promptBlock).toContain('30×');
    expect(rerankResult.promptBlock).toContain('0.7 \\cdot S_{\\text{term}}');

    const einoResult = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: ['ragflow'],
      disabledSkillIds: [],
      jd: unrelatedMlJd,
      queryText: 'Eino Agentic RAG 证据判定 熔断 checkpoint interrupt',
    });
    expect(einoResult.matches).toHaveLength(1);
    expect(einoResult.matches[0].reason).toBe('pinned');
    expect(einoResult.matches[0].topics[0].id).toBe('ragflow_agentic_workflow_canvas');
    expect(einoResult.promptBlock).toContain('CloudWeGo Eino');
    expect(einoResult.promptBlock).toContain('步骤级');

    const disabledResult = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: ['ragflow'],
      disabledSkillIds: ['ragflow'],
      jd: ragflowJd,
    });
    expect(disabledResult.matches).toHaveLength(0);

    const merged = mergeFrameworkSkills([
      {
        id: 'ragflow',
        name: 'RAGFlow',
        aliases: ['ragflow-custom'],
        docsHomeUrl: 'https://ragflow.io/docs',
        repoUrl: 'https://github.com/infiniflow/ragflow',
        versionNote: 'custom',
        description: 'custom extension',
        source: 'custom',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'custom_topic_1',
            title: '自定义扩展主题',
            keywords: ['custom_hook'],
            sourceUrl: 'https://ragflow.io/docs/custom',
            internalsSummary: '扩展自定义逻辑。',
            codeOrConfigAnchors: ['自定义扩展钩子'],
            resumeAngles: ['扩展自定义钩子'],
            interviewProbes: ['如何保证扩展兼容性？'],
          },
        ],
      },
    ]);
    const ragflowMerged = merged.find((s) => s.id === 'ragflow');
    expect(ragflowMerged?.topics.length).toBe(BUILTIN_FRAMEWORK_SKILLS[0].topics.length + 1);
    expect(ragflowMerged?.aliases).toContain('ragflow-custom');
  });

  it('normalizes GitHub blob URLs for direct zero-proxy fetch and falls back to companion /api/docs/fetch for HTML docs', async () => {
    expect(
      normalizeOfficialDocUrl(
        'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
      ),
    ).toBe('https://raw.githubusercontent.com/infiniflow/ragflow/main/internal/service/nlp/reranker.go');

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('package nlp\n// NormalizeRerankScores clamps < 1e-3 to 0\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            url: 'https://ragflow.io/docs/hybrid_search',
            resolved_url: 'https://ragflow.io/docs/hybrid_search',
            title: 'Hybrid Search | RAGFlow',
            content: 'Hybrid retrieval combines weighted keyword similarity and dense vectors.',
            content_type: 'text/html',
            truncated: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    globalThis.fetch = fetchMock;

    const ghDoc = await fetchOfficialDocContent(
      'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
      makeSettings(),
    );
    expect(ghDoc.via).toBe('direct');
    expect(ghDoc.resolvedUrl).toBe(
      'https://raw.githubusercontent.com/infiniflow/ragflow/main/internal/service/nlp/reranker.go',
    );
    expect(ghDoc.content).toContain('NormalizeRerankScores');

    const htmlDoc = await fetchOfficialDocContent(
      'https://ragflow.io/docs/hybrid_search',
      makeSettings({ companionUrl: 'http://127.0.0.1:8787' }),
    );
    expect(htmlDoc.via).toBe('companion');
    expect(htmlDoc.title).toBe('Hybrid Search | RAGFlow');
    expect(fetchMock.mock.calls[1][0]).toBe('http://127.0.0.1:8787/api/docs/fetch');
  });

  it('distills official doc / source content into de-codified design logic & formulas and injects RAGFlow principles into project expansion & coach prompts', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    title: 'RAGFlow 词权计算与双层重排归一化',
                    keywords: ['词权', '重排', '归一化', '混合检索'],
                    internalsSummary:
                      '#### 核心痛点与设计目标\n统一 BM25 与向量余弦量纲。\n\n$$\nS = 0.7 \\cdot S_{\\text{term}} + 0.3 \\cdot S_{\\text{vec}}\n$$',
                    codeOrConfigAnchors: ['IDF×NER×POS 三因子词权', '跨厂商 Rerank 三分支归一化'],
                    resumeAngles: ['基于 RAGFlow 混合检索与双层重排优化召回精度'],
                    interviewProbes: ['为什么精排必须传入自然语序原文？'],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    background: '基于 RAGFlow 建设企业多模态文档知识库与检索链路。',
                    architecture:
                      '采用 DeepDoc ONNX（YOLOv10 + TSR）解析复杂表格并配合 Title Chunker 层级路径注入，检索层基于 RAGFlow 多字段加权与双层重排归一化替代纯向量方案以兼顾召回与延迟。',
                    challenges: [
                      '跨页扫描件表格与合并单元格切分错位：接入 DeepDoc TSR 识别行列跨度并结合父子块索引，Recall@5 较纯向量基线提升 [待核实]。',
                    ],
                    outcomes: ['上线后知识库召回命中率较基线提升 [待核实]，P95 检索延迟控制在 [待核实]。'],
                    techStack: ['Go', 'Python', 'RAGFlow', 'DeepDoc', 'ONNX Runtime', 'Infinity'],
                    metricsToVerify: ['Recall@5 与 P95 检索延迟实测值'],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '### RAGFlow 双层重排与归一化机制' } }],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const topic = await distillFrameworkDocToTopicWithLlm(makeSettings(), {
      frameworkName: 'RAGFlow',
      sourceUrl: 'https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go',
      rawContent: 'func NormalizeRerankScores(scores []float64) { ... }',
    });
    expect(topic.title).toContain('RAGFlow');
    expect(topic.codeOrConfigAnchors).toContain('跨厂商 Rerank 三分支归一化');
    const distillSysPrompt = (
      JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(distillSysPrompt).toContain('去代码化抽象原则');
    expect(distillSysPrompt).toContain('$$ ... $$');

    const skillContext = {
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: ['ragflow'],
      disabledSkillIds: [],
    };
    const ragflowProject = {
      id: 'p_ragflow',
      name: 'RAGFlow 企业知识库混合检索与重排优化',
      companyOrContext: '',
      period: '',
      role: '',
      source: 'added_by_name' as const,
      userHint: 'DeepDoc, 混合检索, 重排, 归一化, 权重, 同义词',
      originalText: '',
      decision: 'keep' as const,
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    const expanded = await expandProjectWithLlm(makeSettings(), {
      project: ragflowProject,
      track: 'agent',
      resume: null,
      jd: ragflowJd,
      skillContext,
    });
    expect(computeRealismScore(lintProjectDraft(expanded))).toBe(100);
    const expandSysPrompt = (
      JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(expandSysPrompt).toContain('已挂载的官方框架技术知识库');
    expect(expandSysPrompt).toContain('30×');
    expect(expandSysPrompt).toContain('跨厂商 Rerank 三分支归一化');

    await askInterviewCoachWithLlm(makeSettings(), {
      project: { ...ragflowProject, optimizedDraft: expanded },
      track: 'agent',
      resume: null,
      jd: ragflowJd,
      mode: 'explain',
      history: [],
      userMessage: '讲透 RAGFlow 里 Eino DAG 画布和步骤级证据判定熔断是怎么配合的',
      skillContext,
    });
    const coachSysPrompt = (
      JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
        messages: Array<{ content: string }>;
      }
    ).messages[0].content;
    expect(coachSysPrompt).toContain('已挂载的官方框架技术知识库');
    expect(coachSysPrompt).toContain('CloudWeGo Eino');
  });

  it('provides de-codified design-logic & KaTeX formula built-in skills (RAGFlow, WeKnora, DeerFlow 2.0) and merges legacy custom skills cleanly', () => {
    expect(DEERFLOW_BUILTIN_SKILL.topics).toHaveLength(8);
    expect(WEKNORA_BUILTIN_SKILL.topics).toHaveLength(7);
    expect(BUILTIN_FRAMEWORK_SKILLS.map((s) => s.id)).toEqual(['ragflow', 'weknora', 'deerflow']);

    // Enforce pure design-logic & formula report standard across all 23 built-in chapters:
    // - Structured headings & Markdown tables present
    // - ZERO fenced code blocks (```) and ZERO raw source file paths (.go / .py) in body or anchors
    for (const skill of BUILTIN_FRAMEWORK_SKILLS) {
      for (const topic of skill.topics) {
        expect(topic.internalsSummary).toContain('#### 核心痛点与设计目标');
        expect(topic.internalsSummary).toContain('| --- |');
        expect(topic.internalsSummary).not.toContain('```');
        expect(topic.internalsSummary).not.toMatch(/\.(?:go|py)\b/);
        for (const anchor of topic.codeOrConfigAnchors) {
          expect(anchor).not.toMatch(/\.(?:go|py)\b/);
        }
      }
    }

    const weknoraJd = {
      ...ragflowJd,
      id: 'jd_weknora',
      title: '企业知识库与 RAG 研发工程师（WeKnora / ParadeDB）',
      rawText:
        '熟悉 Tencent WeKnora、跨页表格表头保持、加权归一化 RRF、复合打分与 MMR 多样性重排、FAQ 排除问拦截。',
      mustHaveSkills: ['Go', 'Python', 'WeKnora'],
    };
    expect(detectMentionedFrameworks(weknoraJd)).toContain('WeKnora');

    const weknoraRrfMatch = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: [],
      disabledSkillIds: [],
      jd: weknoraJd,
      queryText: 'WeKnora 加权归一化 RRF BM25 去重 量纲',
    });
    expect(weknoraRrfMatch.matches.some((m) => m.skill.id === 'weknora')).toBe(true);
    const weknoraMatched = weknoraRrfMatch.matches.find((m) => m.skill.id === 'weknora')!;
    expect(weknoraMatched.topics[0].id).toBe('weknora_rrf_fusion_and_dedup');
    expect(weknoraRrfMatch.promptBlock).toContain('0.9905');
    expect(weknoraRrfMatch.promptBlock).toContain('S_{\\text{RRF}}(d)');

    const weknoraMmrMatch = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: ['weknora'],
      disabledSkillIds: [],
      jd: unrelatedMlJd,
      queryText: '复合打分 MMR Jaccard 阈值降级 多样性 重排',
    });
    expect(weknoraMmrMatch.matches[0].topics[0].id).toBe('weknora_rerank_composite_mmr');
    expect(weknoraMmrMatch.promptBlock).toContain('0.6 \\cdot S_{\\text{rerank}}');
    expect(weknoraMmrMatch.promptBlock).toContain('\\lambda = 0.7');

    const deerflowJd = {
      ...ragflowJd,
      id: 'jd_deerflow',
      title: 'Agent 平台架构工程师（DeerFlow / LangGraph）',
      rawText: '熟悉 DeerFlow 2.0 SuperAgent Harness、DeerMem 长期记忆、延迟工具加载与多 Agent Subagent 协作。',
      mustHaveSkills: ['Python', 'LangGraph', 'DeerFlow'],
    };
    expect(detectMentionedFrameworks(deerflowJd)).toContain('DeerFlow');

    const memoryMatch = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: [],
      disabledSkillIds: [],
      jd: deerflowJd,
      queryText: 'DeerMem FTS5 hybrid-v1 eviction debounce 长期记忆',
    });
    expect(memoryMatch.matches.some((m) => m.skill.id === 'deerflow')).toBe(true);
    const deerflowMatched = memoryMatch.matches.find((m) => m.skill.id === 'deerflow')!;
    expect(deerflowMatched.topics[0].id).toBe('deerflow_memory_deermem_backends');
    expect(memoryMatch.promptBlock).toContain('0.65 \\cdot C');
    expect(memoryMatch.promptBlock).toContain('(-\\text{BM25}) \\cdot D(t)');

    const subagentMatch = retrieveFrameworkSkillContext({
      skills: BUILTIN_FRAMEWORK_SKILLS,
      pinnedSkillIds: ['deerflow'],
      disabledSkillIds: [],
      jd: unrelatedMlJd,
      queryText: 'Subagent isolated snapshot turn_budget recursion_limit 多Agent协作',
    });
    expect(subagentMatch.matches[0].topics[0].id).toBe('deerflow_subagents_multi_agent');
    expect(subagentMatch.promptBlock).toContain('N_{\\text{nodes/turn}} = 2 + N_{\\text{active\\_hooks}}');
    expect(subagentMatch.promptBlock).toContain('snapshot');

    // Legacy user-created custom skill with hyphenated ID merges into built-in deerflow without duplicating sidebar entry
    const mergedLegacy = mergeFrameworkSkills([
      {
        id: 'deer_flow',
        name: 'deer-flow',
        source: 'custom',
        versionNote: 'legacy',
        docsHomeUrl: 'https://github.com/bytedance/deer-flow',
        repoUrl: 'https://github.com/bytedance/deer-flow',
        aliases: ['deer-flow'],
        description: 'legacy custom entry',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'legacy_overview_1',
            title: '旧版单篇概览',
            keywords: ['deerflow'],
            sourceUrl: 'https://github.com/bytedance/deer-flow',
            internalsSummary: '旧版单篇总结',
            codeOrConfigAnchors: [],
            resumeAngles: [],
            interviewProbes: [],
          },
        ],
      },
      {
        id: 'weknora',
        name: 'WeKnora',
        source: 'custom',
        versionNote: 'user imported',
        docsHomeUrl: 'https://weknora.weixin.qq.com/',
        repoUrl: 'https://github.com/Tencent/WeKnora',
        aliases: ['weknora'],
        description: 'user custom weknora',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'user_custom_weknora_1',
            title: '用户先前抓取的卡片',
            keywords: ['weknora'],
            sourceUrl: 'https://weknora.weixin.qq.com/docs/',
            internalsSummary: '旧版用户提炼',
            codeOrConfigAnchors: [],
            resumeAngles: [],
            interviewProbes: [],
          },
        ],
      },
    ]);
    expect(mergedLegacy.filter((s) => s.id.includes('deer'))).toHaveLength(1);
    expect(mergedLegacy.find((s) => s.id === 'deerflow')?.topics).toHaveLength(9);
    expect(mergedLegacy.filter((s) => s.id === 'weknora')).toHaveLength(1);
    expect(mergedLegacy.find((s) => s.id === 'weknora')?.topics).toHaveLength(8);
  });

  it('discovers balanced multi-dimension files from a GitHub repo and distills multiple subsystem topics in one pass', async () => {
    expect(parseGithubRepoUrl('https://github.com/bytedance/deer-flow')).toEqual({
      owner: 'bytedance',
      repo: 'deer-flow',
    });
    expect(parseGithubRepoUrl('https://github.com/bytedance/deer-flow/tree/main/docs')).toEqual({
      owner: 'bytedance',
      repo: 'deer-flow',
      branch: 'main',
      subpath: 'docs',
    });
    expect(
      parseGithubRepoUrl('https://github.com/bytedance/deer-flow/blob/main/README.md'),
    ).toBeNull();

    const selected = scoreAndSelectRepoFiles(
      [
        'README.md',
        'README_zh.md',
        'LICENSE',
        'docs/ARCHITECTURE.md',
        'docs/guide/context.md',
        'docs/guide/memory.md',
        'docs/guide/skills-and-tools.md',
        'docs/guide/mcp.md',
        'docs/guide/subagents.md',
        'docs/guide/sandbox.md',
        'backend/tests/test_memory.py',
        'backend/packages/harness/deerflow/subagents/turn_budget.py',
      ],
      'bytedance',
      'deer-flow',
      'main',
    );
    const categories = new Set(selected.map((f) => f.category));
    expect(categories.has('architecture')).toBe(true);
    expect(categories.has('context')).toBe(true);
    expect(categories.has('memory')).toBe(true);
    expect(categories.has('tools_mcp')).toBe(true);
    expect(categories.has('multi_agent')).toBe(true);
    expect(categories.has('sandbox_security')).toBe(true);
    expect(selected.some((f) => f.path.includes('test_memory.py'))).toBe(false);
    expect(selected.some((f) => f.path === 'README_zh.md')).toBe(false);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ default_branch: 'main', description: 'SuperAgent harness' }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            tree: [
              { path: 'docs/ARCHITECTURE.md', type: 'blob' },
              { path: 'docs/guide/context.md', type: 'blob' },
              { path: 'docs/guide/memory.md', type: 'blob' },
              { path: 'docs/guide/subagents.md', type: 'blob' },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('# Architecture\nMiddleware onion chain', { status: 200 }))
      .mockResolvedValueOnce(new Response('# Context\nCompaction 64 chunks', { status: 200 }))
      .mockResolvedValueOnce(new Response('# Memory\nDeerMem FTS5 hybrid-v1', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    topics: [
                      {
                        title: '上下文压缩与工具外置机制',
                        sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/context.md',
                        keywords: ['context', 'compaction'],
                        internalsSummary: '1) 分块压缩单轮上限 64 chunks；2) 大输出落盘。',
                        codeOrConfigAnchors: ['summarization_middleware.py'],
                        resumeAngles: ['落地长程 Agent 分层上下文治理'],
                        interviewProbes: ['分块压缩如何避免损坏当前用户请求？'],
                      },
                      {
                        title: 'DeerMem 长期记忆与淘汰机制',
                        sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/memory.md',
                        keywords: ['memory', 'deermem', 'fts5'],
                        internalsSummary: '1) SQLite FTS5 BM25×衰减排序；2) Hybrid-v1 65/25/10 淘汰。',
                        codeOrConfigAnchors: ['eviction.py', 'retrieval.py'],
                        resumeAngles: ['设计可淘汰防污染的长期记忆子系统'],
                        interviewProbes: ['为什么需要 10% correction 尾部保护槽？'],
                      },
                      {
                        title: '多 Agent Subagent 编排机制',
                        sourceUrl: 'https://github.com/bytedance/deer-flow/blob/main/docs/guide/subagents.md',
                        keywords: ['subagent', 'turn_budget'],
                        internalsSummary: '1) isolated/snapshot 上下文模式；2) 动态换算 recursion_limit。',
                        codeOrConfigAnchors: ['turn_budget.py', 'executor.py'],
                        resumeAngles: ['建设并发受控的多智能体委派框架'],
                        interviewProbes: ['中间件层数如何影响 LangGraph recursion_limit？'],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const repo = await discoverGithubRepoDocs('https://github.com/bytedance/deer-flow');
    expect(repo.branch).toBe('main');
    expect(repo.files.length).toBeGreaterThanOrEqual(4);

    const bundle = await fetchGithubRepoBundle(
      repo,
      ['docs/ARCHITECTURE.md', 'docs/guide/context.md', 'docs/guide/memory.md'],
      18000,
    );
    expect(bundle.fetchedFiles).toHaveLength(3);
    expect(bundle.content).toContain('=== FILE: docs/guide/context.md');
    expect(bundle.content).toContain('DeerMem FTS5 hybrid-v1');

    const topics = await distillFrameworkDocToTopicsWithLlm(makeSettings(), {
      frameworkName: 'DeerFlow',
      sourceUrl: bundle.repoUrl,
      rawContent: bundle.content,
      targetDimensions: ['上下文工程与压缩', '长期记忆与检索引擎', '多 Agent 协作与子智能体'],
      maxTopics: 6,
    });
    expect(topics).toHaveLength(3);
    expect(topics[0].sourceUrl).toContain('docs/guide/context.md');
    expect(topics[1].codeOrConfigAnchors).toContain('eviction.py');
    expect(topics[2].title).toContain('Subagent');
  });

  it('discovers multi-page official docs websites via companion /api/docs/discover and batches content via /api/docs/fetch-batch', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            url: 'https://docs.example.com/',
            site_title: 'Example Docs',
            docs_entry_url: 'https://docs.example.com/docs/',
            github_repo_url: 'https://github.com/acme/example-ai',
            total_discovered: 24,
            pages: [
              {
                url: 'https://docs.example.com/docs/02-architecture/01-overview',
                path: '/docs/02-architecture/01-overview',
                title: '总体架构',
                category: 'architecture',
                score: 86,
              },
              {
                url: 'https://docs.example.com/docs/03-features/07-agent',
                path: '/docs/03-features/07-agent',
                title: 'Agent 引擎',
                category: 'multi_agent',
                score: 86,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            fetched_pages: [
              { url: 'https://docs.example.com/docs/02-architecture/01-overview', title: '总体架构', chars: 1200 },
              { url: 'https://docs.example.com/docs/03-features/07-agent', title: 'Agent 引擎', chars: 1400 },
            ],
            content: '=== PAGE: 总体架构 ===\nPipeline\n\n=== PAGE: Agent 引擎 ===\nReAct + MCP',
            truncated: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    globalThis.fetch = fetchMock;

    const settings = makeSettings({ companionUrl: 'http://127.0.0.1:8787' });
    const site = await discoverDocsSite('https://docs.example.com/', settings);
    expect(site.totalDiscovered).toBe(24);
    expect(site.githubRepoUrl).toBe('https://github.com/acme/example-ai');
    expect(site.pages[0].title).toBe('总体架构');
    expect(site.pages[1].category).toBe('multi_agent');

    const bundle = await fetchDocsSiteBundle(
      site.pages.map((p) => p.url),
      settings,
    );
    expect(bundle.fetchedPages).toHaveLength(2);
    expect(bundle.content).toContain('ReAct + MCP');

    await expect(discoverDocsSite('https://docs.example.com/', settings)).rejects.toThrow(
      /旧版代理脚本/,
    );
  });

  it('resolves GitHub Pages URLs zero-proxy and selects multi-chapter RL repos without 3-file truncation', async () => {
    expect(parseGithubPagesUrl('https://datawhalechina.github.io/agentic-rl-lab/')).toEqual({
      owner: 'datawhalechina',
      repo: 'agentic-rl-lab',
    });
    expect(
      parseGithubPagesUrl('https://datawhalechina.github.io/agentic-rl-lab/guide/grpo-dapo-gspo'),
    ).toEqual({
      owner: 'datawhalechina',
      repo: 'agentic-rl-lab',
    });
    expect(parseGithubPagesUrl('https://alice.github.io/')).toEqual({
      owner: 'alice',
      repo: 'alice.github.io',
    });
    expect(parseGithubPagesUrl('https://weknora.weixin.qq.com/')).toBeNull();

    const selected = scoreAndSelectRepoFiles(
      [
        'README.md',
        'docs/content/guide/grpo-dapo-gspo.md',
        'docs/content/guide/pytrio.md',
        'docs/translations/en/guide/grpo-dapo-gspo.md',
        'docs/content/en/guide/pytrio.md',
        'experiments/grpo/readme.md',
        'experiments/grpo/start.md',
        'experiments/grpo/grpo.run.md',
        'experiments/dapo/readme.md',
        'experiments/gspo/readme.md',
        'experiments/loss-functions/readme.md',
        'experiments/general-opd/readme.md',
        'experiments/search-r1/readme.md',
        'experiments/retool/readme.md',
      ],
      'datawhalechina',
      'agentic-rl-lab',
      'main',
    );
    const paths = selected.map((f) => f.path);
    expect(paths).toContain('docs/content/guide/grpo-dapo-gspo.md');
    expect(paths).toContain('experiments/grpo/readme.md');
    expect(paths).toContain('experiments/dapo/readme.md');
    expect(paths).toContain('experiments/gspo/readme.md');
    expect(paths).toContain('experiments/loss-functions/readme.md');
    expect(paths).toContain('experiments/general-opd/readme.md');
    expect(paths).toContain('experiments/search-r1/readme.md');
    expect(paths).toContain('experiments/retool/readme.md');
    // Must not truncate single-domain RL labs at 3 files
    expect(selected.filter((f) => f.category === 'rl_training').length).toBeGreaterThanOrEqual(8);
    // Must exclude English duplicates and runnable/start scratch docs
    expect(paths).not.toContain('docs/translations/en/guide/grpo-dapo-gspo.md');
    expect(paths).not.toContain('docs/content/en/guide/pytrio.md');
    expect(paths).not.toContain('experiments/grpo/start.md');
    expect(paths).not.toContain('experiments/grpo/grpo.run.md');

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ default_branch: 'main', description: 'Agentic RL Lab' }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            tree: [
              { path: 'docs/content/guide/grpo-dapo-gspo.md', type: 'blob' },
              { path: 'experiments/grpo/readme.md', type: 'blob' },
              { path: 'experiments/dapo/readme.md', type: 'blob' },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const repo = await discoverGithubRepoDocs('https://datawhalechina.github.io/agentic-rl-lab/');
    expect(repo.owner).toBe('datawhalechina');
    expect(repo.repo).toBe('agentic-rl-lab');
    expect(repo.branch).toBe('main');
    expect(repo.files.every((f) => f.category === 'rl_training')).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.github.com/repos/datawhalechina/agentic-rl-lab',
    );
  });

  it('repairs unescaped LaTeX backslashes in JSON and salvages complete RL chapters from truncated output', async () => {
    // Raw LLM output with single-escaped LaTeX commands (\frac, \sum, \theta, \text, \beta, \mathbb, \pi, \|, \left, \right, \nabla)
    const rawLatexJson = String.raw`{
  "topics": [
    {
      "title": "GRPO 组相对策略优化与无 Critic 优势估计",
      "keywords": ["GRPO", "RL", "优势估计"],
      "internalsSummary": "#### 核心公式\n$$\n\mathcal{J}_{\text{GRPO}}(\theta) = \frac{1}{G}\sum_{i=1}^G \min\left(r_i(\theta)\hat{A}_i, \text{clip}(r_i(\theta), 1-\epsilon, 1+\epsilon)\hat{A}_i\right) - \beta \mathbb{D}_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})\n$$\n#### 梯度方向\n$\nabla_\theta J$ 与 $\rho_i$ 保持稳定。\nnot affected newline",
      "codeOrConfigAnchors": ["无 Critic 组内归一化", "Clip 阈值 0.2"],
      "resumeAngles": ["基于 GRPO 省去 Critic 显存开销"],
      "interviewProbes": ["GRPO 为什么去掉了 Critic？"]
    }
  ]
}`;

    const repaired = repairJsonStringEscapes(rawLatexJson);
    const parsedDirect = JSON.parse(repaired) as { topics: Array<{ internalsSummary: string }> };
    const summary = parsedDirect.topics[0].internalsSummary;
    // Must preserve intact LaTeX backslashes without corrupting into \f, \t, \b, \r control characters
    expect(summary).toContain(String.raw`\frac{1}{G}\sum_{i=1}^G`);
    expect(summary).toContain(String.raw`\theta`);
    expect(summary).toContain(String.raw`\text{clip}`);
    expect(summary).toContain(String.raw`\beta \mathbb{D}`);
    expect(summary).toContain(String.raw`\pi_\theta \| \pi_{\text{ref}}`);
    expect(summary).toContain(String.raw`\right)`);
    expect(summary).toContain(String.raw`\nabla_\theta`);
    expect(summary).toContain(String.raw`\rho_i`);
    // Must keep genuine Markdown newlines intact
    expect(summary).toContain('#### 核心公式\n$$');
    expect(summary).toContain('\nnot affected newline');
    // Must not introduce ASCII control chars \f (0x0c), \b (0x08), or \r (0x0d)
    expect(/[\x08\x0c\x0d]/.test(summary)).toBe(false);

    // Truncated multi-chapter output cut off mid-chapter 3 after hitting max_tokens
    const truncatedRaw = String.raw`{
  "topics": [
    {
      "title": "GRPO 优势归一化",
      "keywords": ["GRPO"],
      "internalsSummary": "$$\hat{A}_i = \frac{r_i - \mu}{\sigma}$$"
    },
    {
      "title": "DAPO Clip-Higher 与动态采样",
      "keywords": ["DAPO"],
      "internalsSummary": "上界放宽到 $\epsilon_{\text{high}} = 0.28$ 防止熵坍缩。"
    },
    {
      "title": "GSPO 序列级重要性采样",
      "internalsSummary": "这里因为 max_tokens 突然截断了`;

    const salvaged = salvageTruncatedJsonObjects(truncatedRaw);
    expect(salvaged).toHaveLength(2);
    expect(salvaged[0].title).toBe('GRPO 优势归一化');
    expect(salvaged[1].title).toBe('DAPO Clip-Higher 与动态采样');

    // End-to-end distillFrameworkDocToTopicsWithLlm:
    // Call 1: rawLatexJson succeeds on FIRST try without a repair retry;
    // Call 2: truncatedRaw salvages 2 complete topics without throwing;
    // Call 3: alternative container shape { chapters: [{ name, summary }] } works cleanly.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: rawLatexJson } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: truncatedRaw } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    chapters: [
                      {
                        name: 'OPSD 自蒸馏机制',
                        summary: '固定 step-0 Teacher 在 Student 自采样轨迹上计算 KL 信号。',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const topics1 = await distillFrameworkDocToTopicsWithLlm(makeSettings(), {
      frameworkName: 'Agentic RL Lab',
      sourceUrl: 'https://datawhalechina.github.io/agentic-rl-lab/',
      rawContent: 'GRPO formula content...',
      targetDimensions: ['算法原理与损失函数'],
    });
    expect(topics1).toHaveLength(1);
    expect(topics1[0].internalsSummary).toContain(String.raw`\frac{1}{G}\sum_{i=1}^G`);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const topics2 = await distillFrameworkDocToTopicsWithLlm(makeSettings(), {
      frameworkName: 'Agentic RL Lab',
      sourceUrl: 'https://datawhalechina.github.io/agentic-rl-lab/',
      rawContent: 'GRPO + DAPO + GSPO content...',
      targetDimensions: ['算法原理与损失函数', '动态采样'],
    });
    expect(topics2).toHaveLength(2);
    expect(topics2[1].title).toContain('DAPO');

    const topics3 = await distillFrameworkDocToTopicsWithLlm(makeSettings(), {
      frameworkName: 'Agentic RL Lab',
      sourceUrl: 'https://datawhalechina.github.io/agentic-rl-lab/',
      rawContent: 'OPSD content...',
      targetDimensions: ['在线蒸馏'],
    });
    expect(topics3).toHaveLength(1);
    expect(topics3[0].title).toBe('OPSD 自蒸馏机制');
    expect(topics3[0].internalsSummary).toContain('step-0 Teacher');
  });

  it('prioritizes pinned custom skills over auto-matched built-ins and guarantees every pinned skill is included', () => {
    const customSkillA = {
      id: 'agentic_rl_lab',
      name: 'Agentic RL Lab',
      source: 'custom' as const,
      versionNote: 'custom',
      docsHomeUrl: 'https://datawhalechina.github.io/agentic-rl-lab/',
      repoUrl: 'https://github.com/datawhalechina/agentic-rl-lab',
      aliases: ['agentic-rl-lab', 'grpo'],
      description: 'RL post-training algorithms',
      lastSyncedAt: '2026-12-21',
      topics: [
        {
          id: 'rl_grpo',
          title: 'GRPO 组内相对优势归一化',
          keywords: ['grpo', 'advantage'],
          sourceUrl: 'https://github.com/datawhalechina/agentic-rl-lab',
          internalsSummary: '无 Critic 组内相对奖励归一化公式。',
          codeOrConfigAnchors: ['GRPO 组采样'],
          resumeAngles: ['基于 GRPO 完成推理链后训练'],
          interviewProbes: ['GRPO 去掉 Critic 带来的方差权衡是什么？'],
        },
        {
          id: 'rl_dapo',
          title: 'DAPO Clip-Higher 与动态采样',
          keywords: ['dapo', 'clip'],
          sourceUrl: 'https://github.com/datawhalechina/agentic-rl-lab',
          internalsSummary: '非对称裁剪上界防止熵坍缩。',
          codeOrConfigAnchors: ['Clip-Higher'],
          resumeAngles: ['使用 DAPO 动态采样缓解零梯度'],
          interviewProbes: ['为什么 DAPO 需要解耦裁剪上下界？'],
        },
      ],
    };

    const customSkillB = {
      id: 'my_custom_eino',
      name: 'CloudWeGo Eino',
      source: 'custom' as const,
      versionNote: 'custom',
      docsHomeUrl: 'https://www.cloudwego.io/docs/eino/',
      repoUrl: 'https://github.com/cloudwego/eino',
      aliases: ['eino'],
      description: 'Go agent orchestration framework',
      lastSyncedAt: '2026-12-21',
      topics: [
        {
          id: 'eino_graph',
          title: 'Eino 强类型 Graph 编排与流式转发',
          keywords: ['eino', 'graph', 'stream'],
          sourceUrl: 'https://github.com/cloudwego/eino',
          internalsSummary: '编译期强类型图节点编排与自动流拼接。',
          codeOrConfigAnchors: ['compose.Graph'],
          resumeAngles: ['基于 Eino 强类型图实现流式 Agent 编排'],
          interviewProbes: ['Eino 的四类流式签名如何自动桥接？'],
        },
      ],
    };

    const merged = mergeFrameworkSkills([customSkillA, customSkillB]);

    // 1. Pinned custom skill must beat two auto-matched built-ins (RAGFlow + WeKnora)
    const pinnedOverAuto = retrieveFrameworkSkillContext({
      skills: merged,
      pinnedSkillIds: ['agentic_rl_lab'],
      disabledSkillIds: [],
      jd: null,
      queryText: 'RAGFlow WeKnora 混合检索 RRF 重排',
    });
    expect(pinnedOverAuto.matches[0]?.skill.id).toBe('agentic_rl_lab');
    expect(pinnedOverAuto.matches[0]?.reason).toBe('pinned');
    expect(pinnedOverAuto.matches[0]?.topics).toHaveLength(2);
    expect(pinnedOverAuto.promptBlock).toContain('Agentic RL Lab');
    expect(pinnedOverAuto.promptBlock).toContain('GRPO');

    // 2. Multiple pinned built-ins + pinned custom skill share budget round-robin (custom is never starved)
    const threePinned = retrieveFrameworkSkillContext({
      skills: merged,
      pinnedSkillIds: ['ragflow', 'weknora', 'agentic_rl_lab'],
      disabledSkillIds: [],
      jd: null,
      queryText: '通用企业系统',
    });
    expect(threePinned.matches.map((m) => m.skill.id)).toEqual([
      'ragflow',
      'weknora',
      'agentic_rl_lab',
    ]);
    expect(threePinned.matches.reduce((sum, m) => sum + m.topics.length, 0)).toBe(4);
    expect(threePinned.promptBlock).toContain('Agentic RL Lab');

    // 3. Pinning more skills than default maxTotalTopics (5 > 4) still includes every pinned skill
    const fivePinned = retrieveFrameworkSkillContext({
      skills: merged,
      pinnedSkillIds: ['ragflow', 'weknora', 'deerflow', 'agentic_rl_lab', 'my_custom_eino'],
      disabledSkillIds: [],
      jd: null,
      queryText: '',
    });
    expect(fivePinned.matches.map((m) => m.skill.id)).toEqual([
      'ragflow',
      'weknora',
      'deerflow',
      'agentic_rl_lab',
      'my_custom_eino',
    ]);
    expect(fivePinned.matches.every((m) => m.topics.length >= 1)).toBe(true);
    expect(fivePinned.promptBlock).toContain('CloudWeGo Eino');
  });

  it('runs dual-layer blueprint + story-driven draft generation and injects blueprint context into interview QAs', async () => {
    const sampleBlueprintJson = {
      storyArc:
        '冷启动阶段无法获取大规模专家标注，v0 先用历史自然流失与续约结案回流日志跑通规则基线；暴露长尾误杀后，v1 按观察期/表现期防穿越切分正负样本引入 LightGBM，并对高不确定性边界样本用少量专家抽检校准；v2 对齐离线/在线特征并加 PSI 漂移监控。',
      problemAndConstraints:
        'B2B 续约风险预警，客户经理人工核查带宽有限、无法大规模专家精标，要求 T+1 批打分且误报率可控。',
      dataGrounding: {
        rawDataSources: ['CRM 合同续约/流失结案记录', '产品活跃与工单埋点日志'],
        labelOrEvalStrategy:
          '使用自然到期的续约/流失结案结果自动生成正负样本，严禁假设大规模专家精标；仅对概率落在 0.4-0.6 的边界样本做小比例专家抽检校准。',
        coldStartPath: 'Day-1 用 6 条活跃骤降+高优投诉规则上线预警，2 周回流业务确认记录作为首批校准集。',
      },
      evolutionStages: [
        {
          stage: 'v0 零标注规则基线',
          triggerBottleneck: '冷启动无标注样本，需先建立可验证业务基线并跑通预警闭环。',
          solutionDesign: '按近 30 天登录跌幅、关键功能停用与未结案投诉数设阈值打分并推送 CRM。',
          tradeoffAndGuardrail: '简单可解释但单维规则组合误报高，客户经理采纳率偏低。',
        },
        {
          stage: 'v1 自然回流标签 + LightGBM 演进',
          triggerBottleneck: 'v0 无法刻画多维衰减交互且跨行业阈值失真。',
          solutionDesign: '按观察期/表现期严格防穿越切分历史结案样本，用 WOE/IV 筛稳定特征并训练 LightGBM 替代 LR 基线。',
          tradeoffAndGuardrail: '放弃黑盒深度网络以保留 SHAP 归因解释，方便客户经理拿理由跟进。',
        },
        {
          stage: 'v2 特征一致性与漂移兜底',
          triggerBottleneck: '放量后线上特征缺失和季节性分布偏移导致高分段校准失真。',
          solutionDesign: '统一 SQL/Feature Store 特征口径、做 Isotonic 概率校准，PSI 超阈值时降级回规则兜底并触发重训。',
          tradeoffAndGuardrail: '高风险阈值宁缺毋滥，保障人工回访 ROI。',
        },
      ],
      reproducibility: {
        inputOutputContract:
          '输入：{ account_id, snapshot_date, usage_30d, ticket_stats } -> 特征管道 -> LightGBM + 校准 -> 输出：{ churn_prob, top3_shap_reasons, fallback_flag }。',
        keySteps: [
          '从 CRM 到期合同表按观察期/表现期切片构造防穿越正负样本。',
          '实现 v0 规则基线并在跨期 OOT 集固定 KS/Precision@K 评测脚本。',
          '构建时序滑窗特征、经 IV/PSI 筛选并对比 LR 与 LightGBM 跨期表现。',
          '接入 SHAP 解释输出与低置信度降级规则兜底。',
        ],
        verificationProtocol: '按月份滚动 OOT 验证 KS、PR-AUC 与 Top-10% 高风险客户命中率，并对比 v0 规则基线。',
      },
      sanityChecks: [
        {
          assumption: '样本标签从哪来，是否依赖大规模专家标注？',
          realityRisk: '专家手工标注上万家客户续约风险在业务上完全不可行且主观偏差大。',
          mitigation: '以历史自然续约/流失结案结果作客观真值，仅对边界难例小比例抽检校准。',
        },
      ],
      reproducibleGuideMarkdown:
        '### 1. 业务流与输入输出样例\n输入客户快照与近 30 天活跃日志，输出续约风险概率与 Top-3 SHAP 归因。\n### 2. 数据与标签构建实操\n按合同到期前 60 天截断观察期特征，取自然到期结案结果作客观标签。',
    };

    const sampleDraftJson = {
      background:
        '面向 B2B 客户续约风险预警场景，在冷启动无大规模专家标注约束下负责样本构造、预测建模与打分链路。',
      architecture:
        'v0 先基于历史自然流失/续约结案回流与活跃投诉规则跑通零标注基线；针对多维特征组合误报高的问题，v1 按观察期/表现期防穿越切分正负样本，经 WOE/IV 筛选后引入 LightGBM（SHAP 归因，少量专家抽检校准边界样本）替代 LR 基线；v2 统一离线/在线特征口径并配 PSI 漂移告警与规则降级兜底。',
      challenges: [
        '冷启动缺专家标注且正负样本失衡：利用 CRM 自然结案结果构建客观标签并按时间窗切分防特征穿越，结合类别权重与概率校准避免误报轰炸。',
        '放量后特征分布漂移导致打分失真：统一 SQL 特征计算口径并监控线上 PSI，超阈值自动降级 v0 规则兜底。',
      ],
      outcomes: [
        '跨期 OOT 验证 KS 较 v0 规则基线提升 [待核实]，Top-10% 高风险预警命中率提升 [待核实]。',
        '客户经理无效人工排查量较规则阶段压降 [待核实]。',
      ],
      techStack: ['Python', 'LightGBM', 'SQL', 'SHAP', 'FastAPI', 'Redis'],
      metricsToVerify: ['核对 OOT 验证 KS 增幅与 Top-10% 命中率口径'],
    };

    const phases: Array<'blueprint' | 'draft'> = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(sampleBlueprintJson) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(sampleDraftJson) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    qas: [
                      {
                        category: 'algorithm_internals',
                        question: '冷启动没有专家标注时，怎么用历史自然结案日志定义观察期和表现期避免特征穿越？',
                        interviewerIntent: '验证数据前提与防穿越基本功。',
                        answerFramework: '时间切点 -> 观察期特征 -> 表现期标签 -> OOT 验证。',
                        spokenAnswer: '我们以合同到期前 60 天作为切点，只取切点前的活跃和工单日志造特征。',
                        followUpQuestions: ['如果客户提前解约造成标签延迟怎么处理？'],
                        redFlags: ['直接拿到期当月特征训练导致严重穿越'],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const nameOnlyProject = {
      id: 'proj_churn',
      name: 'B2B 客户续约风险预警系统',
      companyOrContext: '',
      period: '',
      role: '',
      source: 'added_by_name' as const,
      userHint: '无大规模专家标注，用自然结案日志和 LightGBM',
      originalText: '',
      decision: 'keep' as const,
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    const { blueprint, draft } = await expandProjectWithBlueprintLlm(makeSettings(), {
      project: nameOnlyProject,
      track: 'ml_dm',
      resume: null,
      jd: null,
      onPhase: (p) => phases.push(p),
    });

    expect(phases).toEqual(['blueprint', 'draft']);
    expect(blueprint.evolutionStages).toHaveLength(3);
    expect(blueprint.sanityChecks).toHaveLength(1);
    expect(blueprint.dataGrounding.rawDataSources).toHaveLength(2);
    expect(blueprint.reproducibleGuideMarkdown).toContain('业务流与输入输出样例');
    expect(computeRealismScore(lintProjectDraft(draft, nameOnlyProject.name))).toBe(100);

    // Stage 1 prompt enforces realistic label grounding & reproducible handbook; Stage 2 enforces fluent story prose without [待核实] spam
    const stage1Body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    const stage2Body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(stage1Body.messages[0].content).toContain('严禁凭空假设“天然拥有大规模专家精标样本”');
    expect(stage1Body.messages[0].content).toContain('方案粒度硬边界');
    expect(stage1Body.messages[0].content).toContain('省略所有环境安装、依赖配置、服务启动、部署运维、调试命令');
    expect(stage1Body.messages[0].content).toContain('reproducibleGuideMarkdown');
    expect(stage2Body.messages[0].content).toContain('严禁把 [待核实] 贴在普通职责、架构方案或每句话末尾');
    expect(stage2Body.messages[1].content).toContain('项目技术实施方案蓝图');
    expect(stage2Body.messages[1].content).toContain('v0 零标注规则基线');

    // Interview QAs also receive blueprint context when present
    const qas = await generateInterviewQAsWithLlm(makeSettings(), {
      project: { ...nameOnlyProject, blueprint, optimizedDraft: draft },
      track: 'ml_dm',
      jd: null,
    });
    expect(qas).toHaveLength(1);
    const qaBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(qaBody.messages[1].content).toContain('v0 零标注规则基线');
    expect(qaBody.messages[1].content).toContain('红队前提自审');
  });

  it('supports growth_comparison evidence mode across blueprint, expansion, deepening, and interview QAs without forcing KPI placeholders', async () => {
    const growthBlueprintJson = {
      storyArc:
        '内部研发工具缺少线上大流量指标，常规固定长度切片与纯向量检索在跨页参数表和精确报错码上频繁失灵；我改用 Markdown AST 标题树与跨页表头补全叠加 BM25+BGE-M3 双路精排，并沉淀出可重复执行的本地回归评测集，实施前后对比消除了两类高频错检并被团队复用。',
      problemAndConstraints:
        '内部多版本技术手册排障工具，无线上大流量 A/B 指标和现成评测集，本地单机算力受限，个人独立负责解析与检索链路。',
      dataGrounding: {
        rawDataSources: ['内部多版本 Markdown/PDF 技术手册', '历史排障工单与研发提问记录'],
        labelOrEvalStrategy: '从历史真实排障问题抽样构造离线回归测试集，对照标准手册段落核对 Top-5 命中与误召回切片。',
        coldStartPath: 'Day-1 先跑通固定切片 + 单路向量基线作为对照组，逐条记录跨页表头丢失和报错码漏检样本。',
      },
      evolutionStages: [
        {
          stage: '第一阶段：常规做法 / 初始基线',
          triggerBottleneck: '先验证最简可用检索链路并暴露真实失败样本。',
          solutionDesign: '常规固定 512 字符滑窗切分 + 单路向量召回。',
          tradeoffAndGuardrail: '跨页参数表丢失表头、精确报错码漏检严重，人工仍需反复翻原文核对。',
        },
        {
          stage: '第二阶段：核心破局方案',
          triggerBottleneck: '常规方案在跨页表格与精确错误码两类场景下集中失灵。',
          solutionDesign: '采用 Markdown AST 标题树切分 + 版面解析自动补全跨页表头与父子索引，叠加 BM25+BGE-M3 融合与 bge-reranker-v2-m3 精排。',
          tradeoffAndGuardrail: '增加离线解析开销换取跨页上下文完整，低分时降级回原文关键词定位。',
        },
        {
          stage: '第三阶段：实施前后对比验证与能力沉淀',
          triggerBottleneck: '无线上大流量指标，容易退化为凭体感盲调参数。',
          solutionDesign: '沉淀可重复运行的离线回放评测脚本与分步复现手册，并将解析模块抽离为团队可复用组件。',
          tradeoffAndGuardrail: '用确定性回放对比替代主观感觉，支持后续同学接入新版本手册直接回归验收。',
        },
      ],
      reproducibility: {
        inputOutputContract: '输入：产品手册目录与排障提问 -> 结构化解析与双路精排 -> 输出：带章节路径的 Top-5 证据与降级提示。',
        keySteps: [
          '搭建固定切片单向量基线并固化本地排障测试样题。',
          '实现 Markdown AST 标题树与跨页表头补全解析器。',
          '接入 BM25 + BGE-M3 双路召回与 bge-reranker-v2-m3 精排及低分降级策略。',
          '运行实施前后回放对比脚本验证两类错检消除情况。',
        ],
        verificationProtocol: '在相同离线真实排障样本上对比常规固定切片基线与新方案的跨页表命中、精确码召回与误报切片。',
      },
      sanityChecks: [
        {
          assumption: '没有大流量上线指标如何证明方案有效？',
          realityRisk: '编造虚假线上转化率或硬凑百分比提升，面试一追问口径立刻穿帮。',
          mitigation: '用相同历史排障样题做常规方案 vs 新方案的确定性回放对比，并提供团队组件复用事实作为论据。',
        },
      ],
      reproducibleGuideMarkdown:
        '### 1. 业务流与输入输出样例\n输入报错码与型号，输出带章节路径的证据段落。\n### 2. 常规方案局限 vs 本方案对比\n对比固定切片与标题树+跨页表头补全方案。',
    };

    const growthDraftJson = {
      background:
        '面向研发与支持团队多版本手册查参难、无大规模线上流量与现成评测集的内部工具场景，独立负责文档解析与混合检索底座搭建。',
      architecture:
        '常规做法按固定字符长度切分文档并走单路向量检索，跨页参数表易丢表头且精确报错码频繁漏检。我改用 Markdown AST 标题树与表格结构化抽取自动补全跨页表头，结合 BM25 与 BGE-M3 双路召回及 bge-reranker-v2-m3 精排，低分时降级回原文关键词定位，在本地算力约束下兼顾精确码匹配与语义理解。',
      challenges: [
        '跨页参数表切片失真：原固定滑窗切分拆散列名与表体，改用版面解析补全每页表头并建父子索引回溯，对比常规固定切片消除了跨页参数错配。',
        '缺乏线上流量指标导致调优靠体感：从历史排障记录沉淀可重复运行的离线回归评测脚本，每次改动均对比 Top-5 命中与误报切片，替代人工盲调。',
      ],
      outcomes: [
        '对比原固定切片与人工逐页翻查流程，消除了跨页表头丢失和精确报错码漏检两类高频问题，解析与检索模块已沉淀为团队内部可复用组件并在多个文档库落地复用。',
        '从零建立可复现的离线回归评测与复现手册，使后续同学接入新版本手册时可直接复用脚本验证改动，替代人工逐条抽查。',
      ],
      techStack: ['Python', 'Qdrant', 'BM25', 'BGE-M3', 'bge-reranker-v2-m3', 'FastAPI'],
      metricsToVerify: ['面试前确认团队内部复用的文档库具体数量与个人负责边界'],
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(growthBlueprintJson) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(growthDraftJson) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(growthDraftJson) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    qas: [
                      {
                        category: 'architecture_tradeoff',
                        question: '这个项目没有大流量上线数字，你怎么向面试官证明你的方案比常规切片加向量检索更好？',
                        interviewerIntent: '考察候选人能否用客观工程对比论据而非空洞自夸证明项目深度。',
                        answerFramework: '先说常规做法具体卡点 -> 我的 2 个核心改动 -> 本地回放对照结果与团队复用事实。',
                        spokenAnswer: '我们把历史排障样题固化成离线回放集，常规固定切片在跨页参数表和报错码上会直接漏检，改用标题树加跨页表头补全和双路精排后这两类错检直接消失，后来这套解析器也被组里其他文档库复用了。',
                        followUpQuestions: ['如果手册里的表格是扫描图片怎么办？'],
                        redFlags: ['硬编一个线上效率提升 50% 的假数字'],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const internalProject = {
      id: 'proj_internal_docs',
      name: '内部多版本技术手册混合检索工具',
      companyOrContext: '研发效能组',
      period: '2025.03 - 2025.08',
      role: '核心研发',
      source: 'added_by_name' as const,
      userHint: '无线上大流量指标，重点讲跨页表格和报错码对比常规做法的改进',
      originalText: '',
      decision: 'keep' as const,
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    const { blueprint, draft } = await expandProjectWithBlueprintLlm(makeSettings(), {
      project: internalProject,
      track: 'llm_app',
      resume: null,
      jd: null,
      evidenceMode: 'growth_comparison',
    });

    expect(blueprint.evidenceMode).toBe('growth_comparison');
    expect(computeRealismScore(lintProjectDraft(draft, internalProject.name))).toBe(100);
    expect(draft.outcomes.join('\n')).not.toContain('[待核实]');

    const blueprintPrompt = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    const expandPrompt = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(blueprintPrompt.messages[0].content).toContain('无大数字场景 · 解题对比与成长写法');
    expect(blueprintPrompt.messages[0].content).toContain('提供论据，把论点留给面试官');
    expect(expandPrompt.messages[0].content).toContain('禁止套用“提升 [待核实]”硬凑大数字');
    expect(expandPrompt.messages[1].content).toContain('无大数字 · 解题对比与成长导向');

    // Deepen also inherits / respects growth_comparison mode
    await deepenProjectDraftWithLlm(makeSettings(), {
      project: { ...internalProject, blueprint },
      track: 'llm_app',
      resume: null,
      jd: null,
      draft,
      evidenceMode: 'growth_comparison',
    });
    const deepenPrompt = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(deepenPrompt.messages[0].content).toContain('无大数字 · 对比成长改写');

    // Interview QA generation adapts to growth_comparison blueprint
    const qas = await generateInterviewQAsWithLlm(makeSettings(), {
      project: { ...internalProject, blueprint, optimizedDraft: draft },
      track: 'llm_app',
      jd: null,
    });
    expect(qas).toHaveLength(1);
    const growthQaPrompt = JSON.parse(String(fetchMock.mock.calls[3][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(growthQaPrompt.messages[0].content).toContain('缺少显赫线上大数字时');
    expect(growthQaPrompt.messages[1].content).toContain('无大数字 · 解题对比与成长导向');
  });

  it('supports visiky project writing style across expansion and deepening, stripping duplicate numbering and preserving outcomes=[]', async () => {
    const visikyPayload = {
      background:
        '面向研发与运维团队的内部技术手册问答助手，支持多版本文档检索与参数对照查询，定位类似内部版知识库排障工具。',
      architecture: '在该项目中主要负责文档解析、混合检索建设以及离线评测治理',
      challenges: [
        '1. 独立负责检索链路从 0 到 1 搭建，基于 Markdown 标题树与表格结构化抽取攻克跨页参数表丢失表头的顽疾',
        '2. 主导混合检索与精排优化，结合 BM25、BGE-M3 与 bge-reranker-v2-m3 解决精确报错码漏检问题，低分降级回原文定位保障稳定性',
        '3、建立可重复运行的离线回归评测机制，沉淀为团队可复用解析组件并在多个文档库落地复用',
      ],
      outcomes: [],
      techStack: ['Python', 'Qdrant', 'BM25', 'BGE-M3', 'bge-reranker-v2-m3', 'FastAPI'],
      metricsToVerify: ['面试前确认内部复用的文档库数量'],
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(visikyPayload) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(visikyPayload) } }] }), {
          status: 200,
        }),
      );
    globalThis.fetch = fetchMock;

    const proj = {
      id: 'proj_visiky',
      name: '内部技术手册排障助手',
      companyOrContext: '研发效能部',
      period: '2025.02 - 至今',
      role: '核心研发',
      source: 'added_by_name' as const,
      userHint: '',
      originalText: '',
      decision: 'keep' as const,
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    const agentJd = {
      id: 'jd_visiky_agent',
      title: 'AI Agent 研发工程师',
      company: '示例科技',
      salary: '',
      location: '',
      platform: 'other' as const,
      source: 'manual' as const,
      sourceUrl: '',
      rawText: '熟悉 LangGraph、Tool Calling、Agent 编排与轨迹评测。',
      mustHaveSkills: ['Python', 'LangGraph', 'Agent 编排'],
      niceToHaveSkills: ['Kubernetes'],
      domainKeywords: ['运维自愈', '轨迹评测'],
      responsibilities: ['负责 Agent 状态编排与安全治理'],
      suggestedTrack: 'agent' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const expanded = await expandProjectWithLlm(makeSettings(), {
      project: proj,
      track: 'agent',
      resume: null,
      jd: agentJd,
      writingStyle: 'visiky',
      blueprint: {
        storyArc: '基于 LangGraph 将 Kubernetes 告警排障拆成可控状态流，用预发故障回放验证恢复效果。',
        problemAndConstraints: '线上操作风险高，需要人工审批把关并防止重复执行。',
        dataGrounding: {
          rawDataSources: ['Alertmanager 告警日志'],
          labelOrEvalStrategy: '基于历史结案工单与预发故障回放评估。',
          coldStartPath: '先只读诊断再逐步放开带审批变更。',
        },
        evolutionStages: [
          {
            stage: '第一阶段：只读诊断基线',
            triggerBottleneck: '值班排查耗时长且上下文分散',
            solutionDesign: '用 TypedDict State 与 Checkpointer 持久化证据引用与计划。',
            tradeoffAndGuardrail: '缺手册转人工。',
          },
        ],
        reproducibility: {
          inputOutputContract: '输入 Alertmanager JSON，输出 plan_hash 与审批卡片。',
          keySteps: ['配置 Checkpointer', '绑定 Pydantic 校验与 plan_hash 账本'],
          verificationProtocol: '预发回放对比规则与 ReAct。',
        },
        sanityChecks: [],
      },
    });

    expect(expanded.writingStyle).toBe('visiky');
    expect(expanded.outcomes).toEqual([]);
    expect(expanded.challenges).toHaveLength(3);
    expect(expanded.challenges[0]).toMatch(/^独立负责/);
    expect(expanded.challenges[2]).toMatch(/^建立可重复/);
    expect(computeRealismScore(lintProjectDraft(expanded, proj.name))).toBe(100);

    const expandReq = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(expandReq.messages[0].content).toContain('大厂真人风项目写法');
    expect(expandReq.messages[0].content).toContain('严禁把底层变量/数据结构名倒进简历正文');
    // Decoupled: must NOT inject depthRubric micro-checklist or structured [待核实] quota into visiky Layer 2
    expect(expandReq.messages[0].content).not.toContain('TypedDict State + Annotated Reducer');
    expect(expandReq.messages[0].content).not.toContain('单个项目正文通常只需 2-4 处');
    // Blueprint passed to visiky Layer 2 must be high-level summary, not raw micro-implementation steps
    expect(expandReq.messages[1].content).toContain('项目技术实施方案高层摘要');
    expect(expandReq.messages[1].content).not.toContain('plan_hash 账本');

    const deepened = await deepenProjectDraftWithLlm(makeSettings(), {
      project: proj,
      track: 'agent',
      resume: null,
      jd: agentJd,
      draft: expanded,
      writingStyle: 'visiky',
    });
    expect(deepened.writingStyle).toBe('visiky');
    expect(deepened.outcomes).toEqual([]);
    const deepenReq = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(deepenReq.messages[0].content).toContain('大厂真人两段式收口');
    expect(deepenReq.messages[0].content).not.toContain('TypedDict State + Annotated Reducer');
  });

  it('supports modular (Adaptive-RAG style) writingStyle and generates 3-minute spoken pitch with limitations & module probes', async () => {
    const modularPayload = {
      background:
        '针对传统 FAQ 客服长尾命中率低与常规 RAG 幻觉严重的痛点，设计并实现了基于 Adaptive-RAG 的多智能体电商客服系统。',
      architecture: 'ignored-in-modular',
      challenges: [
        '- 架构设计：基于 LangGraph 搭建状态机与四路复杂度路由，在 100 条测试集（含歧义覆盖层）上意图识别准确率达 97%。',
        '检索优化：实现 BM25 与本地 bge-small-zh-v1.5 混合检索并通过 RRF + bge-reranker-base 精排，在 65 条评测集上 P@1 由 76.9% 提升至 89.2%，Recall@3 提升至 97.7%。',
        '上下文压缩与记忆管理：开发 128k Token 预算管理与三层压缩流水线，利用率 50%~70% 时收紧工具输出体积，>85% 触发自动压缩。',
        '兜底与护栏机制：服务端实现写操作待确认令牌与幂等指纹，配合 Self-RAG 自纠错在 65 条离线评测集（同模型裁判）上将幻觉率从 20% 压降至 0%。',
      ],
      outcomes: [],
      techStack: ['Python', 'LangGraph', 'BM25', 'bge-small-zh-v1.5', 'bge-reranker-base', 'FastAPI'],
      metricsToVerify: ['核对 65 条评测集规模与同模型裁判口径'],
    };

    const spokenPitchPayload = {
      sections: {
        background: '我介绍一下基于 Adaptive-RAG 的电商客服系统。传统单链路 RAG 无法区分简单问候、复杂售后和高危写操作。',
        coreProblem: '核心矛盾在于不同问题的处理成本和误操作代价完全不一致。',
        solution: '主线是四条路径、两层检索、一层工具隔离：用 BM25 + 向量 RRF 融合而不直接加权求和，因为两路分数量纲不同。',
        engineeringGuarantee: '通过 LangGraph 单职责节点、依赖分层降级与 65 条离线评测集保障稳定性。',
        resultsAndLimitation: '在 65 条评测集上 P@1 从 76.9% 提升到 89.2%；局限是评测集规模仍偏小且意图 100% 包含覆盖层。',
      },
      timeCompressionTip: '时间紧张时压背景和工程保障，保住解决方案主线与反例取舍。',
      selfCheckItems: ['是否带了 65 条评测集与同模型裁判口径', '精排模型是否说成 bge-reranker-base 而非 Cohere'],
      moduleProbes: [
        {
          module: '检索优化',
          question: '为什么用 RRF 而不是 BM25 与向量分数直接加权求和？',
          briefAnswer: 'BM25 分数无上界而余弦相似度有界，两路量纲不一致，直接相加极易被 BM25 主导。',
        },
      ],
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(modularPayload) } }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(spokenPitchPayload) } }] }), {
          status: 200,
        }),
      );
    globalThis.fetch = fetchMock;

    const proj = {
      id: 'proj_adaptive_rag',
      name: 'Adaptive-RAG 多智能体电商客服系统',
      companyOrContext: '开源项目',
      period: '2026.01 - 2026.08',
      role: '核心开发者',
      source: 'added_by_name' as const,
      userHint: '',
      originalText: '',
      githubAnalysis: {
        repoUrl: 'https://github.com/JEen-wang/Adaptive-rag',
        branch: 'main',
        fetchMode: 'github_api' as const,
        totalRepoFiles: 120,
        docFiles: ['README.md', 'eval/MEASURED.md'],
        sourceFiles: ['app/agents/graph.py', 'app/retrieval/hybrid.py'],
        verifiedTechStack: ['Python', 'LangGraph', 'FastAPI', 'bge-reranker-base'],
        coreModules: [
          {
            module: '混合检索与精排链路',
            files: ['app/retrieval/hybrid.py', 'app/retrieval/reranker.py'],
            summary: 'BM25 + bge-small-zh-v1.5 经 RRF 融合后交本地 bge-reranker-base 精排',
          },
        ],
        notImplementedBoundaries: ['未接入 Cohere API，精排使用本地 bge-reranker-base'],
        analyzedAt: '2026-12-24T00:00:00Z',
      },
      decision: 'keep' as const,
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };

    const draft = await expandProjectWithLlm(makeSettings(), {
      project: proj,
      track: 'agent',
      resume: null,
      jd: null,
      writingStyle: 'modular',
    });

    expect(draft.writingStyle).toBe('modular');
    expect(draft.architecture).toBe('');
    expect(draft.outcomes).toEqual([]);
    expect(draft.challenges).toHaveLength(4);
    expect(draft.challenges[0]).toMatch(/^架构设计：/);
    expect(computeRealismScore(lintProjectDraft(draft, proj.name))).toBe(100);

    const expandReq = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(expandReq.messages[0].content).toContain('硬核模块风项目写法');
    expect(expandReq.messages[0].content).toContain('严禁把具体算法与机制稀释成空话');
    expect(expandReq.messages[0].content).toContain('数字必须带口径');
    expect(expandReq.messages[1].content).toContain('已持久化 GitHub 源码审计事实卡与技术栈白名单');
    expect(expandReq.messages[1].content).toContain('混合检索与精排链路');
    expect(expandReq.messages[1].content).toContain('未接入 Cohere API');

    const { generateProjectSpokenPitchWithLlm } = await import('./agentWorkflows');
    const pitch = await generateProjectSpokenPitchWithLlm(makeSettings(), {
      project: { ...proj, optimizedDraft: draft },
      track: 'agent',
      jd: null,
    });
    expect(pitch.fullScript).toContain('四条路径、两层检索、一层工具隔离');
    expect(pitch.sections.resultsAndLimitation).toContain('局限');
    expect(pitch.moduleProbes).toHaveLength(1);
    expect(pitch.selfCheckItems).toHaveLength(2);
    const pitchReq = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(pitchReq.messages[1].content).toContain('未接入 Cohere API');
  });
});






