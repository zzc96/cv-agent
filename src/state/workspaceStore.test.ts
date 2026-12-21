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

  it('keeps pending and confirmed decisions across repeat audits', () => {
    const demo = createDemoState();
    const pending = demo.projects[2];
    const reviewed = workspaceReducer(demo, {
      type: 'APPLY_PROJECT_AUDITS',
      audits: { [pending.id]: demo.projects[0].audit! },
    });
    expect(reviewed.projects[2].decision).toBe('pending');
    for (const decision of ['keep', 'drop'] as const) {
      const decided = workspaceReducer(reviewed, {
        type: 'SET_PROJECT_DECISION', projectId: pending.id, decision,
      });
      const repeated = workspaceReducer(decided, {
        type: 'APPLY_PROJECT_AUDITS', audits: { [pending.id]: pending.audit! },
      });
      expect(repeated.projects[2].decision).toBe(decision);
    }
  });

  it('retains old questions with a stale indicator after edits and target changes', () => {
    const demo = createDemoState();
    const project = demo.projects[0];
    const edited = workspaceReducer(demo, {
      type: 'UPDATE_PROJECT_DRAFT', projectId: project.id,
      draft: { ...project.optimizedDraft!, background: '新的项目背景' },
    });
    expect(edited.projects[0].interviewQAsStale).toBe(true);
    expect(edited.projects[0].interviewQAs).toEqual(project.interviewQAs);
    const refreshed = workspaceReducer(edited, {
      type: 'SET_PROJECT_INTERVIEW_QAS', projectId: project.id, qas: project.interviewQAs,
    });
    expect(refreshed.projects[0].interviewQAsStale).toBe(false);
    const other = { ...demo.jds[0], id: 'other' };
    const saved = workspaceReducer(refreshed, { type: 'ADD_JD', jd: other, select: false });
    expect(saved.tailoredDiff).toEqual(demo.tailoredDiff);
    const selected = workspaceReducer(saved, { type: 'SELECT_JD', id: other.id });
    expect(selected.tailoredDiff).toBeNull();
    expect(selected.projects[0].audit).toBeNull();
    expect(selected.projects[0].interviewQAsStale).toBe(true);
    expect(selected.projects[2].decision).toBe('pending');
  });

  it('removes old coach threads when importing a resume with reused project IDs', () => {
    const demo = createDemoState();
    demo.coachThreads = { __overall__: [], [demo.projects[0].id]: [] };
    const next = workspaceReducer(demo, {
      type: 'SET_ORIGINAL_RESUME', resume: demo.originalResume!, projects: demo.projects,
    });
    expect(next.coachThreads).toEqual({});
    expect(next.tailoredDiff).toBeNull();
  });

  it('does not attach a legacy template or an unrelated local model key to an imported backup', () => {
    const local = createInitialState();
    local.settings.apiKey = 'local-key';
    const backup = createDemoState();
    backup.layoutProfile.preservedDocxAvailable = true;
    backup.settings.apiBaseUrl = 'https://other.example/v1';
    const restored = workspaceReducer(local, { type: 'IMPORT_WORKSPACE', state: backup });
    expect(restored.layoutProfile.preservedDocxAvailable).toBe(false);
    expect(restored.settings.apiKey).toBe('');
    expect(restored.tailoredDiff).toEqual(backup.tailoredDiff);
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

  it('manages custom framework skills, pinning, disabling, and topic deletion cleanly', () => {
    let state = createInitialState();
    state = workspaceReducer(state, { type: 'TOGGLE_PIN_SKILL', skillId: 'ragflow' });
    expect(state.pinnedSkillIds).toEqual(['ragflow']);

    state = workspaceReducer(state, { type: 'TOGGLE_DISABLE_SKILL', skillId: 'ragflow' });
    expect(state.disabledSkillIds).toEqual(['ragflow']);
    expect(state.pinnedSkillIds).toEqual([]);

    state = workspaceReducer(state, {
      type: 'UPSERT_CUSTOM_SKILL',
      skill: {
        id: 'eino',
        name: 'CloudWeGo Eino',
        source: 'custom',
        versionNote: 'v0.3',
        docsHomeUrl: 'https://www.cloudwego.io/docs/eino/',
        repoUrl: 'https://github.com/cloudwego/eino',
        aliases: ['eino'],
        description: 'Eino compose workflow internals',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'eino_graph',
            title: 'Graph 与 Workflow 编排',
            keywords: ['compose', 'workflow'],
            sourceUrl: 'https://github.com/cloudwego/eino',
            internalsSummary: '强类型 DAG 编排与 Interrupt/Resume 检查点机制。',
            codeOrConfigAnchors: ['compose.Workflow'],
            resumeAngles: ['基于 Eino compose.Workflow 编排多步任务'],
            interviewProbes: ['Eino Graph 和 Workflow 的核心区别是什么？'],
          },
        ],
      },
    });
    expect(state.customSkills).toHaveLength(1);
    expect(state.customSkills[0].topics).toHaveLength(1);

    state = workspaceReducer(state, {
      type: 'REMOVE_CUSTOM_SKILL_TOPIC',
      skillId: 'eino',
      topicId: 'eino_graph',
    });
    expect(state.customSkills[0]?.topics ?? []).toHaveLength(0);

    state = workspaceReducer(state, { type: 'REMOVE_CUSTOM_SKILL', skillId: 'eino' });
    expect(state.customSkills).toHaveLength(0);

    // Legacy custom skill saved as deer_flow can have its topic deleted via canonical deerflow ID
    state = workspaceReducer(state, {
      type: 'UPSERT_CUSTOM_SKILL',
      skill: {
        id: 'deer_flow',
        name: 'deer-flow',
        source: 'custom',
        versionNote: 'legacy',
        docsHomeUrl: 'https://github.com/bytedance/deer-flow',
        repoUrl: 'https://github.com/bytedance/deer-flow',
        aliases: ['deer-flow'],
        description: 'legacy single topic',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'legacy_topic_1',
            title: '旧版单篇概览',
            keywords: ['deerflow'],
            sourceUrl: 'https://github.com/bytedance/deer-flow',
            internalsSummary: '旧版单篇概览',
            codeOrConfigAnchors: [],
            resumeAngles: [],
            interviewProbes: [],
          },
        ],
      },
    });
    state = workspaceReducer(state, {
      type: 'REMOVE_CUSTOM_SKILL_TOPIC',
      skillId: 'deerflow',
      topicId: 'legacy_topic_1',
    });
    expect(state.customSkills).toHaveLength(0);

    // Replace mode overwrites stale custom topics cleanly during rebuild
    state = workspaceReducer(state, {
      type: 'UPSERT_CUSTOM_SKILL',
      skill: {
        id: 'weknora',
        name: 'WeKnora',
        source: 'custom',
        versionNote: 'old',
        docsHomeUrl: 'https://weknora.weixin.qq.com/docs/',
        repoUrl: 'https://github.com/Tencent/WeKnora',
        aliases: ['weknora'],
        description: 'old custom',
        lastSyncedAt: '2026-12-16',
        topics: [
          {
            id: 'old_t1',
            title: '旧版代码片段卡片',
            keywords: ['weknora'],
            sourceUrl: '',
            internalsSummary: '旧内容',
            codeOrConfigAnchors: [],
            resumeAngles: [],
            interviewProbes: [],
          },
        ],
      },
    });
    state = workspaceReducer(state, { type: 'TOGGLE_PIN_SKILL', skillId: 'weknora' });
    state = workspaceReducer(state, {
      type: 'UPSERT_CUSTOM_SKILL',
      mode: 'replace',
      skill: {
        id: 'weknora',
        name: 'WeKnora',
        source: 'custom',
        versionNote: 'rebuilt',
        docsHomeUrl: 'https://weknora.weixin.qq.com/docs/',
        repoUrl: 'https://github.com/Tencent/WeKnora',
        aliases: ['weknora'],
        description: 'rebuilt custom',
        lastSyncedAt: '2026-12-17',
        topics: [
          {
            id: 'new_t1',
            title: '新版设计逻辑卡片',
            keywords: ['weknora'],
            sourceUrl: '',
            internalsSummary: '新公式内容',
            codeOrConfigAnchors: [],
            resumeAngles: [],
            interviewProbes: [],
          },
        ],
      },
    });
    expect(state.customSkills.find((s) => s.id === 'weknora')?.topics.map((t) => t.id)).toEqual([
      'new_t1',
    ]);

    // Clearing custom topics attached to a built-in skill with keepFlags preserves pin status
    state = workspaceReducer(state, {
      type: 'REMOVE_CUSTOM_SKILL',
      skillId: 'weknora',
      keepFlags: true,
    });
    expect(state.customSkills).toHaveLength(0);
    expect(state.pinnedSkillIds).toContain('weknora');
  });
});
