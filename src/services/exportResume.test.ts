import { needsVerification } from '../domain/resumeContent';
import { parseResumeHeuristically } from './resumeParser';
import { describe, expect, it } from 'vitest';
import { createDemoState, workspaceReducer } from '../state/workspaceStore';
import {
  buildProjectDiffSummary,
  exportWorkspaceJson,
  formatStructuredDraftToMarkdown,
  renderResumeMarkdown,
} from './exportResume';

describe('exportResume', () => {
  it('renders only projects with decision === keep into Markdown and omits drop/pending projects', () => {
    let state = createDemoState();
    // Demo state starts with demo_proj_crud in 'pending'; confirm drop on it and check both states.
    const mdWhilePending = renderResumeMarkdown(state);
    expect(mdWhilePending).toContain('企业级工单与文档智能检索问答系统');
    expect(mdWhilePending).toContain('电商搜索相关性排序与长尾 Query 改写');
    expect(mdWhilePending).not.toContain('校园二手书交易小程序');

    state = workspaceReducer(state, {
      type: 'SET_PROJECT_DECISION',
      projectId: 'demo_proj_crud',
      decision: 'drop',
    });
    const mdAfterDrop = renderResumeMarkdown(state);
    expect(mdAfterDrop).not.toContain('校园二手书交易小程序');
    expect(mdAfterDrop).toContain('## 个人总结');
    expect(mdAfterDrop).toContain('## 专业技能');
    expect(mdAfterDrop).toContain('## 核心项目经历');
  });

  it('builds accurate before/after diff summary for optimized vs untouched projects', () => {
    const state = createDemoState();
    const optimized = state.projects.find((p) => p.id === 'demo_proj_rag');
    const untouched = state.projects.find((p) => p.id === 'demo_proj_search');
    expect(optimized).toBeDefined();
    expect(untouched).toBeDefined();

    const diffOptimized = buildProjectDiffSummary(optimized!);
    expect(diffOptimized.changed).toBe(true);
    expect(diffOptimized.before).toContain('基于向量库和大模型搭建');
    expect(diffOptimized.after).toContain('确定性路由');

    const diffUntouched = buildProjectDiffSummary(untouched!);
    expect(diffUntouched.changed).toBe(false);
  });

  it('renders offline titles once, preserving real content that starts with the title', () => {
    const state = createDemoState();
    state.projects = parseResumeHeuristically('林一\n项目经历\n1. 检索优化 | 2023-2024\n检索优化 采用双路召回。').projects;
    expect(state.projects).toHaveLength(1);
    const md = renderResumeMarkdown(state);
    expect(md.match(/2023-2024/g)).toHaveLength(1);
    expect(md).toContain('检索优化 采用双路召回。');
  });

  it('keeps private writing instructions out of a name-only project and its diff', () => {
    const next = workspaceReducer(createDemoState(), {
      type: 'ADD_PROJECT_BY_NAME', name: '检索测试', userHint: '内部改写提示',
    });
    const md = renderResumeMarkdown(next);
    expect(md).toContain('检索测试');
    expect(md).not.toContain('内部改写提示');
    expect(buildProjectDiffSummary(next.projects.at(-1)!)).toMatchObject({ after: '', changed: true });
  });

  it('checks unstructured text and nonempty verification notes without publishing notes', () => {
    const demo = createDemoState();
    const project = demo.projects[1];
    project.originalText = '覆盖范围【待确认】';
    expect(needsVerification(project)).toBe(true);
    project.optimizedDraft = {
      background: '线上检索', architecture: '', challenges: [], outcomes: [], techStack: [],
      metricsToVerify: ['  '],
    };
    expect(needsVerification(project)).toBe(false);
    project.optimizedDraft.metricsToVerify = ['核对离线测试样本'];
    expect(needsVerification(project)).toBe(true);
    expect(renderResumeMarkdown(demo)).not.toContain('核对离线测试样本');
    // Demo project blueprint is study/interview-only and must never leak into exported Markdown
    expect(demo.projects[0].blueprint).toBeDefined();
    expect(renderResumeMarkdown(demo)).not.toContain('Day-1 先以只读检索模式上线');
  });

  it('redacts settings.apiKey in JSON backup by default and allows opt-in inclusion', () => {
    const state = workspaceReducer(createDemoState(), {
      type: 'UPDATE_SETTINGS',
      patch: { apiKey: 'sk-live-do-not-leak' },
    });

    const redacted = JSON.parse(exportWorkspaceJson(state)) as {
      settings: { apiKey: string };
    };
    expect(redacted.settings.apiKey).toBe('');

    const included = JSON.parse(
      exportWorkspaceJson(state, { includeApiKey: true }),
    ) as {
      settings: { apiKey: string };
    };
    expect(included.settings.apiKey).toBe('sk-live-do-not-leak');
  });

  it('formats visiky writingStyle drafts cleanly as 项目描述 + 主要工作 (1./2./3.) without five-section labels or techStack wall', () => {
    const md = formatStructuredDraftToMarkdown({
      writingStyle: 'visiky',
      background: '面向研发团队的内部文档问答工具，定位类似内部版知识库排障助手。',
      architecture: '在该项目中主要负责混合检索建设以及工程治理',
      challenges: [
        '1. 独立负责检索链路从 0 到 1 搭建，攻克跨页参数表丢失表头的顽疾',
        '主导混合检索与精排优化，结合 BM25 与 BGE-M3 解决报错码漏检并增加低分降级',
      ],
      outcomes: [],
      techStack: ['Python', 'Qdrant', 'BM25', 'BGE-M3'],
      metricsToVerify: [],
    });

    expect(md).toContain('**项目描述**：面向研发团队的内部文档问答工具');
    expect(md).toContain('**主要工作**：在该项目中主要负责混合检索建设以及工程治理');
    expect(md).toContain('\n1. 独立负责检索链路从 0 到 1 搭建');
    expect(md).toContain('\n2. 主导混合检索与精排优化');
    expect(md).not.toContain('**核心架构与方案**');
    expect(md).not.toContain('**量化成果**');
    expect(md).not.toContain('**技术栈**');
  });

  it('formats modular writingStyle drafts as 项目概述 + bold module bullets without separate techStack wall and never leaks spokenPitch', () => {
    const md = formatStructuredDraftToMarkdown({
      writingStyle: 'modular',
      background: '针对传统 FAQ 客服长尾命中率低与常规 RAG 幻觉严重的痛点，设计并实现了 Adaptive-RAG 客服系统。',
      architecture: '',
      challenges: [
        '- **架构设计：** 基于 LangGraph 搭建状态机与四路复杂度路由，100 条测试集准确率 97%。',
        '检索优化：实现 BM25 与 bge-small 混合检索并经 RRF + bge-reranker-base 精排，P@1 76.9%→89.2%。',
      ],
      outcomes: [],
      techStack: ['Python', 'LangGraph', 'BM25', 'bge-reranker-base'],
      metricsToVerify: [],
    });

    expect(md).toContain('**项目概述**：针对传统 FAQ 客服长尾命中率低');
    expect(md).toContain('\n- **架构设计：** 基于 LangGraph 搭建状态机与四路复杂度路由');
    expect(md).toContain('\n- **检索优化：** 实现 BM25 与 bge-small 混合检索');
    expect(md).not.toContain('**核心架构与方案**');
    expect(md).not.toContain('**量化成果**');
    expect(md).not.toContain('**技术栈**');

    const demo = createDemoState();
    demo.projects[0].spokenPitch = {
      fullScript: 'PRIVATE_SPOKEN_PITCH_DO_NOT_EXPORT',
      sections: {
        background: 'b',
        coreProblem: 'p',
        solution: 's',
        engineeringGuarantee: 'e',
        resultsAndLimitation: 'r',
      },
      timeCompressionTip: 'tip',
      selfCheckItems: [],
      moduleProbes: [],
      generatedAt: '2026-12-24T00:00:00Z',
    };
    expect(renderResumeMarkdown(demo)).not.toContain('PRIVATE_SPOKEN_PITCH_DO_NOT_EXPORT');
  });
});
