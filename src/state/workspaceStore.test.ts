import { describe, expect, it } from 'vitest';
import {
  createDemoState,
  createInitialState,
  loadWorkspaceState,
  saveWorkspaceState,
  workspaceReducer,
} from './workspaceStore';

describe('workspaceStore', () => {
  it('keeps drop_candidate projects in pending state until user explicitly confirms drop or keep', () => {
    let state = createInitialState();
    state = workspaceReducer(state, {
      type: 'ADD_PROJECT_BY_NAME',
      id: 'proj_old',
      name: '旧版学生成绩管理系统',
    });
    state = workspaceReducer(state, {
      type: 'ADD_PROJECT_BY_NAME',
      id: 'proj_agent',
      name: '工单诊断 Agent 编排平台',
    });

    // Apply audit recommending drop_candidate on proj_old and keep on proj_agent
    state = workspaceReducer(state, {
      type: 'APPLY_PROJECT_AUDITS',
      audits: {
        proj_old: {
          recommendation: 'drop_candidate',
          fitScore: 15,
          rationale: '与 AI/Agent 岗位无关。',
          riskIfKept: '稀释简历专业度。',
          suggestedAngle: '建议剔除。',
        },
        proj_agent: {
          recommendation: 'keep',
          fitScore: 91,
          rationale: '高度匹配目标岗位。',
          riskIfKept: '需核实延迟与成功率指标。',
          suggestedAngle: '突出工具调用失败降级与轨迹评测。',
        },
      },
    });

    const oldProject = state.projects.find((p) => p.id === 'proj_old');
    const agentProject = state.projects.find((p) => p.id === 'proj_agent');
    expect(oldProject?.decision).toBe('pending');
    expect(agentProject?.decision).toBe('keep');

    // Explicit user confirmation drops proj_old
    state = workspaceReducer(state, {
      type: 'SET_PROJECT_DECISION',
      projectId: 'proj_old',
      decision: 'drop',
    });
    expect(state.projects.find((p) => p.id === 'proj_old')?.decision).toBe('drop');
  });

  it('auto-lints project drafts on UPDATE_PROJECT_DRAFT', () => {
    let state = createInitialState();
    state = workspaceReducer(state, {
      type: 'ADD_PROJECT_BY_NAME',
      id: 'p1',
      name: '客服知识库问答',
    });

    state = workspaceReducer(state, {
      type: 'UPDATE_PROJECT_DRAFT',
      projectId: 'p1',
      draft: {
        background: '搭建企业内部问答助手，覆盖售后团队日常排障查询场景。',
        architecture: '接入大模型与向量数据库并部署上线。',
        challenges: ['负责开发问答链路，提升了性能。'],
        outcomes: ['彻底消除幻觉，准确率 100%。'],
        techStack: ['Python'],
        metricsToVerify: [],
      },
    });

    const updated = state.projects.find((p) => p.id === 'p1');
    const ruleIds = new Set(updated?.realismFindings.map((f) => f.ruleId));
    expect(ruleIds.has('unverified_extreme_metric')).toBe(true);
    expect(ruleIds.has('missing_tradeoff')).toBe(true);
    expect(ruleIds.has('vague_verb')).toBe(true);
  });

  it('builds a rich offline demo state and preserves user LLM settings on LOAD_DEMO', () => {
    const demo = createDemoState();
    expect(demo.originalResume).not.toBeNull();
    expect(demo.projects).toHaveLength(3);
    expect(demo.projects.some((p) => p.decision === 'pending' && p.audit?.recommendation === 'drop_candidate')).toBe(true);
    expect(demo.projects.some((p) => p.optimizedDraft !== null && p.interviewQAs.length >= 2)).toBe(true);
    const demoRag = demo.projects.find((p) => p.id === 'demo_proj_rag');
    expect(demoRag?.realismFindings).toEqual([]);
    expect(demo.jds).toHaveLength(1);

    const withKey = workspaceReducer(createInitialState(), {
      type: 'UPDATE_SETTINGS',
      patch: { apiKey: 'sk-keep-me' },
    });
    const afterDemo = workspaceReducer(withKey, { type: 'LOAD_DEMO' });
    expect(afterDemo.settings.apiKey).toBe('sk-keep-me');
    expect(afterDemo.projects).toHaveLength(3);
  });

  it('safely loads and saves when localStorage is unavailable in Node test environment', () => {
    const state = loadWorkspaceState();
    expect(state.version).toBe(1);
    expect(() => saveWorkspaceState(state)).not.toThrow();
  });
});
