import {
  BookOpen,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  FileDiff,
  FileText,
  FlaskConical,
  Layers,
  MessageSquareText,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { TRACK_LIST } from '../domain/tracks';
import type { TargetTrackId, WorkspaceStep } from '../domain/types';

interface TopBarProps {
  activeStep: WorkspaceStep;
  onSelectStep: (step: WorkspaceStep) => void;
  targetTrack: TargetTrackId;
  onSelectTrack: (track: TargetTrackId) => void;
  pendingDropCount: number;
  activeJdTitle: string | null;
  hasResume: boolean;
  companionOnline: boolean;
  checkingCompanion: boolean;
  onRefreshCompanion: () => void;
  onLoadDemo: () => void;
  onOpenKnowledgeBase: () => void;
  pinnedSkillCount: number;
  pinnedSkillNames?: string[];
  totalSkillTopicsCount: number;
  onOpenSettings: () => void;
  llmConfigured: boolean;
  magpieWebUrl: string;
}

const STEP_ITEMS: Array<{
  id: WorkspaceStep;
  num: number;
  label: string;
  icon: typeof FileText;
}> = [
  { id: 'intake', num: 1, label: '原始简历', icon: FileText },
  { id: 'jd', num: 2, label: '岗位与JD', icon: Briefcase },
  { id: 'projects', num: 3, label: '项目重构', icon: Layers },
  { id: 'export', num: 4, label: '对比导出', icon: FileDiff },
  { id: 'interview', num: 5, label: '面试私教', icon: MessageSquareText },
];

export function TopBar({
  activeStep,
  onSelectStep,
  targetTrack,
  onSelectTrack,
  pendingDropCount,
  activeJdTitle,
  hasResume,
  companionOnline,
  checkingCompanion,
  onRefreshCompanion,
  onLoadDemo,
  onOpenKnowledgeBase,
  pinnedSkillCount,
  pinnedSkillNames = [],
  totalSkillTopicsCount,
  onOpenSettings,
  llmConfigured,
  magpieWebUrl,
}: TopBarProps) {
  const safeMagpieHref = /^https?:\/\//i.test(magpieWebUrl.trim())
    ? magpieWebUrl.trim()
    : 'http://127.0.0.1:3430';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-[#e5e5e0] bg-[#ffffff]/95 backdrop-blur-xs">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
        {/* Row 1: Brand + Target Track + Utility actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#0f766e]/20 bg-[#0f766e] text-xs font-semibold tracking-tight text-white">
              CV
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-[#171717]">CV Agent</h1>
                <span className="hidden rounded border border-[#e5e5e0] bg-[#faf9f6] px-1.5 py-0.5 text-[11px] font-medium text-[#57534e] sm:inline-block">
                  技术简历重构与面试工作台
                </span>
              </div>
            </div>
          </div>

          {/* Quick target track selector */}
          <div
            className="hidden items-center gap-1 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-0.5 lg:flex"
            role="radiogroup"
            aria-label="目标技术方向"
          >
            {TRACK_LIST.map((track) => {
              const selected = track.id === targetTrack;
              return (
                <button
                  key={track.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectTrack(track.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[#0f766e] text-white shadow-xs'
                      : 'text-[#57534e] hover:bg-white hover:text-[#171717]'
                  }`}
                  title={track.label}
                >
                  {track.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshCompanion}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1.5 text-xs text-[#57534e] transition-colors hover:border-[#d6d3cd] hover:text-[#171717]"
              title={
                companionOnline
                  ? '本地 Python 辅助服务在线（点击刷新）'
                  : '本地 Python 辅助服务未连接（可选，点击重试）'
              }
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  companionOnline ? 'bg-[#047857]' : 'bg-[#a8a29e]'
                }`}
              />
              <span className="hidden sm:inline">
                {companionOnline ? '本地服务在线' : '本地服务离线'}
              </span>
              <RefreshCw className={`h-3 w-3 ${checkingCompanion ? 'animate-spin' : ''}`} />
            </button>

            <a
              href={safeMagpieHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#0f766e]/30 bg-[#0f766e]/5 px-2.5 py-1.5 text-xs font-medium text-[#0f766e] transition-colors hover:bg-[#0f766e]/10"
              title={`打开 Magpie Web 面板登录 WorkBuddy / Trae 等插件（${safeMagpieHref}，可在模型配置中修改地址）`}
            >
              <span>Magpie 面板</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={onOpenKnowledgeBase}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                pinnedSkillCount > 0
                  ? 'border-[#0f766e] bg-[#0f766e]/10 text-[#0f766e]'
                  : 'border-[#e5e5e0] bg-white text-[#171717] hover:border-[#0f766e]/40 hover:text-[#0f766e]'
              }`}
              title={
                pinnedSkillNames.length > 0
                  ? `管理官方框架技术知识库 Skills（当前共 ${totalSkillTopicsCount} 篇源码/文档原理，已固定挂载：${pinnedSkillNames.join('、')}）`
                  : `管理官方框架技术知识库 Skills（当前共 ${totalSkillTopicsCount} 篇源码/文档原理，已固定挂载 ${pinnedSkillCount} 个）`
              }
            >
              <BookOpen className="h-3.5 w-3.5 text-[#0f766e]" />
              <span>技术知识库</span>
              <span className="rounded bg-[#faf9f6] px-1 py-0.5 font-mono text-[10px] text-[#57534e]">
                {pinnedSkillCount > 0 ? `已固定 ${pinnedSkillCount}` : `${totalSkillTopicsCount}篇`}
              </span>
            </button>

            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171717] transition-colors hover:bg-[#faf9f6]"
            >
              <FlaskConical className="h-3.5 w-3.5 text-[#0f766e]" />
              <span className="hidden sm:inline">加载示例</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#171717] bg-[#171717] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#292524]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>模型配置</span>
              <span
                className={`ml-0.5 h-1.5 w-1.5 rounded-full ${
                  llmConfigured ? 'bg-[#34d399]' : 'bg-[#fbbf24]'
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Row 2: 5 numbered workflow step tabs + compact mobile track selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f0efea] py-2">
          <nav className="flex flex-1 items-center gap-1 overflow-x-auto" aria-label="工作台步骤">
            {STEP_ITEMS.map((step) => {
              const Icon = step.icon;
              const isActive = activeStep === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[#0f766e]/10 text-[#0f766e] ring-1 ring-[#0f766e]/30'
                      : 'text-[#57534e] hover:bg-[#faf9f6] hover:text-[#171717]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>
                    {step.num}. {step.label}
                  </span>

                  {step.id === 'intake' && hasResume && (
                    <CheckCircle2 className="h-3 w-3 text-[#047857]" aria-label="已导入简历" />
                  )}

                  {step.id === 'jd' && activeJdTitle && (
                    <span
                      className="max-w-[92px] truncate rounded bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] font-medium text-[#047857]"
                      title={`当前目标 JD：${activeJdTitle}`}
                    >
                      已选 JD
                    </span>
                  )}

                  {step.id === 'projects' && pendingDropCount > 0 && (
                    <span
                      className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#b45309] px-1 text-[10px] font-semibold text-white"
                      title={`${pendingDropCount} 个项目待你确认去留`}
                    >
                      {pendingDropCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact track selector for smaller viewports */}
          <div className="flex items-center gap-1.5 lg:hidden">
            <label htmlFor="mobile-track-select" className="text-[11px] text-[#57534e]">
              方向
            </label>
            <select
              id="mobile-track-select"
              value={targetTrack}
              onChange={(e) => onSelectTrack(e.target.value as TargetTrackId)}
              className="rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2 py-1 text-xs font-medium text-[#171717] focus:border-[#0f766e] focus:outline-none"
            >
              {TRACK_LIST.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </header>
  );
}
