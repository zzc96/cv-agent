import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeRealismScore, lintProjectDraft } from '../domain/realismCheck';
import { DEFAULT_LLM_SETTINGS } from '../domain/tracks';
import type { LlmSettings } from '../domain/types';
import { generateProjectFromGithubRepoWithLlm } from './agentWorkflows';
import {
  buildDirectorySummary,
  buildSuggestedPeriod,
  extractDependenciesFromManifest,
  fetchGithubProjectContext,
  parseGithubProjectUrl,
  selectGithubProjectFiles,
} from './githubProjectImporter';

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

describe('githubProjectImporter', () => {
  it('parses root, trailing slash, .git, query/hash, tree subpath, blob, bare domain, and github.io URLs', () => {
    expect(parseGithubProjectUrl('https://github.com/zzc96/cv-agent')).toEqual({
      owner: 'zzc96',
      repo: 'cv-agent',
    });
    expect(parseGithubProjectUrl('https://github.com/zzc96/cv-agent.git?tab=readme-ov-file#readme')).toEqual({
      owner: 'zzc96',
      repo: 'cv-agent',
    });
    expect(parseGithubProjectUrl('github.com/zzc96/cv-agent/tree/main/src/services')).toEqual({
      owner: 'zzc96',
      repo: 'cv-agent',
      branch: 'main',
      subpath: 'src/services',
    });
    expect(parseGithubProjectUrl('https://github.com/zzc96/cv-agent/blob/dev/README.md')).toEqual({
      owner: 'zzc96',
      repo: 'cv-agent',
      branch: 'dev',
      subpath: '',
    });
    expect(parseGithubProjectUrl('https://zzc96.github.io/cv-agent/')).toEqual({
      owner: 'zzc96',
      repo: 'cv-agent',
    });
    expect(parseGithubProjectUrl('只是普通项目名')).toBeNull();
  });

  it('selects README, manifests, eval scripts, and diverse core source files while ignoring noise/tests', () => {
    const paths = [
      'README.md',
      'package.json',
      'pyproject.toml',
      'package-lock.json',
      'node_modules/react/index.js',
      'dist/bundle.js',
      'assets/logo.png',
      'src/domain/realismCheck.ts',
      'src/domain/realismCheck.test.ts',
      'src/services/agentWorkflows.ts',
      'src/services/retrieval_engine.py',
      'eval/benchmark_recall.py',
      'tests/test_pipeline.py',
      'docs/architecture.md',
    ];

    const selected = selectGithubProjectFiles(paths, 'zzc96', 'cv-agent', 'main', '', 8);
    const pickedPaths = selected.map((f) => f.path);

    expect(pickedPaths).toContain('README.md');
    expect(pickedPaths).toContain('docs/architecture.md');
    expect(pickedPaths).toContain('package.json');
    expect(pickedPaths).toContain('pyproject.toml');
    expect(pickedPaths).toContain('eval/benchmark_recall.py');
    expect(pickedPaths).toContain('src/services/agentWorkflows.ts');
    expect(pickedPaths).not.toContain('package-lock.json');
    expect(pickedPaths).not.toContain('node_modules/react/index.js');
    expect(pickedPaths).not.toContain('src/domain/realismCheck.test.ts');
    expect(pickedPaths).not.toContain('tests/test_pipeline.py');

    expect(buildSuggestedPeriod('2025-03-12T08:00:00Z', '2026-02-20T10:00:00Z')).toBe('2025.03 - 2026.02');
    expect(buildDirectorySummary(paths)).toContain('src/services/agentWorkflows.ts');
    expect(buildDirectorySummary(paths)).not.toContain('node_modules');
  });

  it('extracts factual dependencies from package.json, requirements.txt, pyproject.toml, and go.mod', () => {
    expect(
      extractDependenciesFromManifest(
        'package.json',
        JSON.stringify({
          dependencies: { react: '^19.0.0', lucide: '^1.0.0' },
          devDependencies: { typescript: '^5.8.0', '@types/react': '^19.0.0', vitest: '^3.0.0' },
        }),
      ),
    ).toEqual(expect.arrayContaining(['react', 'lucide', 'typescript', 'vitest']));

    expect(
      extractDependenciesFromManifest(
        'requirements.txt',
        '# comment\nfastapi==0.115.0\nqdrant-client>=1.9.0\nlightgbm\n',
      ),
    ).toEqual(['fastapi', 'qdrant-client', 'lightgbm']);

    expect(
      extractDependenciesFromManifest(
        'pyproject.toml',
        '[project]\nname = "demo"\ndependencies = ["langgraph>=0.2", "pydantic>=2.0", "redis"]\n',
      ),
    ).toEqual(['langgraph', 'pydantic', 'redis']);

    expect(
      extractDependenciesFromManifest(
        'go.mod',
        'module example.com/app\nrequire (\n\tgithub.com/cloudwego/eino v0.3.0\n\tgithub.com/gin-gonic/gin v1.10.0\n)\n',
      ),
    ).toEqual(['cloudwego/eino', 'gin-gonic/gin']);
  });

  it('fetches repo metadata, tree, and files via GitHub API and builds grounded prompt + digest', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://api.github.com/repos/demo/rag-ops') {
        return new Response(
          JSON.stringify({
            default_branch: 'main',
            description: 'Hybrid RAG retrieval service for internal runbooks',
            language: 'Python',
            topics: ['rag', 'bm25', 'fastapi'],
            stargazers_count: 42,
            forks_count: 6,
            created_at: '2025-01-15T00:00:00Z',
            pushed_at: '2025-11-08T00:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/git/trees/main?recursive=1')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'requirements.txt', type: 'blob' },
              { path: 'src/retriever.py', type: 'blob' },
              { path: 'tests/test_retriever.py', type: 'blob' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/README.md')) {
        return new Response('# RAG Ops\nHybrid BM25 + BGE-M3 retrieval with cross-encoder reranking.', {
          status: 200,
        });
      }
      if (url.endsWith('/requirements.txt')) {
        return new Response('fastapi==0.115.0\nqdrant-client>=1.10\nrank-bm25\n', { status: 200 });
      }
      if (url.endsWith('/src/retriever.py')) {
        return new Response('def hybrid_search(query, alpha=0.7):\n    return rrf_fuse(bm25, dense)\n', {
          status: 200,
        });
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock;

    const ctx = await fetchGithubProjectContext('https://github.com/demo/rag-ops');
    expect(ctx.fetchMode).toBe('github_api');
    expect(ctx.owner).toBe('demo');
    expect(ctx.repo).toBe('rag-ops');
    expect(ctx.stars).toBe(42);
    expect(ctx.hasTests).toBe(true);
    expect(ctx.suggestedPeriod).toBe('2025.01 - 2025.11');
    expect(ctx.detectedDependencies).toEqual(['fastapi', 'qdrant-client', 'rank-bm25']);
    expect(ctx.fetchedFiles.map((f) => f.path)).toEqual(
      expect.arrayContaining(['README.md', 'requirements.txt', 'src/retriever.py']),
    );
    expect(ctx.promptBlock).toContain('qdrant-client');
    expect(ctx.originalTextDigest).toContain('42 Stars');
  });

  it('falls back cleanly to raw.githubusercontent.com when GitHub API returns HTTP 403 rate limit', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/')) {
        return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
      }
      if (url === 'https://raw.githubusercontent.com/demo/cli-tool/main/README.md') {
        return new Response('# CLI Tool\nFast local log analyzer written in Go.', { status: 200 });
      }
      if (url === 'https://raw.githubusercontent.com/demo/cli-tool/main/go.mod') {
        return new Response('module github.com/demo/cli-tool\nrequire (\n\tgithub.com/spf13/cobra v1.8.0\n)\n', {
          status: 200,
        });
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock;

    const ctx = await fetchGithubProjectContext('https://github.com/demo/cli-tool');
    expect(ctx.fetchMode).toBe('raw_fallback');
    expect(ctx.fetchedFiles.map((f) => f.path)).toEqual(
      expect.arrayContaining(['README.md', 'go.mod']),
    );
    expect(ctx.detectedDependencies).toContain('spf13/cobra');
  });

  it('orchestrates 3-phase GitHub repo -> blueprint -> grounded resume draft generation', async () => {
    const sampleBlueprint = {
      storyArc:
        '针对多版本运维手册精确报错码漏检与跨页表格失真的痛点，基于仓库真实代码以 Markdown 标题树切片结合 BM25+BGE-M3 双路融合与 Cross-Encoder 精排，在本地离线评测集上验证召回改善并保留低分降级路径。',
      problemAndConstraints: '内部运维文档问答，缺少线上大流量指标，本地资源受限，需兼顾报错码精确匹配与语义问答。',
      dataGrounding: {
        rawDataSources: ['产品 Markdown/PDF 技术手册', '历史排障工单样题'],
        labelOrEvalStrategy: '基于历史真实排障问题构建离线回归评测集，对常规固定切片与新方案做同口径对照。',
        coldStartPath: '先用固定切片单向量基线暴露跨页表格失真样本，再逐步验证双路融合权重。',
      },
      evolutionStages: [
        {
          stage: '第一阶段：常规做法 / 初始基线',
          triggerBottleneck: '验证最小可用链路并定位核心失灵样本。',
          solutionDesign: '固定长度切分 + 单路向量检索。',
          tradeoffAndGuardrail: '跨页表头丢失且精确报错码漏检严重。',
        },
        {
          stage: '第二阶段：双路混合检索与结构化解析破局',
          triggerBottleneck: '常规固定切片在跨页表格与精确错误码场景下集中错检。',
          solutionDesign: '引入标题树解析保留父级路径，BM25 与 BGE-M3 融合后由 bge-reranker-v2-m3 精排，低分降级回关键词定位。',
          tradeoffAndGuardrail: '以可控的离线解析开销换取上下文完整，兼顾精确词与语义召回。',
        },
      ],
      reproducibility: {
        inputOutputContract: '输入：排障 Query 与文档目录 -> 标题树解析与混合检索 -> 输出：Top-5 章节证据与低分提示。',
        keySteps: ['拉取仓库并安装依赖', '运行标题树解析入库 Qdrant', '执行离线回放脚本对比基线'],
        verificationProtocol: '在仓库离线回归集上对比固定切片基线与双路精排的跨页表格和报错码命中情况。',
      },
      sanityChecks: [
        {
          assumption: '技术栈是否完全忠实于仓库实际依赖？',
          realityRisk: '简历混入仓库未使用的中间件会在面试看源码时穿帮。',
          mitigation: '严格对齐 requirements.txt 与 src/retriever.py 中的 FastAPI、Qdrant 与 BM25 实现。',
        },
      ],
      reproducibleGuideMarkdown: '### 1. 业务流与输入输出样例\n输入排障提问，输出带章节路径的 Top-5 证据。',
    };

    const sampleDraft = {
      suggestedName: '多版本运维手册混合检索问答引擎 (rag-ops)',
      background:
        '面向运维排障场景下多版本手册分散、精确报错码易漏检的问题，在无线上大流量指标约束下独立设计并开源混合检索服务。',
      architecture:
        '常规做法采用固定长度切片与单路向量召回，跨页参数表易失真且精确报错码命中差。我基于 FastAPI 与 Qdrant 实现标题树切片并保留父级章节路径，在线端采用 BM25 与 BGE-M3 双路召回及加权 RRF 融合，结合低分降级至原文关键词定位策略，在单机算力下兼顾精确码与语义理解。',
      challenges: [
        '精确报错码与口语排障描述混查时排序漂移：单纯向量召回常漏掉型号和错误码，通过 BM25 与向量双路动态加权融合，对比纯向量基线消除了精确报错码漏检。',
        '缺乏线上流量指标导致迭代凭体感：基于仓库自动化测试与历史排障样题构建离线回归脚本，每次调参均对照常规切片基线验证改动，替代手工盲调。',
      ],
      outcomes: [
        '对比原固定切片与单向量方案，消除了跨页表头丢失和精确报错码漏检两类高频问题，开源仓库已沉淀完整离线回归测试与可复现搭建文档。',
        '项目代码结构与核心检索模块获开源社区关注（42 Stars），可直接作为内部技术文档检索底座复用。',
      ],
      techStack: ['Python', 'FastAPI', 'Qdrant', 'BM25', 'BGE-M3'],
      metricsToVerify: ['面试前确认离线回归测试集样本条数与仓库个人独立贡献范围'],
    };

    let llmCallCount = 0;
    const llmPrompts: Array<{ system: string; user: string }> = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'https://api.github.com/repos/demo/rag-ops') {
        return new Response(
          JSON.stringify({
            default_branch: 'main',
            description: 'Hybrid RAG retrieval service for internal runbooks',
            language: 'Python',
            topics: ['rag', 'bm25'],
            stargazers_count: 42,
            forks_count: 6,
            created_at: '2025-01-15T00:00:00Z',
            pushed_at: '2025-11-08T00:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/git/trees/main?recursive=1')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'requirements.txt', type: 'blob' },
              { path: 'src/retriever.py', type: 'blob' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/README.md')) {
        return new Response('# RAG Ops\nBM25 + BGE-M3 hybrid search over markdown runbooks.', { status: 200 });
      }
      if (url.endsWith('/requirements.txt')) {
        return new Response('fastapi==0.115.0\nqdrant-client>=1.10\nrank-bm25\n', { status: 200 });
      }
      if (url.endsWith('/src/retriever.py')) {
        return new Response('def rrf_fuse(bm25_hits, dense_hits, alpha=0.7):\n    return []\n', { status: 200 });
      }

      // LLM calls (Blueprint -> Draft)
      llmCallCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      llmPrompts.push({
        system: body.messages[0]?.content ?? '',
        user: body.messages[1]?.content ?? '',
      });
      const content = llmCallCount === 1 ? JSON.stringify(sampleBlueprint) : JSON.stringify(sampleDraft);
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    });
    globalThis.fetch = fetchMock;

    const phases: Array<'fetching' | 'blueprint' | 'draft'> = [];
    const result = await generateProjectFromGithubRepoWithLlm(makeSettings(), {
      repoUrl: 'https://github.com/demo/rag-ops',
      userHint: '独立作者，重点突出混合检索',
      track: 'llm_app',
      resume: null,
      jd: null,
      evidenceMode: 'growth_comparison',
      onPhase: (p) => phases.push(p),
    });

    expect(phases).toEqual(['fetching', 'blueprint', 'draft']);
    expect(llmCallCount).toBe(2);
    expect(result.suggestedName).toBe('多版本运维手册混合检索问答引擎 (rag-ops)');
    expect(result.suggestedCompanyOrContext).toContain('github.com/demo/rag-ops');
    expect(result.suggestedCompanyOrContext).toContain('★42');
    expect(result.suggestedPeriod).toBe('2025.01 - 2025.11');
    expect(result.blueprint.evidenceMode).toBe('growth_comparison');
    expect(llmPrompts[0].system).toContain('GitHub 真实仓库溯源硬规则');
    expect(llmPrompts[0].user).toContain('qdrant-client');
    expect(llmPrompts[1].system).toContain('suggestedName');
    expect(llmPrompts[1].user).toContain('src/retriever.py');
    expect(computeRealismScore(lintProjectDraft(result.draft, result.suggestedName))).toBe(100);
  });
});
