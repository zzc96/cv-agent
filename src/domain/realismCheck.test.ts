import { describe, expect, it } from 'vitest';
import { computeRealismScore, lintProjectDraft } from './realismCheck';
import type { ProjectStructuredDraft } from './types';

function makeGroundedDraft(
  overrides: Partial<ProjectStructuredDraft> = {},
): ProjectStructuredDraft {
  return {
    background:
      '面向客服与运维团队搭建内部技术文档问答系统，解决长手册和表格排障检索命中率低的问题。',
    architecture:
      '采用 BM25 + BGE 向量双路召回与 Rerank 精排，并对比纯 ReAct 基线改用前置意图路由以控制 P95 延迟与 Token 成本，超限时降级为只读检索兜底。',
    challenges: [
      '跨页 PDF 表格切分后上下文断裂，引入父子索引与表格结构化抽取，Recall@5 从 68% 提升至 84%。',
    ],
    outcomes: [
      '覆盖 3 个核心业务团队，平均首次排查耗时缩短 22% [待核实: 请确认实际统计口径]。',
    ],
    techStack: ['Python', 'FastAPI', 'BM25', 'Qdrant', 'BGE-Reranker'],
    metricsToVerify: ['平均首次排查耗时缩短 22% 的统计周期'],
    ...overrides,
  };
}

describe('realismCheck', () => {
  it('scores a grounded draft with concrete tradeoffs at 100', () => {
    const findings = lintProjectDraft(makeGroundedDraft(), '内部文档检索问答系统');
    expect(findings).toEqual([]);
    expect(computeRealismScore(findings)).toBe(100);
  });

  it('flags buzzword stacking when 6 or more hot buzzwords are stacked in one draft', () => {
    const bloated = makeGroundedDraft({
      architecture:
        '基于 RAG、多智能体 Agent、知识图谱、LoRA 微调、多模态、强化学习 RLHF 与联邦学习端到端赋能全链路，并对比基线控制延迟。',
    });
    const findings = lintProjectDraft(bloated, '多智能体全链路赋能平台');
    const ruleIds = findings.map((f) => f.ruleId);
    expect(ruleIds).toContain('buzzword_stacking');
    expect(computeRealismScore(findings)).toBeLessThan(90);
  });

  it('does not false-match English buzzword substrings like storage or average', () => {
    const draft = makeGroundedDraft({
      architecture:
        '使用对象 storage 存储离线特征快照，计算用户 7 日 average 点击率并与基线模型对比，控制 P99 延迟与成本。',
      techStack: ['Python', 'LightGBM', 'Storage', 'SQL'],
    });
    const findings = lintProjectDraft(draft, '点击率预估特征管道');
    expect(findings.some((f) => f.ruleId === 'buzzword_stacking')).toBe(false);
  });

  it('flags unverified extreme metrics but exempts claims tagged with [待核实] or [待确认]', () => {
    const unverified = makeGroundedDraft({
      outcomes: [
        '系统准确率达到 99.95%，彻底消除幻觉，业务吞吐提升 10倍。',
      ],
    });
    const unverifiedFindings = lintProjectDraft(unverified);
    expect(unverifiedFindings.some((f) => f.ruleId === 'unverified_extreme_metric')).toBe(true);

    const tagged = makeGroundedDraft({
      outcomes: [
        '核心路由命中率达到 99.9% [待核实: 请确认评测集样本量与定义]，查询吞吐提升 10倍 [待确认: 与旧单线程脚本对比]。',
      ],
    });
    const taggedFindings = lintProjectDraft(tagged);
    expect(taggedFindings.some((f) => f.ruleId === 'unverified_extreme_metric')).toBe(false);
  });

  it('flags vague verbs when lacking concrete mechanisms or baselines', () => {
    const vague = makeGroundedDraft({
      challenges: ['负责开发核心检索模块并参与优化，最终提升了性能，取得了良好效果。'],
    });
    const findings = lintProjectDraft(vague);
    expect(findings.some((f) => f.ruleId === 'vague_verb')).toBe(true);
  });

  it('flags missing_tradeoff and missing_grounding on hollow drafts and clamps score >= 0', () => {
    const hollow: ProjectStructuredDraft = {
      background: '做了一个系统',
      architecture: '使用了大模型和向量数据库搭建问答界面并部署上线。',
      challenges: [],
      outcomes: [],
      techStack: [],
      metricsToVerify: [],
    };
    const findings = lintProjectDraft(hollow);
    const ruleIds = new Set(findings.map((f) => f.ruleId));
    expect(ruleIds.has('missing_grounding')).toBe(true);
    expect(ruleIds.has('missing_tradeoff')).toBe(true);
    expect(computeRealismScore(findings)).toBeGreaterThanOrEqual(0);
    expect(computeRealismScore(findings)).toBeLessThan(80);
  });
});
