import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LLM_SETTINGS, PROVIDER_PRESETS } from '../domain/tracks';
import type { LlmSettings } from '../domain/types';
import {
  chatCompletion,
  chatCompletionJson,
  extractJsonFromText,
  fetchAvailableModels,
  parseJsonBoundary,
} from './llmClient';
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
