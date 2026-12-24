import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeRealismScore, lintProjectDraft } from '../domain/realismCheck';
import { DEFAULT_LLM_SETTINGS } from '../domain/tracks';
import type { LlmSettings } from '../domain/types';
import { generateProjectFromGithubRepoWithLlm } from './agentWorkflows';
import {
  buildDirectorySummary,
  buildSuggestedPeriod,
  extractDependenciesFromManifest,
  extractImportsFromSource,
  extractSmartSourceExcerpt,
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
    companionUrl: '',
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

  it('ignores hidden dot-dirs, model caches, charts, and tests while covering every subsystem round-robin', () => {
    const leasingLikePaths = [
      '.trae/documents/plan_20251215.md',
      '.pdf_cache/abc_cpu.json',
      '.github/workflows/ci.yml',
      'data/embedding_models/models--MiniLM/config.json',
      'output/charts/ratios.png',
      'README.md',
      'requirements.txt',
      'web_app.py',
      'test_pdf_api.py',
      'src/utils/pdf_parser/unified_pdf_parser.py',
      'src/utils/pdf_parser/paddle_pdf_parser.py',
      'src/utils/pdf_parser/account_standardizer.py',
      'src/rag/rag_manager.py',
      'src/rag/vector_store.py',
      'src/models/financial_analyzer.py',
      'src/models/ml_risk_model.py',
      'src/llm/factory.py',
      'src/reports/report_generator.py',
      'src/monitoring/model_monitor.py',
    ];

    const selected = selectGithubProjectFiles(
      leasingLikePaths,
      'demo',
      'leasing-due-diligence2.0',
      'main',
      '',
      16,
    );
    const picked = selected.map((f) => f.path);

    expect(picked).toContain('README.md');
    expect(picked).toContain('requirements.txt');
    expect(picked).toContain('src/utils/pdf_parser/unified_pdf_parser.py');
    expect(picked).toContain('src/rag/rag_manager.py');
    expect(picked).toContain('src/models/financial_analyzer.py');
    expect(picked).toContain('src/llm/factory.py');
    expect(picked).toContain('src/reports/report_generator.py');
    expect(picked).not.toContain('.trae/documents/plan_20251215.md');
    expect(picked).not.toContain('.pdf_cache/abc_cpu.json');
    expect(picked).not.toContain('data/embedding_models/models--MiniLM/config.json');
    expect(picked).not.toContain('output/charts/ratios.png');
    expect(picked).not.toContain('test_pdf_api.py');

    // Multi-language repo focuses on preferred language (python by default) and finds depth-2 manifests
    const multiLangPaths = [
      'README.md',
      'docs/architecture.md',
      'docs/interview/baguwen.md',
      'python/requirements.txt',
      'python/core/orchestrator.py',
      'python/core/event_bus.py',
      'python/core/knowledge_graph.py',
      'python/agents/rca_agent.py',
      'golang/go.mod',
      'golang/internal/core/orchestrator.go',
      'java/pom.xml',
      'java/src/main/java/com/aiops/core/Orchestrator.java',
    ];
    const multiPicked = selectGithubProjectFiles(
      multiLangPaths,
      'bcefghj',
      'multi-agent-aiops',
      'main',
      '',
      8,
      'agent',
    ).map((f) => f.path);
    expect(multiPicked).toContain('python/requirements.txt');
    expect(multiPicked).toContain('python/core/orchestrator.py');
    expect(multiPicked).toContain('python/core/event_bus.py');
    expect(multiPicked).not.toContain('docs/interview/baguwen.md');

    // Prioritizes eval/MEASURED.md & evaluation reports alongside README and source files
    const adaptiveRagPaths = [
      'README.md',
      'pyproject.toml',
      'eval/MEASURED.md',
      'docs/14-evaluation-report.md',
      'docs/03-architecture.md',
      'app/agents/graph.py',
      'app/retrieval/adaptive.py',
      'app/retrieval/hybrid.py',
      'app/retrieval/reranker.py',
      'app/memory/compression.py',
    ];
    const adaptiveSelected = selectGithubProjectFiles(
      adaptiveRagPaths,
      'JEen-wang',
      'Adaptive-rag',
      'main',
      '',
      12,
      'agent',
    );
    const adaptivePaths = adaptiveSelected.map((f) => f.path);
    expect(adaptivePaths).toContain('README.md');
    expect(adaptivePaths).toContain('eval/MEASURED.md');
    expect(adaptivePaths).toContain('docs/14-evaluation-report.md');
    expect(adaptivePaths).toContain('app/agents/graph.py');
    expect(adaptivePaths).toContain('app/retrieval/adaptive.py');
    expect(adaptiveSelected.find((f) => f.path === 'eval/MEASURED.md')?.role).toBe('readme');

    expect(buildSuggestedPeriod('2025-03-12T08:00:00Z', '2026-02-20T10:00:00Z')).toBe('2025.03 - 2026.02');
    expect(buildDirectorySummary(leasingLikePaths)).not.toContain('.trae/documents');
  });

  it('extracts smart code outline + post-import body and third-party source imports', () => {
    const longPython = [
      '# License header',
      'import os',
      'import json',
      'from typing import Dict, List',
      'import faiss',
      'from paddleocr import PaddleOCR',
      'from sentence_transformers import SentenceTransformer',
      'from src.utils.config_loader import load_config',
      '',
      'class UnifiedPDFParser:',
      '    def parse_financial_report(self, pdf_path: str) -> Dict:',
      `        """${'detail '.repeat(120)}"""`,
      '        return {"tables": [], "ocr": "paddle"}',
      '',
      '    def standardize_accounts(self, rows: List[str]) -> List[str]:',
      `        # ${'logic '.repeat(120)}`,
      '        return rows',
    ].join('\n');

    expect(extractImportsFromSource('src/utils/pdf_parser/unified_pdf_parser.py', longPython)).toEqual(
      expect.arrayContaining(['faiss', 'paddleocr', 'sentence_transformers']),
    );
    expect(extractImportsFromSource('src/utils/pdf_parser/unified_pdf_parser.py', longPython)).not.toContain('os');
    expect(extractImportsFromSource('src/utils/pdf_parser/unified_pdf_parser.py', longPython)).not.toContain('src');

    const excerpt = extractSmartSourceExcerpt('src/utils/pdf_parser/unified_pdf_parser.py', longPython, 500);
    expect(excerpt.truncated).toBe(true);
    expect(excerpt.content).toContain('[类与函数大纲]');
    expect(excerpt.content).toContain('class UnifiedPDFParser');
    expect(excerpt.content).toContain('def standardize_accounts');
    expect(excerpt.content).toContain('[核心实现片段]');

    expect(
      extractDependenciesFromManifest(
        'requirements.txt',
        '# comment\nfastapi==0.115.0\nqdrant-client>=1.9.0\nlightgbm\n',
      ),
    ).toEqual(['fastapi', 'qdrant-client', 'lightgbm']);
  });

  it('uses local companion /api/github/repo-tree when configured (including codeload ZIP fallback) and merges source imports', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:8787/api/github/repo-tree') {
        return new Response(
          JSON.stringify({
            ok: true,
            branch: 'main',
            description: 'Leasing due diligence report system',
            primary_language: 'Python',
            topics: ['ocr', 'rag'],
            stars: 12,
            forks: 3,
            created_at: '2025-05-01T00:00:00Z',
            pushed_at: '2025-12-18T00:00:00Z',
            blob_paths: [
              'README.md',
              'requirements.txt',
              'src/utils/pdf_parser/paddle_pdf_parser.py',
              'src/rag/vector_store.py',
              'tests/test_rag.py',
            ],
            via: 'companion_codeload_zip',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/README.md')) {
        return new Response('# Leasing Due Diligence\nFinancial PDF audit parser + RAG report generator.', { status: 200 });
      }
      if (url.endsWith('/requirements.txt')) {
        return new Response('pandas==2.2.0\nopenpyxl\n', { status: 200 });
      }
      if (url.endsWith('/src/utils/pdf_parser/paddle_pdf_parser.py')) {
        return new Response('from paddleocr import PaddleOCR\nclass PaddlePDFParser:\n    pass\n', { status: 200 });
      }
      if (url.endsWith('/src/rag/vector_store.py')) {
        return new Response('import faiss\nclass FaissStore:\n    pass\n', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock;

    const ctx = await fetchGithubProjectContext('https://github.com/demo/leasing-dd', {
      settings: { companionUrl: 'http://127.0.0.1:8787', githubToken: '' },
    });
    expect(ctx.fetchMode).toBe('companion_zip');
    expect(ctx.sourceFileCount).toBe(2);
    expect(ctx.hasTests).toBe(true);
    expect(ctx.detectedDependencies).toEqual(
      expect.arrayContaining(['pandas', 'openpyxl', 'paddleocr', 'faiss']),
    );
    expect(ctx.originalTextDigest).toContain('已深度分析源码（2 个）');
  });

  it('refuses to silently degrade to README-only when anonymous GitHub API returns HTTP 403', async () => {
    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 }),
    );

    await expect(fetchGithubProjectContext('https://github.com/demo/cli-tool')).rejects.toThrow(
      /限流.*GitHub Personal Access Token|companion/i,
    );
  });

  it('detects outdated companion proxy (404 on /api/github/repo-tree) when direct GitHub API hits 403', async () => {
    globalThis.fetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:8787/api/github/repo-tree') {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
    });

    await expect(
      fetchGithubProjectContext('https://github.com/demo/cli-tool', {
        settings: { companionUrl: 'http://127.0.0.1:8787', githubToken: '' },
      }),
    ).rejects.toThrow(/旧版 companion 代理.*proxy_zero_deps\.py/);
  });

  it('throws instead of silently returning README-only when all selected source files fail to download', async () => {
    globalThis.fetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://api.github.com/repos/demo/only-readme-fail') {
        return new Response(
          JSON.stringify({
            default_branch: 'main',
            description: 'Demo repo',
            language: 'Python',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/git/trees/main?recursive=1')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'src/engine.py', type: 'blob' },
              { path: 'src/router.py', type: 'blob' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/README.md')) {
        return new Response('# Demo\nOnly README is reachable.', { status: 200 });
      }
      return new Response('Upstream error', { status: 502 });
    });

    await expect(fetchGithubProjectContext('https://github.com/demo/only-readme-fail')).rejects.toThrow(
      /已发现 2 个源码文件，但拉取源码原文均失败/,
    );
  });

  it('orchestrates 4-phase fetching -> JD-free codebase audit -> fact-locked blueprint -> resume draft without hallucinating JD frameworks', async () => {
    const sampleAudit = {
      projectPurpose: '基于事件总线与知识图谱的多 Agent 运维告警诊断与自愈系统。',
      verifiedTechStack: ['Python', 'FastAPI', 'NetworkX', 'Prometheus', 'Docker'],
      coreModules: [
        {
          module: '事件总线与多 Agent 编排引擎',
          files: ['python/core/event_bus.py', 'python/core/orchestrator.py'],
          actualImplementation: '自研发布-订阅 EventBus 协调 Monitor/RCA/Change/Heal 四个 Agent 协同流转，未引入外部 LangGraph 框架。',
        },
        {
          module: '服务依赖知识图谱与根因推理',
          files: ['python/core/knowledge_graph.py', 'python/agents/rca_agent.py'],
          actualImplementation: '维护微服务拓扑依赖图，结合时序异常告警沿上游传播路径做根因定位。',
        },
      ],
      engineeringHighlights: [
        '通过自研 EventBus 解耦监控、根因分析、变更核查与分级自愈 4 个 Agent',
        '分级自愈策略（L1-L3）限制高危变更并保留人工审批门禁',
      ],
      notImplementedBoundaries: [
        '仓库未使用 LangGraph 或 CrewAI 编排框架',
        '仓库未包含真实线上集群大流量指标或 A/B 实验数据',
      ],
      evidenceSummary: '仓库核心为自研 EventBus 驱动的四 Agent 编排与知识图谱根因定位，分级控制自愈风险。',
    };

    const sampleBlueprint = {
      storyArc:
        '围绕微服务告警风暴下人工跨组件排障慢的痛点，基于自研 EventBus 编排监控、根因分析、变更核查与分级自愈四个 Agent，借助服务拓扑知识图谱沿依赖链路定位故障根因，并用 L1-L3 分级审批控制线上自愈风险。',
      problemAndConstraints: '多组件微服务告警关联复杂、高危运维操作风险高，仓库为本地可复现多 Agent 架构，无真实大流量线上指标。',
      dataGrounding: {
        rawDataSources: ['Prometheus 时序指标与告警事件', '服务拓扑依赖关系配置'],
        labelOrEvalStrategy: '通过模拟故障事件注入与分级自愈状态机回放验证根因定位与安全拦截逻辑。',
        coldStartPath: '先跑通事件总线与只读告警诊断闭环，再逐步放开低风险自愈动作并保留高危审批拦截。',
      },
      evolutionStages: [
        {
          stage: '第一阶段：事件驱动编排与监控接入',
          triggerBottleneck: '单脚本轮询告警难以解耦监控、诊断与执行职责。',
          solutionDesign: '自研发布-订阅 EventBus 串联 Monitor/RCA/Change/Heal 四个 Agent 异步流转。',
          tradeoffAndGuardrail: '保持轻量无重框架依赖，但需严格约束事件状态边界防止循环触发。',
        },
        {
          stage: '第二阶段：拓扑知识图谱根因推理与分级自愈',
          triggerBottleneck: '告警风暴下仅看单点指标易把下游连带告警误判为根因。',
          solutionDesign: '基于拓扑依赖图做上游根因收敛，结合变更记录核查并按 L1-L3 分级控制自愈执行。',
          tradeoffAndGuardrail: '高危动作强制阻断转人工审批，优先保证变更安全。',
        },
      ],
      reproducibility: {
        inputOutputContract: '输入：告警事件与服务拓扑 -> EventBus 四 Agent 协作 -> 输出：根因结论与分级自愈建议。',
        keySteps: ['安装 Python 依赖', '启动 FastAPI 服务与 EventBus', '注入模拟告警验证 RCA 与分级拦截'],
        verificationProtocol: '通过模拟故障链路回放检查根因命中与高危操作拦截是否按预期触发。',
      },
      sanityChecks: [
        {
          assumption: '是否使用了 LangGraph 等外部编排框架？',
          realityRisk: '简历中虚构仓库未引入的框架会在源码核查时立刻穿帮。',
          mitigation: '严格对齐仓库真实代码，如实说明采用自研 EventBus 与分级状态流编排。',
        },
      ],
      reproducibleGuideMarkdown: '### 1. 业务流与输入输出样例\n输入 Prometheus 告警事件，输出根因路径与分级自愈计划。',
    };

    const sampleDraft = {
      suggestedName: '事件驱动多 Agent 智能运维自愈系统 (multi-agent-aiops)',
      background:
        '面向微服务告警风暴与跨组件故障排查场景的智能运维系统，串联监控感知、根因定位、变更核查与分级自愈流程，定位类似带分级安全把关的运维排障助手。',
      architecture: '在该项目中主要负责事件驱动编排架构、拓扑根因定位与分级自愈安全治理',
      challenges: [
        '独立负责多 Agent 协同主链路从 0 到 1 搭建，基于自研 EventBus 解耦监控、根因分析、变更核查与自愈执行模块，避免单脚本紧耦合和重复触发',
        '针对告警风暴下容易将下游连带告警误判为根因的顽疾，引入服务拓扑知识图谱结合近期变更记录做上游收敛定位，提升复杂链路排查清晰度',
        '建立 L1-L3 分级自愈与高危操作审批门禁机制，低风险故障自动处置、高危变更强制阻断转人工处理，并通过故障注入回放验证拦截稳定性',
      ],
      outcomes: [],
      techStack: ['Python', 'FastAPI', 'NetworkX', 'Prometheus', 'Docker'],
      metricsToVerify: ['面试前确认个人在仓库中的模块贡献范围及模拟回放用例数量'],
    };

    let llmCall = 0;
    const llmRequests: Array<{ system: string; user: string }> = [];

    globalThis.fetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'https://api.github.com/repos/bcefghj/multi-agent-aiops') {
        return new Response(
          JSON.stringify({
            default_branch: 'main',
            description: 'Event-driven multi-agent AIOps system',
            language: 'Python',
            topics: ['aiops', 'multi-agent'],
            stargazers_count: 15,
            forks_count: 4,
            created_at: '2025-02-01T00:00:00Z',
            pushed_at: '2025-11-10T00:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/git/trees/main?recursive=1')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'python/requirements.txt', type: 'blob' },
              { path: 'python/core/event_bus.py', type: 'blob' },
              { path: 'python/core/knowledge_graph.py', type: 'blob' },
              { path: 'python/core/orchestrator.py', type: 'blob' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/README.md')) {
        return new Response('# Multi-Agent AIOps\nEventBus + KnowledgeGraph multi-agent system.', { status: 200 });
      }
      if (url.endsWith('/python/requirements.txt')) {
        return new Response('fastapi\nnetworkx\nprometheus-client\n', { status: 200 });
      }
      if (url.endsWith('/python/core/event_bus.py')) {
        return new Response('class EventBus:\n    def publish(self, event): pass\n', { status: 200 });
      }
      if (url.endsWith('/python/core/knowledge_graph.py')) {
        return new Response('import networkx as nx\nclass ServiceKnowledgeGraph:\n    pass\n', { status: 200 });
      }
      if (url.endsWith('/python/core/orchestrator.py')) {
        return new Response('class Orchestrator:\n    def handle_alert(self, alert): pass\n', { status: 200 });
      }

      // 3 LLM calls: 1) JD-free codebase audit, 2) Blueprint, 3) Visiky Draft
      llmCall += 1;
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      llmRequests.push({
        system: body.messages[0]?.content ?? '',
        user: body.messages[1]?.content ?? '',
      });
      const payload =
        llmCall === 1 ? sampleAudit : llmCall === 2 ? sampleBlueprint : sampleDraft;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }), {
        status: 200,
      });
    });

    const jdWithLangGraph = {
      id: 'jd_langgraph',
      title: 'LangGraph Agent 研发工程师',
      company: '测试公司',
      salary: '',
      location: '',
      platform: 'other' as const,
      source: 'manual' as const,
      sourceUrl: '',
      rawText: '必须精通 LangGraph、CrewAI 与 Qdrant。',
      mustHaveSkills: ['LangGraph', 'Qdrant'],
      niceToHaveSkills: ['CrewAI'],
      domainKeywords: ['Agent'],
      responsibilities: ['使用 LangGraph 构建 Agent'],
      suggestedTrack: 'agent' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const phases: Array<'fetching' | 'auditing' | 'blueprint' | 'draft'> = [];
    const result = await generateProjectFromGithubRepoWithLlm(makeSettings(), {
      repoUrl: 'https://github.com/bcefghj/multi-agent-aiops',
      track: 'agent',
      resume: null,
      jd: jdWithLangGraph,
      writingStyle: 'visiky',
      onPhase: (p) => phases.push(p),
    });

    expect(phases).toEqual(['fetching', 'auditing', 'blueprint', 'draft']);
    expect(llmCall).toBe(3);

    // Stage 1 (Auditing): strictly JD-free so LangGraph/Qdrant from JD never contaminate codebase audit
    expect(llmRequests[0].system).toContain('源码事实审计卡');
    expect(llmRequests[0].user).not.toContain('Qdrant');
    expect(llmRequests[0].user).toContain('python/core/event_bus.py');

    // Stage 2 & 3 (Blueprint & Draft): strictly locked to verified tech stack whitelist & notImplementedBoundaries
    expect(llmRequests[1].user).toContain('已核实源码事实卡与技术栈白名单');
    expect(llmRequests[1].user).toContain('仓库未使用 LangGraph');
    expect(llmRequests[2].user).toContain('已核实源码事实卡与技术栈白名单');
    expect(result.githubContext.sourceFileCount).toBe(3);
    expect(result.githubAnalysis).toMatchObject({
      repoUrl: 'https://github.com/bcefghj/multi-agent-aiops',
      branch: 'main',
      fetchMode: 'github_api',
      totalRepoFiles: 5,
      docFiles: ['README.md', 'python/requirements.txt'],
      sourceFiles: [
        'python/core/event_bus.py',
        'python/core/knowledge_graph.py',
        'python/core/orchestrator.py',
      ],
      verifiedTechStack: ['Python', 'FastAPI', 'NetworkX', 'Prometheus', 'Docker'],
    });
    expect(result.githubAnalysis.coreModules).toHaveLength(2);
    expect(result.githubAnalysis.notImplementedBoundaries).toContain(
      '仓库未使用 LangGraph 或 CrewAI 编排框架',
    );
    expect(result.githubAnalysis.analyzedAt).toBeTruthy();
    expect(result.originalTextDigest).toContain('已深度分析源码（3 个）');
    expect(result.originalTextDigest).toContain('源码审计技术栈白名单');
    expect(result.draft.writingStyle).toBe('visiky');
    expect(computeRealismScore(lintProjectDraft(result.draft, result.suggestedName))).toBe(100);
  });
});
