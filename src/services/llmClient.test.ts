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
} from './llmClient';
import { lintProjectDraft, computeRealismScore } from '../domain/realismCheck';
import {
  condenseProjectDraftWithLlm,
  countDraftCharacters,
  expandProjectWithLlm,
} from './agentWorkflows';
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

describe('concise project expansion and one-click condense workflows', () => {
  it('defaults expandProjectWithLlm to concise resume budget and enforces item caps', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  background: '面向售后工单排障场景，负责混合检索与工具调用路由落地。',
                  architecture: '采用轻量意图路由 + BM25/BGE 双路召回 + 受控 Tool Calling，替代纯 ReAct 循环以压降延迟和 Token 成本。',
                  challenges: [
                    '跨页表格切分断层：引入版面解析与父子索引，Recall@5 提升 15% [待核实]。',
                    '工具调用超时死循环：加 JSON Schema 校验与 3s 超时降级只读检索。',
                    '第三条冗余难点应被精炼版截断。',
                  ],
                  outcomes: [
                    '覆盖 3 条业务线，工单首排耗时降 25% [待核实]。',
                    '沉淀 200 条黄金评测集保障灰度发布 [待核实]。',
                    '第三条冗余成果应被截断。',
                  ],
                  techStack: ['Python', 'FastAPI', 'Qdrant', 'BM25', 'BGE', 'Tool Calling', 'ExtraTag'],
                  metricsToVerify: ['核对 Recall@5 提升幅度与工单耗时变化'],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchMock;

    const draft = await expandProjectWithLlm(makeSettings(), {
      project: {
        id: 'p_concise',
        name: '售后工单排障 Agent',
        companyOrContext: '',
        period: '',
        role: '',
        source: 'added_by_name',
        userHint: '',
        originalText: '',
        decision: 'keep',
        audit: null,
        optimizedDraft: null,
        realismFindings: [],
        interviewQAs: [],
      },
      track: 'agent',
      resume: null,
      jd: null,
    });

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(sentBody.messages[0].content).toContain('180-280');
    expect(draft.challenges).toHaveLength(2);
    expect(draft.outcomes).toHaveLength(2);
    expect(draft.techStack).toHaveLength(6);
    expect(countDraftCharacters(draft)).toBeLessThan(300);
    expect(computeRealismScore(lintProjectDraft(draft))).toBe(100);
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
});
