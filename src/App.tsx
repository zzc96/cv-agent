import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { InterviewCoachStep } from './components/InterviewCoachStep';
import { JdManagerStep } from './components/JdManagerStep';
import { KnowledgeBaseModal } from './components/KnowledgeBaseModal';
import { ProjectWorkbenchStep } from './components/ProjectWorkbenchStep';
import { ResumeDiffExportStep } from './components/ResumeDiffExportStep';
import { ResumeIntakeStep } from './components/ResumeIntakeStep';
import { SettingsModal } from './components/SettingsModal';
import { TopBar } from './components/TopBar';
import { mergeFrameworkSkills } from './domain/frameworkSkills';
import type { WorkspaceState } from './domain/types';
import { downloadTextFile, exportWorkspaceJson } from './services/exportResume';
import { checkCompanionHealth, type CompanionHealth } from './services/jdExtractor';
import { clearOriginalSourceFile, loadOriginalSourceFile, matchesSource } from './services/sourceFileStore';
import {
  loadWorkspaceState,
  saveWorkspaceState,
  workspaceReducer,
} from './state/workspaceStore';

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

const DEFAULT_COMPANION_HEALTH: CompanionHealth = {
  online: false,
  playwrightAvailable: false,
  browserOpen: false,
  currentUrl: null,
};

export default function App() {
  const [state, dispatch] = useReducer(workspaceReducer, undefined, loadWorkspaceState);
  const [workspaceKey, setWorkspaceKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  const [projectSelectedId, setProjectSelectedId] = useState<string | null>(
    () => state.projects[0]?.id ?? null,
  );
  const [interviewSelectedId, setInterviewSelectedId] = useState<string | null>(
    () => state.projects.find((p) => p.decision === 'keep')?.id ?? null,
  );
  const [companionHealth, setCompanionHealth] = useState<CompanionHealth>(DEFAULT_COMPANION_HEALTH);
  const [checkingCompanion, setCheckingCompanion] = useState(false);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const mergedSkills = useMemo(
    () => mergeFrameworkSkills(state.customSkills),
    [state.customSkills],
  );
  const skillContext = useMemo(
    () => ({
      skills: mergedSkills,
      pinnedSkillIds: state.pinnedSkillIds,
      disabledSkillIds: state.disabledSkillIds,
    }),
    [mergedSkills, state.pinnedSkillIds, state.disabledSkillIds],
  );
  const totalSkillTopicsCount = useMemo(
    () => mergedSkills.reduce((acc, s) => acc + s.topics.length, 0),
    [mergedSkills],
  );
  const activePinnedSkillNames = useMemo(
    () =>
      mergedSkills
        .filter(
          (skill) =>
            state.pinnedSkillIds.includes(skill.id) &&
            !state.disabledSkillIds.includes(skill.id) &&
            skill.topics.length > 0,
        )
        .map((skill) => skill.name),
    [mergedSkills, state.pinnedSkillIds, state.disabledSkillIds],
  );

  useEffect(() => {
    saveWorkspaceState(state);
  }, [state]);

  useEffect(() => {
    const layout = state.layoutProfile;
    if (!layout.preservedDocxAvailable && !layout.preservedPdfAvailable) return;
    let cancelled = false;
    void loadOriginalSourceFile().then((stored) => {
      if (cancelled) return;
      if (!matchesSource(stored, layout.sourceFormat, layout.sourceFileName, layout.sourceId)) {
        dispatch({
          type: 'UPDATE_LAYOUT_PROFILE',
          patch: { preservedDocxAvailable: false, preservedPdfAvailable: false },
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state.layoutProfile]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [state.activeStep]);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshCompanionHealth = useCallback(async () => {
    setCheckingCompanion(true);
    try {
      const health = await checkCompanionHealth(state.settings.companionUrl);
      setCompanionHealth(health);
    } finally {
      setCheckingCompanion(false);
    }
  }, [state.settings.companionUrl]);

  useEffect(() => {
    void refreshCompanionHealth();
  }, [refreshCompanionHealth]);

  const pendingDropCount = state.projects.filter((p) => p.decision === 'pending').length;
  const activeJd = state.jds.find((jd) => jd.id === state.activeJdId) ?? null;
  const llmConfigured = Boolean(
    state.settings.apiBaseUrl.trim() &&
      state.settings.model.trim() &&
      (state.settings.apiKey.trim() ||
        /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(state.settings.apiBaseUrl.trim())),
  );

  function handleLoadDemo() {
    const hasWork = state.originalResume || state.projects.length || state.jds.length || Object.keys(state.coachThreads).length;
    if (hasWork && !window.confirm('加载示例会替换当前简历、项目、岗位和面试记录。继续吗？')) return;
    setWorkspaceKey((key) => key + 1);
    void clearOriginalSourceFile();
    dispatch({ type: 'LOAD_DEMO' });
    setProjectSelectedId('demo_proj_rag');
    setInterviewSelectedId('demo_proj_rag');
    notify('已加载完整示例简历、目标 JD、待确认剔除项目与面试题库（可离线体验）。', 'success');
  }

  function handleExportWorkspace() {
    const json = exportWorkspaceJson(state, { includeApiKey: false });
    const nameSlug = (state.originalResume?.profile.name || 'cv_agent').replace(/\s+/g, '_');
    downloadTextFile(`${nameSlug}_workspace.json`, json, 'application/json;charset=utf-8');
    notify('已下载工作台 JSON 备份（不包含 API Key）。', 'success');
  }

  function handleImportWorkspace(imported: WorkspaceState) {
    setWorkspaceKey((key) => key + 1);
    dispatch({ type: 'IMPORT_WORKSPACE', state: imported });
    setProjectSelectedId(imported.projects[0]?.id ?? null);
    setInterviewSelectedId(imported.projects.find((p) => p.decision === 'keep')?.id ?? null);
  }

  function handleGoToInterview(projectId: string) {
    setInterviewSelectedId(projectId);
    dispatch({ type: 'SET_STEP', step: 'interview' });
  }

  return (
    <div className="min-h-screen bg-[#faf9f6] text-[#171717]">
      <TopBar
        activeStep={state.activeStep}
        onSelectStep={(step) => dispatch({ type: 'SET_STEP', step })}
        targetTrack={state.targetTrack}
        onSelectTrack={(track) => dispatch({ type: 'SET_TRACK', track })}
        pendingDropCount={pendingDropCount}
        activeJdTitle={activeJd?.title ?? null}
        hasResume={Boolean(state.originalResume)}
        companionOnline={companionHealth.online}
        checkingCompanion={checkingCompanion}
        onRefreshCompanion={() => void refreshCompanionHealth()}
        onLoadDemo={handleLoadDemo}
        onOpenKnowledgeBase={() => setKbOpen(true)}
        pinnedSkillCount={activePinnedSkillNames.length}
        pinnedSkillNames={activePinnedSkillNames}
        totalSkillTopicsCount={totalSkillTopicsCount}
        onOpenSettings={() => setSettingsOpen(true)}
        llmConfigured={llmConfigured}
        magpieWebUrl={state.settings.magpieWebUrl}
      />

      {/* Floating Toast Notification */}
      {toast && (
        <div className="no-print fixed right-4 bottom-4 z-[70] max-w-md">
          <div
            role="status"
            className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs shadow-lg ${
              toast.tone === 'success'
                ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]'
                : toast.tone === 'error'
                  ? 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
                  : 'border-[#e5e5e0] bg-white text-[#171717]'
            }`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : toast.tone === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0f766e]" />
            )}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
              aria-label="关闭通知"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Step Workspace */}
      <main key={workspaceKey} className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {state.activeStep === 'intake' && (
          <ResumeIntakeStep
            resume={state.originalResume}
            projects={state.projects}
            layoutProfile={state.layoutProfile}
            settings={state.settings}
            onSetResume={(resume, projects, layoutProfile) => {
              dispatch({ type: 'SET_ORIGINAL_RESUME', resume, projects, layoutProfile });
              setProjectSelectedId(projects[0]?.id ?? null);
              setInterviewSelectedId(projects[0]?.id ?? null);
            }}
            onUpdateProfile={(patch) => dispatch({ type: 'UPDATE_RESUME_PROFILE', patch })}
            onUpdateResumeDoc={(patch) => dispatch({ type: 'UPDATE_RESUME_DOC', patch })}
            onLoadDemo={handleLoadDemo}
            onNavigate={(step) => dispatch({ type: 'SET_STEP', step })}
            onOpenSettings={() => setSettingsOpen(true)}
            onNotify={notify}
          />
        )}

        {state.activeStep === 'jd' && (
          <JdManagerStep
            targetTrack={state.targetTrack}
            onSelectTrack={(track) => dispatch({ type: 'SET_TRACK', track })}
            jds={state.jds}
            activeJdId={state.activeJdId}
            settings={state.settings}
            companionHealth={companionHealth}
            onCheckCompanion={refreshCompanionHealth}
            onAddJd={(jd, select) => dispatch({ type: 'ADD_JD', jd, select })}
            onSelectJd={(id) => dispatch({ type: 'SELECT_JD', id })}
            onRemoveJd={(id) => dispatch({ type: 'REMOVE_JD', id })}
            onNavigate={(step) => dispatch({ type: 'SET_STEP', step })}
            onNotify={notify}
          />
        )}

        {state.activeStep === 'projects' && (
          <ProjectWorkbenchStep
            projects={state.projects}
            selectedProjectId={projectSelectedId}
            onSelectProject={setProjectSelectedId}
            resume={state.originalResume}
            activeJd={activeJd}
            targetTrack={state.targetTrack}
            settings={state.settings}
            skillContext={skillContext}
            onTogglePinSkill={(skillId) => dispatch({ type: 'TOGGLE_PIN_SKILL', skillId })}
            onOpenKnowledgeBase={() => setKbOpen(true)}
            onAddProjectByName={(payload) => dispatch({ type: 'ADD_PROJECT_BY_NAME', ...payload })}
            onUpdateProjectMeta={(projectId, patch) =>
              dispatch({ type: 'UPDATE_PROJECT_META', projectId, patch })
            }
            onRemoveProject={(projectId) => dispatch({ type: 'REMOVE_PROJECT', projectId })}
            onApplyAudits={(audits) => dispatch({ type: 'APPLY_PROJECT_AUDITS', audits })}
            onSetDecision={(projectId, decision) =>
              dispatch({ type: 'SET_PROJECT_DECISION', projectId, decision })
            }
            onUpdateDraft={(projectId, draft, blueprint) =>
              dispatch({ type: 'UPDATE_PROJECT_DRAFT', projectId, draft, blueprint })
            }
            onUpdateBlueprint={(projectId, blueprint) =>
              dispatch({ type: 'UPDATE_PROJECT_BLUEPRINT', projectId, blueprint })
            }
            onGoToInterview={handleGoToInterview}
            onNavigate={(step) => dispatch({ type: 'SET_STEP', step })}
            onNotify={notify}
          />
        )}

        {state.activeStep === 'export' && (
          <ResumeDiffExportStep
            state={state}
            onExportWorkspace={handleExportWorkspace}
            onSetTailoredDiff={(diff) => dispatch({ type: 'SET_TAILORED_DIFF', diff })}
            onUpdateLayoutProfile={(patch) => dispatch({ type: 'UPDATE_LAYOUT_PROFILE', patch })}
            onNavigate={(step) => dispatch({ type: 'SET_STEP', step })}
            onNotify={notify}
          />
        )}

        {state.activeStep === 'interview' && (
          <InterviewCoachStep
            projects={state.projects}
            tailoredDiff={state.tailoredDiff}
            selectedProjectId={interviewSelectedId}
            onSelectProject={setInterviewSelectedId}
            resume={state.originalResume}
            activeJd={activeJd}
            targetTrack={state.targetTrack}
            settings={state.settings}
            skillContext={skillContext}
            onOpenKnowledgeBase={() => setKbOpen(true)}
            coachMode={state.coachMode}
            onSetCoachMode={(mode) => dispatch({ type: 'SET_COACH_MODE', mode })}
            coachThreads={state.coachThreads}
            onSetProjectQAs={(projectId, qas) =>
              dispatch({ type: 'SET_PROJECT_INTERVIEW_QAS', projectId, qas })
            }
            onSetProjectSpokenPitch={(projectId, pitch) =>
              dispatch({ type: 'SET_PROJECT_SPOKEN_PITCH', projectId, pitch })
            }
            onAppendCoachMessage={(threadKey, message) =>
              dispatch({ type: 'APPEND_COACH_MESSAGE', threadKey, message })
            }
            onClearCoachThread={(threadKey) =>
              dispatch({ type: 'CLEAR_COACH_THREAD', threadKey })
            }
            onNotify={notify}
          />
        )}
      </main>

      <KnowledgeBaseModal
        open={kbOpen}
        onClose={() => setKbOpen(false)}
        settings={state.settings}
        customSkills={state.customSkills}
        pinnedSkillIds={state.pinnedSkillIds}
        disabledSkillIds={state.disabledSkillIds}
        onUpsertCustomSkill={(skill, mode) =>
          dispatch({ type: 'UPSERT_CUSTOM_SKILL', skill, mode })
        }
        onRemoveCustomSkill={(skillId, keepFlags) =>
          dispatch({ type: 'REMOVE_CUSTOM_SKILL', skillId, keepFlags })
        }
        onRemoveCustomTopic={(skillId, topicId) =>
          dispatch({ type: 'REMOVE_CUSTOM_SKILL_TOPIC', skillId, topicId })
        }
        onTogglePinSkill={(skillId) => dispatch({ type: 'TOGGLE_PIN_SKILL', skillId })}
        onToggleDisableSkill={(skillId) => dispatch({ type: 'TOGGLE_DISABLE_SKILL', skillId })}
        onNotify={notify}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={state.settings}
        onUpdateSettings={(patch) => dispatch({ type: 'UPDATE_SETTINGS', patch })}
        companionHealth={companionHealth}
        onCheckCompanion={refreshCompanionHealth}
        onExportWorkspace={handleExportWorkspace}
        onImportWorkspace={handleImportWorkspace}
        onResetWorkspace={() => {
          void clearOriginalSourceFile();
          setWorkspaceKey((key) => key + 1);
          dispatch({ type: 'RESET_WORKSPACE' });
          setProjectSelectedId(null);
          setInterviewSelectedId(null);
        }}
        onNotify={notify}
      />
    </div>
  );
}
