import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  FlaskConical,
  LayoutTemplate,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  EducationEntry,
  LlmSettings,
  ProjectItem,
  ResumeDoc,
  ResumeLayoutProfile,
  WorkEntry,
  WorkspaceStep,
} from '../domain/types';
import { parseResumeWithLlm } from '../services/agentWorkflows';
import { extractLayoutFromText } from '../services/layoutExtractor';
import { extractResumeFromFile, parseResumeHeuristically } from '../services/resumeParser';

interface ResumeIntakeStepProps {
  resume: ResumeDoc | null;
  projects: ProjectItem[];
  layoutProfile: ResumeLayoutProfile;
  settings: LlmSettings;
  onSetResume: (
    resume: ResumeDoc,
    projects: ProjectItem[],
    layoutProfile?: ResumeLayoutProfile,
  ) => void;
  onSetLayoutProfile: (layoutProfile: ResumeLayoutProfile) => void;
  onUpdateProfile: (patch: Partial<ResumeDoc['profile']>) => void;
  onUpdateResumeDoc: (patch: Partial<Omit<ResumeDoc, 'profile'>>) => void;
  onLoadDemo: () => void;
  onNavigate: (step: WorkspaceStep) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const FORMAT_LABELS: Record<ResumeLayoutProfile['sourceFormat'], string> = {
  docx: 'Word (.docx)',
  pdf: 'PDF (.pdf)',
  markdown: 'Markdown',
  text: '纯文本',
  unknown: '默认版式',
};

export function ResumeIntakeStep({
  resume,
  projects,
  layoutProfile,
  settings,
  onSetResume,
  onSetLayoutProfile,
  onUpdateProfile,
  onUpdateResumeDoc,
  onLoadDemo,
  onNavigate,
  onOpenSettings,
  onNotify,
}: ResumeIntakeStepProps) {
  const [rawText, setRawText] = useState(resume?.rawText ?? '');
  const [extractedLayout, setExtractedLayout] = useState<ResumeLayoutProfile | null>(null);
  const [showRawEditor, setShowRawEditor] = useState(!resume);
  const [dragging, setDragging] = useState(false);
  const [extractingFile, setExtractingFile] = useState(false);
  const [parsingLlm, setParsingLlm] = useState(false);
  const [newSkill, setNewSkill] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRawText(resume?.rawText ?? '');
  }, [resume?.rawText]);

  useEffect(() => {
    if (layoutProfile.sourceFormat === 'unknown') {
      setExtractedLayout(null);
    }
  }, [layoutProfile.sourceFormat]);

  const activeDisplayLayout = extractedLayout ?? layoutProfile;

  function resolveLayoutForParse(): ResumeLayoutProfile {
    if (extractedLayout) {
      return extractedLayout;
    }
    if (layoutProfile.sourceFormat === 'docx' || layoutProfile.sourceFormat === 'pdf') {
      return layoutProfile;
    }
    return extractLayoutFromText(rawText, { format: 'text' });
  }

  async function processFile(file: File) {
    setExtractingFile(true);
    try {
      const extracted = await extractResumeFromFile(file);
      if (!extracted.rawText.trim()) {
        onNotify('未能从该文件中提取到文本内容，请尝试复制粘贴简历原文。', 'error');
        return;
      }
      setRawText(extracted.rawText);
      setExtractedLayout(extracted.layoutProfile);
      onSetLayoutProfile(extracted.layoutProfile);
      setShowRawEditor(true);

      if (extracted.layoutProfile.sourceFormat === 'docx') {
        onNotify(
          `已提取「${file.name}」（${extracted.rawText.length} 字符）并保留原 Word 排版模板，导出时可直接原样生成 .docx。`,
          'success',
        );
      } else if (extracted.layoutProfile.sourceFormat === 'pdf') {
        onNotify(
          `已提取「${file.name}」（${extracted.rawText.length} 字符）文本与原版式特征，导出时将按原版式还原 A4 排版。`,
          'success',
        );
      } else {
        onNotify(
          `已提取「${file.name}」（${extracted.rawText.length} 字符）并识别原模块顺序与列表符号，请选择离线解析或 AI 精细解析。`,
          'success',
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '文件解析失败。', 'error');
    } finally {
      setExtractingFile(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processFile(file);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  function handleHeuristicParse() {
    if (!rawText.trim()) {
      onNotify('请先上传简历文件或粘贴简历原文。', 'error');
      return;
    }
    const parsed = parseResumeHeuristically(rawText);
    const activeLayout = resolveLayoutForParse();
    onSetResume(parsed.resume, parsed.projects, activeLayout);
    setShowRawEditor(false);
    onNotify(
      `离线解析完成：识别到 ${parsed.projects.length} 个项目、${parsed.resume.skills.length} 项技能。`,
      'success',
    );
  }

  async function handleLlmParse() {
    if (!rawText.trim()) {
      onNotify('请先上传简历文件或粘贴简历原文。', 'error');
      return;
    }
    setParsingLlm(true);
    try {
      const parsed = await parseResumeWithLlm(settings, rawText);
      const activeLayout = resolveLayoutForParse();
      onSetResume(parsed.resume, parsed.projects, activeLayout);
      setShowRawEditor(false);
      onNotify(
        `AI 精细解析完成：识别到 ${parsed.projects.length} 个项目、${parsed.resume.workExperiences.length} 段工作经历。`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI 解析失败。';
      onNotify(message, 'error');
      if (message.includes('API Key') || message.includes('模型设置')) {
        onOpenSettings();
      }
    } finally {
      setParsingLlm(false);
    }
  }

  function handleAddSkill() {
    if (!resume) return;
    const trimmed = newSkill.trim();
    if (!trimmed) return;
    if (resume.skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setNewSkill('');
      return;
    }
    onUpdateResumeDoc({ skills: [...resume.skills, trimmed] });
    setNewSkill('');
  }

  function handleRemoveSkill(skill: string) {
    if (!resume) return;
    onUpdateResumeDoc({ skills: resume.skills.filter((s) => s !== skill) });
  }

  function handleAddWork() {
    if (!resume) return;
    const entry: WorkEntry = {
      id: `work_${Date.now().toString(36)}`,
      company: '',
      role: '',
      period: '',
      summary: '',
    };
    onUpdateResumeDoc({ workExperiences: [...resume.workExperiences, entry] });
  }

  function handleUpdateWork(id: string, patch: Partial<WorkEntry>) {
    if (!resume) return;
    onUpdateResumeDoc({
      workExperiences: resume.workExperiences.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  }

  function handleRemoveWork(id: string) {
    if (!resume) return;
    onUpdateResumeDoc({
      workExperiences: resume.workExperiences.filter((w) => w.id !== id),
    });
  }

  function handleAddEducation() {
    if (!resume) return;
    const entry: EducationEntry = {
      id: `edu_${Date.now().toString(36)}`,
      school: '',
      degree: '',
      major: '',
      period: '',
      highlights: '',
    };
    onUpdateResumeDoc({ education: [...resume.education, entry] });
  }

  function handleUpdateEducation(id: string, patch: Partial<EducationEntry>) {
    if (!resume) return;
    onUpdateResumeDoc({
      education: resume.education.map((ed) => (ed.id === id ? { ...ed, ...patch } : ed)),
    });
  }

  function handleRemoveEducation(id: string) {
    if (!resume) return;
    onUpdateResumeDoc({
      education: resume.education.filter((ed) => ed.id !== id),
    });
  }

  function renderLayoutInfoCard() {
    return (
      <div className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <LayoutTemplate className="h-3.5 w-3.5 text-[#0f766e]" />
            <span className="font-semibold text-[#171717]">原简历排版识别结果</span>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                activeDisplayLayout.sourceFormat === 'docx'
                  ? 'bg-[#0f766e]/12 text-[#0f766e]'
                  : activeDisplayLayout.sourceFormat === 'pdf'
                    ? 'bg-[#fffbeb] text-[#b45309]'
                    : 'bg-white text-[#57534e] ring-1 ring-[#e5e5e0]'
              }`}
            >
              {FORMAT_LABELS[activeDisplayLayout.sourceFormat]}
              {activeDisplayLayout.sourceFileName ? ` · ${activeDisplayLayout.sourceFileName}` : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#57534e]">
            <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 ring-1 ring-[#e5e5e0]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
                style={{ backgroundColor: activeDisplayLayout.accentColor }}
              />
              <span className="font-mono">{activeDisplayLayout.accentColor}</span>
            </span>
            <span>{activeDisplayLayout.columnMode === 'two_column' ? '双栏' : '单栏'}</span>
            <span>·</span>
            <span>{activeDisplayLayout.fontFamily === 'serif' ? '宋体/衬线' : '黑体/无衬线'}</span>
          </div>
        </div>

        {activeDisplayLayout.detectedNotes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-[11px] leading-relaxed text-[#57534e]">
            {activeDisplayLayout.detectedNotes.map((note, idx) => (
              <li key={`${idx}-${note.slice(0, 16)}`}>· {note}</li>
            ))}
          </ul>
        )}

        <p className="mt-2 border-t border-[#e5e5e0]/80 pt-2 text-[11px] leading-relaxed text-[#57534e]">
          {activeDisplayLayout.sourceFormat === 'docx'
            ? activeDisplayLayout.preservedDocxAvailable
              ? '导出保真：已缓存原始 .docx 模板，第 4 步支持直接执行 XML 原地补丁导出 .docx，完整保留原字体、页边距、表格与配图。'
              : '提示：浏览器中的原始 .docx 模板缓存已失效，如需无损导出原排版 Word，请重新上传原 .docx 文件。'
            : activeDisplayLayout.sourceFormat === 'pdf'
              ? '导出说明：PDF 为固定坐标格式，系统已自动提取原版式特征（栏数、模块顺序、标题、主题色与字体）套用到第 4 步 A4 导出，并支持与原版 PDF 并排对照；如需 100% 像素级原模板，可上传原 .docx 文件。'
              : '导出说明：已记录原简历模块顺序、标题风格与列表符号，第 4 步导出 Markdown 与 A4 排版时将自动沿用。'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Editorial Hero Strip when no resume is loaded */}
      {!resume && (
        <section className="rounded-xl border border-[#e5e5e0] bg-white p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#0f766e]/25 bg-[#0f766e]/8 px-3 py-1 text-xs font-medium text-[#0f766e]">
                增量重构 · 反浮夸体检 · 面试深挖闭环
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#171717]">
                在原有简历基础上做真实、经得起深挖的定向重构
              </h2>
              <p className="text-sm leading-relaxed text-[#57534e]">
                支持传统 ML/数挖、NLP、Agent 开发与大模型应用四个方向。上传你的旧简历后，CV Agent
                会审查不相关项目并交由你确认去留，支持仅凭项目名称补全工程细节，标注未核实数据，并为保留项目生成高频深挖面试题与答疑私教。
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0f766e] px-5 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-[#115e59]"
              >
                <FlaskConical className="h-4 w-4" />
                <span>先加载示例简历体验全流程</span>
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-5 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-white"
              >
                <span>配置大模型 API Key</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Intake Upload & Raw Text Card */}
      <section className="rounded-xl border border-[#e5e5e0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e5e0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#0f766e]" />
            <h3 className="text-sm font-semibold text-[#171717]">
              {resume ? '原始简历导入与重新解析' : '导入原始简历'}
            </h3>
            <span className="text-xs text-[#57534e]">支持 .pdf / .docx / .md / .txt 或直接粘贴</span>
          </div>

          {resume && (
            <button
              type="button"
              onClick={() => setShowRawEditor((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#57534e] hover:text-[#171717]"
            >
              <span>{showRawEditor ? '收起导入区' : '重新上传 / 编辑原文'}</span>
              {showRawEditor ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {showRawEditor && (
          <div className="space-y-4 p-5">
            {/* Drag & Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center transition-colors ${
                dragging
                  ? 'border-[#0f766e] bg-[#0f766e]/6'
                  : 'border-[#d6d3cd] bg-[#faf9f6] hover:border-[#0f766e]/60'
              }`}
            >
              <Upload className="mb-2 h-5 w-5 text-[#0f766e]" />
              <p className="text-xs font-medium text-[#171717]">
                拖拽简历文件到此处，或点击下方按钮选择本地文件
              </p>
              <p className="mt-1 text-[11px] text-[#57534e]">
                文件完全在浏览器本地解析，不会上传到任何服务端（PDF / DOCX / Markdown / TXT）
              </p>
              <button
                type="button"
                disabled={extractingFile}
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#e5e5e0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#faf9f6] disabled:opacity-60"
              >
                {extractingFile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5 text-[#0f766e]" />
                )}
                <span>{extractingFile ? '正在提取文件文本...' : '选择本地简历文件'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.md,.txt,application/pdf,text/plain,text/markdown"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {activeDisplayLayout.sourceFormat !== 'unknown' && renderLayoutInfoCard()}

            {/* Raw Textarea */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="resume-raw-text" className="text-xs font-medium text-[#171717]">
                  简历原文
                </label>
                <span className="font-mono text-[11px] text-[#57534e]">
                  {rawText.length} 字符
                </span>
              </div>
              <textarea
                id="resume-raw-text"
                rows={10}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="在此粘贴你的简历全文（支持 Markdown 或纯文本格式），或通过上方按钮导入 PDF / DOCX..."
                className="w-full rounded-lg border border-[#e5e5e0] bg-white p-3 font-mono text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
              />
            </div>

            {/* Parse Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleHeuristicParse}
                  disabled={!rawText.trim() || parsingLlm}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-4 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-[#faf9f6] disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5 text-[#57534e]" />
                  <span>离线快速解析</span>
                </button>

                <button
                  type="button"
                  onClick={handleLlmParse}
                  disabled={!rawText.trim() || parsingLlm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115e59] disabled:opacity-50"
                >
                  {parsingLlm ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{parsingLlm ? '正在 AI 解析结构...' : 'AI 精细解析'}</span>
                </button>
              </div>

              <span className="text-[11px] text-[#57534e]">
                提示：重新解析会覆盖当前项目列表；日常微调建议直接在下方结构化卡片中编辑。
              </span>
            </div>
          </div>
        )}

        {!showRawEditor && activeDisplayLayout.sourceFormat !== 'unknown' && (
          <div className="px-5 py-3.5">{renderLayoutInfoCard()}</div>
        )}
      </section>

      {/* Structured Resume Editor */}
      {resume && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left 8 cols: Profile, Summary, Skills, Work, Education, Extra */}
          <div className="space-y-6 lg:col-span-8">
            {/* Profile */}
            <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
              <h3 className="mb-4 text-sm font-semibold text-[#171717]">基本信息与个人摘要</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-name" className="mb-1 block text-xs font-medium text-[#57534e]">
                    姓名
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    value={resume.profile.name}
                    onChange={(e) => onUpdateProfile({ name: e.target.value })}
                    className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-sm text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="profile-years" className="mb-1 block text-xs font-medium text-[#57534e]">
                    工作年限 / 届别
                  </label>
                  <input
                    id="profile-years"
                    type="text"
                    value={resume.profile.yearsOfExperience}
                    onChange={(e) => onUpdateProfile({ yearsOfExperience: e.target.value })}
                    placeholder="如：4年经验 / 2026届硕士"
                    className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-sm text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="profile-title" className="mb-1 block text-xs font-medium text-[#57534e]">
                    求职意向
                  </label>
                  <input
                    id="profile-title"
                    type="text"
                    value={resume.profile.targetTitle}
                    onChange={(e) => onUpdateProfile({ targetTitle: e.target.value })}
                    className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-sm text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="profile-contact" className="mb-1 block text-xs font-medium text-[#57534e]">
                    联系方式（城市 / 手机 / 邮箱 / GitHub）
                  </label>
                  <input
                    id="profile-contact"
                    type="text"
                    value={resume.profile.contact}
                    onChange={(e) => onUpdateProfile({ contact: e.target.value })}
                    className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-sm text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4">
                <label htmlFor="profile-summary" className="mb-1 block text-xs font-medium text-[#57534e]">
                  原始个人摘要
                </label>
                <textarea
                  id="profile-summary"
                  rows={3}
                  value={resume.profile.summary}
                  onChange={(e) => onUpdateProfile({ summary: e.target.value })}
                  placeholder="简要概括核心方向、代表性落地经验与工程优势..."
                  className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-sm leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
              </div>
            </section>

            {/* Skills */}
            <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#171717]">
                  核心技能清单（{resume.skills.length}）
                </h3>
                <span className="text-[11px] text-[#57534e]">第 4 步可按目标 JD 智能重排与精简</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {resume.skills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#171717]"
                  >
                    <span>{skill}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill)}
                      className="text-[#57534e] hover:text-[#be123c]"
                      aria-label={`移除技能 ${skill}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {resume.skills.length === 0 && (
                  <span className="text-xs text-[#57534e]">暂无技能标签，请在下方添加。</span>
                )}
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={newSkill}
                  onChange={(e) => setNewSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      handleAddSkill();
                    }
                  }}
                  placeholder="输入技能名称后回车添加（如 PyTorch / FastAPI / RAG 评测）"
                  className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddSkill}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>添加</span>
                </button>
              </div>
            </section>

            {/* Work Experiences */}
            <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#171717]">
                  工作 / 实习经历（{resume.workExperiences.length}）
                </h3>
                <button
                  type="button"
                  onClick={handleAddWork}
                  className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5 text-[#0f766e]" />
                  <span>新增经历</span>
                </button>
              </div>

              <div className="space-y-4">
                {resume.workExperiences.map((work) => (
                  <div
                    key={work.id}
                    className="space-y-3 rounded-lg border border-[#e5e5e0] bg-[#faf9f6]/60 p-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={work.company}
                        onChange={(e) => handleUpdateWork(work.id, { company: e.target.value })}
                        placeholder="公司名称"
                        className="rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={work.role}
                        onChange={(e) => handleUpdateWork(work.id, { role: e.target.value })}
                        placeholder="职位角色"
                        className="rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={work.period}
                          onChange={(e) => handleUpdateWork(work.id, { period: e.target.value })}
                          placeholder="时间段（如 2023.03 - 至今）"
                          className="flex-1 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveWork(work.id)}
                          className="rounded-md border border-[#e5e5e0] bg-white p-1.5 text-[#57534e] hover:border-[#fecdd3] hover:text-[#be123c]"
                          aria-label="删除该段工作经历"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={work.summary}
                      onChange={(e) => handleUpdateWork(work.id, { summary: e.target.value })}
                      placeholder="核心职责概要"
                      className="w-full rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>
                ))}
                {resume.workExperiences.length === 0 && (
                  <p className="text-xs text-[#57534e]">暂未解析出工作经历，可点击右上角手动新增。</p>
                )}
              </div>
            </section>

            {/* Education & Extra Notes */}
            <section className="rounded-xl border border-[#e5e5e0] bg-white p-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#171717]">
                  教育背景（{resume.education.length}）
                </h3>
                <button
                  type="button"
                  onClick={handleAddEducation}
                  className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5 text-[#0f766e]" />
                  <span>新增学历</span>
                </button>
              </div>

              <div className="space-y-3">
                {resume.education.map((edu) => (
                  <div
                    key={edu.id}
                    className="space-y-2.5 rounded-lg border border-[#e5e5e0] bg-[#faf9f6]/60 p-3.5"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-4">
                      <input
                        type="text"
                        value={edu.school}
                        onChange={(e) => handleUpdateEducation(edu.id, { school: e.target.value })}
                        placeholder="学校"
                        className="rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={edu.major}
                        onChange={(e) => handleUpdateEducation(edu.id, { major: e.target.value })}
                        placeholder="专业"
                        className="rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={edu.degree}
                        onChange={(e) => handleUpdateEducation(edu.id, { degree: e.target.value })}
                        placeholder="学历（本科/硕士/博士）"
                        className="rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={edu.period}
                          onChange={(e) => handleUpdateEducation(edu.id, { period: e.target.value })}
                          placeholder="时间段"
                          className="flex-1 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveEducation(edu.id)}
                          className="rounded-md border border-[#e5e5e0] bg-white p-1.5 text-[#57534e] hover:border-[#fecdd3] hover:text-[#be123c]"
                          aria-label="删除学历"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={edu.highlights}
                      onChange={(e) => handleUpdateEducation(edu.id, { highlights: e.target.value })}
                      placeholder="研究方向 / 荣誉 / 主修课程（可选）"
                      className="w-full rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="mt-4 border-t border-[#f0efea] pt-4">
                <label htmlFor="extra-notes" className="mb-1 block text-xs font-medium text-[#57534e]">
                  补充信息（论文、开源、专利、技术分享等）
                </label>
                <textarea
                  id="extra-notes"
                  rows={2}
                  value={resume.extraNotes}
                  onChange={(e) => onUpdateResumeDoc({ extraNotes: e.target.value })}
                  className="w-full rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
              </div>
            </section>
          </div>

          {/* Right 4 cols: Detected Projects Summary & Next Step CTAs */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="sticky top-32 rounded-xl border border-[#e5e5e0] bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#171717]">
                  已识别项目清单（{projects.length}）
                </h3>
                <span className="rounded bg-[#faf9f6] px-2 py-0.5 text-[11px] text-[#57534e]">
                  将在第 3 步重构
                </span>
              </div>

              <div className="mt-3 space-y-2.5">
                {projects.map((p, index) => (
                  <div
                    key={p.id}
                    className="rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-[#171717]">
                        {index + 1}. {p.name}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          p.decision === 'drop'
                            ? 'bg-[#fff1f2] text-[#be123c]'
                            : p.decision === 'pending'
                              ? 'bg-[#fffbeb] text-[#b45309]'
                              : 'bg-[#ecfdf5] text-[#047857]'
                        }`}
                      >
                        {p.decision === 'drop'
                          ? '已排除'
                          : p.decision === 'pending'
                            ? '待确认'
                            : '保留'}
                      </span>
                    </div>
                    {(p.companyOrContext || p.role || p.period) && (
                      <p className="mt-1 text-[11px] text-[#57534e]">
                        {[p.companyOrContext, p.role, p.period].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {p.originalText && (
                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#57534e]">
                        {p.originalText}
                      </p>
                    )}
                  </div>
                ))}

                {projects.length === 0 && (
                  <p className="rounded-lg border border-dashed border-[#e5e5e0] p-4 text-xs text-[#57534e]">
                    暂未自动识别出项目段落。你也可以直接进入第 3 步，通过「仅凭项目名称补全」快速添加项目。
                  </p>
                )}
              </div>

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  onClick={() => onNavigate('jd')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#115e59]"
                >
                  <span>下一步：选择目标方向与导入 JD</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-4 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-[#faf9f6]"
                >
                  <span>直接进入第 3 步项目重构</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
