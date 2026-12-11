import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { TRACK_LIST, TRACK_REGISTRY } from '../domain/tracks';
import type {
  JdPlatform,
  JobDescription,
  LlmSettings,
  TargetTrackId,
  WorkspaceStep,
} from '../domain/types';
import { structureJdWithLlm } from '../services/agentWorkflows';
import {
  buildJdBookmarkletCode,
  closeCompanionBrowser,
  detectPlatformFromUrl,
  extractJdFromCompanionBrowser,
  fetchJdViaCompanionUrl,
  openCompanionBrowser,
  parseBookmarkletPayload,
  type CompanionHealth,
} from '../services/jdExtractor';

interface JdManagerStepProps {
  targetTrack: TargetTrackId;
  onSelectTrack: (track: TargetTrackId) => void;
  jds: JobDescription[];
  activeJdId: string | null;
  settings: LlmSettings;
  companionHealth: CompanionHealth;
  onCheckCompanion: () => Promise<void>;
  onAddJd: (jd: JobDescription, select?: boolean) => void;
  onSelectJd: (id: string | null) => void;
  onRemoveJd: (id: string) => void;
  onNavigate: (step: WorkspaceStep) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type AcquisitionTab = 'paste' | 'bookmarklet' | 'companion';

const PLATFORM_LABELS: Record<JdPlatform, string> = {
  boss: 'Boss直聘',
  zhilian: '智联招聘',
  '51job': '前程无忧',
  lagou: '拉勾',
  liepin: '猎聘',
  other: '通用网页',
};

const BROWSER_PRESET_URLS = [
  { label: 'Boss直聘', url: 'https://www.zhipin.com/' },
  { label: '智联招聘', url: 'https://www.zhaopin.com/' },
  { label: '前程无忧', url: 'https://www.51job.com/' },
  { label: '拉勾招聘', url: 'https://www.lagou.com/' },
  { label: '猎聘', url: 'https://www.liepin.com/' },
];

export function JdManagerStep({
  targetTrack,
  onSelectTrack,
  jds,
  activeJdId,
  settings,
  companionHealth,
  onCheckCompanion,
  onAddJd,
  onSelectJd,
  onRemoveJd,
  onNavigate,
  onNotify,
}: JdManagerStepProps) {
  const [tab, setTab] = useState<AcquisitionTab>('paste');

  // Paste / Structured form state
  const [rawInput, setRawInput] = useState('');
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [salary, setSalary] = useState('');
  const [location, setLocation] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [detectedSource, setDetectedSource] = useState<JobDescription['source']>('manual');
  const [detectedPlatform, setDetectedPlatform] = useState<JdPlatform | null>(null);
  const [bookmarkletHit, setBookmarkletHit] = useState(false);
  const [structuring, setStructuring] = useState(false);

  // Companion tab state
  const [fetchUrl, setFetchUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const [browserTargetUrl, setBrowserTargetUrl] = useState(BROWSER_PRESET_URLS[0].url);
  const [browserBusy, setBrowserBusy] = useState<'open' | 'extract' | 'close' | null>(null);

  // Ref for bookmarklet anchor (avoids React 19 warning on javascript: href)
  const bookmarkletAnchorRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    const el = bookmarkletAnchorRef.current;
    if (el) {
      el.setAttribute('href', buildJdBookmarkletCode());
    }
  }, [tab]);

  const activeJd = jds.find((jd) => jd.id === activeJdId) ?? null;

  function handleRawInputChange(value: string) {
    const parsed = parseBookmarkletPayload(value);
    if (parsed) {
      setBookmarkletHit(true);
      setDetectedSource('bookmarklet');
      setDetectedPlatform(parsed.platform ?? 'other');
      if (parsed.title) setTitle(parsed.title);
      if (parsed.company) setCompany(parsed.company);
      if (parsed.salary) setSalary(parsed.salary);
      if (parsed.location) setLocation(parsed.location);
      if (parsed.sourceUrl) setSourceUrl(parsed.sourceUrl);
      setRawInput(parsed.rawText ?? '');
      onNotify(
        `已自动识别书签抓取结果：${parsed.title || '职位页'}${parsed.company ? ` @ ${parsed.company}` : ''}。`,
        'success',
      );
      return;
    }
    setBookmarkletHit(false);
    setRawInput(value);
  }

  function resetDraftForm() {
    setRawInput('');
    setTitle('');
    setCompany('');
    setSalary('');
    setLocation('');
    setSourceUrl('');
    setDetectedSource('manual');
    setDetectedPlatform(null);
    setBookmarkletHit(false);
  }

  function handleOfflineSaveJd() {
    if (!rawInput.trim() && !title.trim()) {
      onNotify('请先粘贴职位描述（JD）内容或填写岗位名称。', 'error');
      return;
    }
    const jd: JobDescription = {
      id: `jd_${Date.now().toString(36)}`,
      title: title.trim() || rawInput.trim().split('\n')[0]?.slice(0, 32) || '未命名岗位',
      company: company.trim(),
      salary: salary.trim(),
      location: location.trim(),
      platform: detectedPlatform ?? detectPlatformFromUrl(sourceUrl),
      source: detectedSource,
      sourceUrl: sourceUrl.trim(),
      rawText: rawInput.trim(),
      mustHaveSkills: [],
      niceToHaveSkills: [],
      domainKeywords: [],
      responsibilities: [],
      suggestedTrack: null,
      createdAt: new Date().toISOString(),
    };
    onAddJd(jd, true);
    resetDraftForm();
    onNotify(`已保存目标 JD「${jd.title}」。`, 'success');
  }

  async function handleLlmStructureJd() {
    if (!rawInput.trim()) {
      onNotify('请先粘贴 JD 原文再执行 AI 结构化提取。', 'error');
      return;
    }
    setStructuring(true);
    try {
      const jd = await structureJdWithLlm(settings, rawInput, {
        title: title.trim() || undefined,
        company: company.trim() || undefined,
        salary: salary.trim() || undefined,
        location: location.trim() || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
        platform: detectedPlatform ?? detectPlatformFromUrl(sourceUrl),
        source: detectedSource,
      });
      onAddJd(jd, true);
      resetDraftForm();
      onNotify(`已完成 JD 结构化提取：${jd.title}。`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'JD 结构化提取失败。', 'error');
    } finally {
      setStructuring(false);
    }
  }

  async function handleCopyBookmarklet() {
    try {
      await navigator.clipboard.writeText(buildJdBookmarkletCode());
      onNotify('书签小工具代码已复制到剪贴板。', 'success');
    } catch {
      onNotify('浏览器未授予剪贴板权限，请直接将上方按钮拖到书签栏。', 'error');
    }
  }

  async function handleCompanionUrlFetch() {
    if (!fetchUrl.trim()) {
      onNotify('请先输入目标职位页面 URL。', 'error');
      return;
    }
    setFetchingUrl(true);
    setBlockedNotice(null);
    try {
      const res = await fetchJdViaCompanionUrl(settings.companionUrl, fetchUrl);
      if (!res.ok || res.blockedReason) {
        const reason =
          res.blockedReason === 'login_or_waf_required'
            ? '目标招聘网站触发了登录墙或风控验证（login_or_waf_required）。本工具不做验证码破解或反爬绕过，请使用下方的「打开本地浏览器」自行登录后提取，或改用「浏览器书签」方式。'
            : `未能直接抓取完整正文（原因：${res.blockedReason || '页面结构受限'}）。建议使用下方本地浏览器或手动复制粘贴。`;
        setBlockedNotice(reason);
        return;
      }
      setTitle(res.title);
      setCompany(res.company);
      setSalary(res.salary);
      setLocation(res.location);
      setSourceUrl(res.sourceUrl);
      setRawInput(res.rawText);
      setDetectedSource('url_fetch');
      setDetectedPlatform(res.platform);
      setTab('paste');
      onNotify(`已通过本地服务抓取 JD：${res.title || res.sourceUrl}，可直接保存或 AI 提取。`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '本地 URL 抓取失败。', 'error');
    } finally {
      setFetchingUrl(false);
    }
  }

  async function handleOpenBrowser() {
    setBrowserBusy('open');
    setBlockedNotice(null);
    try {
      const res = await openCompanionBrowser(settings.companionUrl, browserTargetUrl);
      await onCheckCompanion();
      onNotify(
        res.message || '已打开本机可见浏览器，请在其中登录并打开具体职位详情页。',
        res.ok ? 'success' : 'error',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开本地浏览器失败。', 'error');
    } finally {
      setBrowserBusy(null);
    }
  }

  async function handleExtractBrowser() {
    setBrowserBusy('extract');
    setBlockedNotice(null);
    try {
      const res = await extractJdFromCompanionBrowser(settings.companionUrl);
      if (!res.ok || res.blockedReason) {
        setBlockedNotice(
          res.blockedReason === 'login_or_waf_required'
            ? '当前浏览器页面仍在登录或验证页（login_or_waf_required），请先在本地浏览器窗口中完成登录并进入具体职位详情页后再点击提取。'
            : `提取未成功：${res.blockedReason || '未识别到足够长度的 JD 正文'}`,
        );
        return;
      }
      setTitle(res.title);
      setCompany(res.company);
      setSalary(res.salary);
      setLocation(res.location);
      setSourceUrl(res.sourceUrl);
      setRawInput(res.rawText);
      setDetectedSource('companion_browser');
      setDetectedPlatform(res.platform);
      setTab('paste');
      onNotify(`已从本地浏览器读取 JD：${res.title || '职位页'}。`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '从浏览器提取 JD 失败。', 'error');
    } finally {
      setBrowserBusy(null);
    }
  }

  async function handleCloseBrowser() {
    setBrowserBusy('close');
    try {
      await closeCompanionBrowser(settings.companionUrl);
      await onCheckCompanion();
      onNotify('已关闭本地受控浏览器。', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '关闭浏览器失败。', 'error');
    } finally {
      setBrowserBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* 1. Target Track Selector */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#171717]">选择目标技术方向</h2>
            <p className="mt-0.5 text-xs text-[#57534e]">
              不同方向对应独立的项目审查标准、工程真实感信号与简历雷区护栏
            </p>
          </div>
          <span className="rounded-md border border-[#0f766e]/25 bg-[#0f766e]/8 px-2.5 py-1 text-xs font-medium text-[#0f766e]">
            当前方向：{TRACK_REGISTRY[targetTrack].label}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TRACK_LIST.map((track) => {
            const selected = track.id === targetTrack;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track.id)}
                className={`flex flex-col rounded-xl border p-4 text-left transition-all ${
                  selected
                    ? 'border-[#0f766e] bg-[#0f766e]/[0.04] ring-1 ring-[#0f766e]'
                    : 'border-[#e5e5e0] bg-white hover:border-[#c7c5be]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[#171717]">{track.label}</span>
                  {selected && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0f766e]" />}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#57534e]">{track.tagline}</p>

                <div className="mt-3 space-y-2 border-t border-[#f0efea] pt-3">
                  <div>
                    <div className="text-[11px] font-semibold text-[#047857]">核心考察重点</div>
                    <ul className="mt-1 space-y-1 text-[11px] leading-snug text-[#57534e]">
                      {track.coreFocus.slice(0, 2).map((item) => (
                        <li key={item} className="line-clamp-2">
                          · {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#be123c]">规避简历雷区</div>
                    <ul className="mt-1 space-y-1 text-[11px] leading-snug text-[#57534e]">
                      {track.antiPatterns.slice(0, 2).map((item) => (
                        <li key={item} className="line-clamp-2">
                          · {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. JD Acquisition + Saved JDs */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left 7 cols: JD Acquisition 3 Tabs */}
        <section className="rounded-xl border border-[#e5e5e0] bg-white lg:col-span-7">
          <div className="border-b border-[#e5e5e0] px-5 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <h3 className="text-sm font-semibold text-[#171717]">导入目标岗位 JD（可选但推荐）</h3>
              <span className="text-[11px] text-[#57534e]">
                三种合规采集方式：手动粘贴 / 书签抓取 / 本机浏览器
              </span>
            </div>

            <div className="flex gap-1 overflow-x-auto" role="tablist">
              {(
                [
                  { id: 'paste', label: '粘贴 JD / 书签结果' },
                  { id: 'bookmarklet', label: '浏览器书签一键抓取' },
                  { id: 'companion', label: '本地 Python 辅助工具' },
                ] as Array<{ id: AcquisitionTab; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                    tab === item.id
                      ? 'border-[#0f766e] text-[#0f766e]'
                      : 'border-transparent text-[#57534e] hover:text-[#171717]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5">
            {/* Tab 1: Paste / Bookmarklet Payload */}
            {tab === 'paste' && (
              <div className="space-y-4">
                {bookmarkletHit && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-2 text-xs text-[#047857]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      已自动解析书签抓取数据（来源：{PLATFORM_LABELS[detectedPlatform ?? 'other']}），可直接保存或点击「AI 结构化提取要求」。
                    </span>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="岗位名称（可选，如 大模型 Agent 开发工程师）"
                    className="rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="公司名称（可选）"
                    className="rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={salary}
                    onChange={(e) => setSalary(e.target.value)}
                    placeholder="薪资范围（可选）"
                    className="rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="职位链接 URL（可选）"
                    className="rounded-lg border border-[#e5e5e0] px-3 py-2 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="jd-raw-textarea" className="mb-1 block text-xs font-medium text-[#57534e]">
                    职位描述正文（或直接粘贴书签小工具复制的 JSON）
                  </label>
                  <textarea
                    id="jd-raw-textarea"
                    rows={8}
                    value={rawInput}
                    onChange={(e) => handleRawInputChange(e.target.value)}
                    placeholder="粘贴岗位职责与任职要求，或粘贴浏览器书签抓取的 JSON..."
                    className="w-full rounded-lg border border-[#e5e5e0] p-3 text-xs leading-relaxed text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleOfflineSaveJd}
                    disabled={structuring}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-4 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6] disabled:opacity-50"
                  >
                    <span>离线直接保存</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLlmStructureJd}
                    disabled={structuring || !rawInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
                  >
                    {structuring ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{structuring ? '正在提取 JD 要求...' : 'AI 结构化提取要求'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tab 2: Bookmarklet */}
            {tab === 'bookmarklet' && (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-[#57534e]">
                  无需安装浏览器插件、无需启动本地服务。将下方书签按钮拖到浏览器书签栏，当你在 Boss直聘、智联招聘、前程无忧、拉勾或猎聘打开职位详情页时，点一下书签即可自动提取结构化 JD 到剪贴板。
                </p>

                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-4">
                  <a
                    ref={bookmarkletAnchorRef}
                    onClick={(e) => {
                      e.preventDefault();
                      onNotify('请将该按钮拖拽到浏览器书签栏，或点击右侧「复制书签代码」手动新建书签。', 'info');
                    }}
                    draggable
                    className="inline-flex cursor-grab items-center gap-1.5 rounded-lg border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-xs font-medium text-white shadow-xs active:cursor-grabbing"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>抓取当前页 JD（拖到书签栏）</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyBookmarklet}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3.5 py-2 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5 text-[#0f766e]" />
                    <span>复制书签代码</span>
                  </button>
                </div>

                <ol className="space-y-2 rounded-lg border border-[#e5e5e0] bg-white p-4 text-xs leading-relaxed text-[#57534e]">
                  <li>
                    <span className="font-semibold text-[#171717]">1. 添加书签：</span>
                    显示浏览器书签栏（Ctrl+Shift+B / Cmd+Shift+B），直接拖入上方按钮，或新建书签并将复制的代码粘贴为网址。
                  </li>
                  <li>
                    <span className="font-semibold text-[#171717]">2. 打开职位页：</span>
                    在你正常登录的 Boss直聘 / 智联招聘 / 前程无忧 / 拉勾 / 猎聘 职位详情页点击该书签，页面右下角会提示「已复制 JD 到剪贴板」。
                  </li>
                  <li>
                    <span className="font-semibold text-[#171717]">3. 回到此处粘贴：</span>
                    切回左侧「粘贴 JD / 书签结果」标签页直接 Ctrl+V，系统会自动识别岗位名、公司、薪资与正文。
                  </li>
                </ol>
              </div>
            )}

            {/* Tab 3: Local Python Companion */}
            {tab === 'companion' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] px-4 py-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Server className="h-4 w-4 text-[#0f766e]" />
                    <span className="font-medium text-[#171717]">本地辅助服务状态：</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        companionHealth.online
                          ? 'bg-[#ecfdf5] text-[#047857]'
                          : 'bg-[#e5e5e0] text-[#57534e]'
                      }`}
                    >
                      {companionHealth.online
                        ? companionHealth.playwrightAvailable
                          ? '在线 · 支持 URL 与可见浏览器'
                          : '在线 · 未安装 Playwright 依赖'
                        : '未启动'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onCheckCompanion()}
                    className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-white px-2.5 py-1 text-xs text-[#171717] hover:bg-[#faf9f6]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>刷新状态</span>
                  </button>
                </div>

                {!companionHealth.online && (
                  <div className="rounded-lg border border-[#e5e5e0] bg-[#171717] p-3.5 font-mono text-[11px] leading-relaxed text-[#f5f5f4]">
                    <div className="mb-1 text-[#a8a29e]"># 在仓库根目录启动本地可选 Python 辅助服务：</div>
                    <div>cd companion &amp;&amp; uv venv .venv &amp;&amp; source .venv/bin/activate &amp;&amp; uv pip install &quot;.[browser]&quot; &amp;&amp; playwright install chromium</div>
                    <div>uvicorn app:app --host 127.0.0.1 --port 8787</div>
                  </div>
                )}

                {blockedNotice && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] p-3 text-xs leading-relaxed text-[#b45309]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{blockedNotice}</span>
                  </div>
                )}

                {/* Direct URL fetch */}
                <div className="space-y-2 rounded-lg border border-[#e5e5e0] p-4">
                  <div className="text-xs font-semibold text-[#171717]">方式 A：公开职位链接直接拉取</div>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={fetchUrl}
                      onChange={(e) => setFetchUrl(e.target.value)}
                      placeholder="粘贴公开招聘页 URL..."
                      className="flex-1 rounded-lg border border-[#e5e5e0] px-3 py-1.5 text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!companionHealth.online || fetchingUrl}
                      onClick={handleCompanionUrlFetch}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#292524] disabled:opacity-40"
                    >
                      {fetchingUrl ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      <span>直接抓取</span>
                    </button>
                  </div>
                </div>

                {/* Visible Playwright Browser Workflow */}
                <div className="space-y-3 rounded-lg border border-[#e5e5e0] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#171717]">
                      方式 B：本机可见浏览器登录采集（Playwright）
                    </div>
                    {companionHealth.browserOpen && (
                      <span className="rounded bg-[#ecfdf5] px-2 py-0.5 text-[11px] font-medium text-[#047857]">
                        浏览器窗口已打开
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#57534e]">
                    适合需要登录后查看的 Boss直聘 / 智联 / 前程无忧页面。窗口在本机可见运行，登录态保存在你本机目录，由你亲自登录并点开职位后一键提取。
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {BROWSER_PRESET_URLS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => setBrowserTargetUrl(preset.url)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          browserTargetUrl === preset.url
                            ? 'border-[#0f766e] bg-[#0f766e]/10 text-[#0f766e]'
                            : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="url"
                    value={browserTargetUrl}
                    onChange={(e) => setBrowserTargetUrl(e.target.value)}
                    placeholder="输入或选择目标招聘网站 URL"
                    className="w-full rounded-lg border border-[#e5e5e0] px-3 py-1.5 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!companionHealth.online || !companionHealth.playwrightAvailable || browserBusy !== null}
                      onClick={handleOpenBrowser}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#115e59] disabled:opacity-40"
                    >
                      {browserBusy === 'open' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>打开本地浏览器</span>
                    </button>

                    <button
                      type="button"
                      disabled={!companionHealth.online || !companionHealth.playwrightAvailable || browserBusy !== null}
                      onClick={handleExtractBrowser}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f766e] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0f766e] hover:bg-[#0f766e]/5 disabled:opacity-40"
                    >
                      {browserBusy === 'extract' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>提取当前页面 JD</span>
                    </button>

                    <button
                      type="button"
                      disabled={!companionHealth.online || !companionHealth.browserOpen || browserBusy !== null}
                      onClick={handleCloseBrowser}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-1.5 text-xs font-medium text-[#57534e] hover:text-[#171717] disabled:opacity-40"
                    >
                      <span>关闭浏览器</span>
                    </button>
                  </div>

                  {companionHealth.currentUrl && (
                    <div className="truncate font-mono text-[11px] text-[#57534e]">
                      当前页面：{companionHealth.currentUrl}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right 5 cols: Saved JDs + Active JD Inspector */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-[#e5e5e0] bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#171717]">
                已保存目标 JD（{jds.length}）
              </h3>
              {activeJd && (
                <button
                  type="button"
                  onClick={() => onSelectJd(null)}
                  className="text-[11px] text-[#57534e] hover:text-[#171717]"
                >
                  取消选中（仅按方向优化）
                </button>
              )}
            </div>

            {jds.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#e5e5e0] p-4 text-xs text-[#57534e]">
                尚未导入具体岗位 JD。不导入 JD 也可以直接按上方所选技术方向的高标准重构简历。
              </p>
            ) : (
              <div className="space-y-2">
                {jds.map((jd) => {
                  const selected = jd.id === activeJdId;
                  return (
                    <div
                      key={jd.id}
                      onClick={() => onSelectJd(jd.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectJd(jd.id);
                        }
                      }}
                      className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border p-3 transition-colors ${
                        selected
                          ? 'border-[#0f766e] bg-[#0f766e]/[0.05]'
                          : 'border-[#e5e5e0] bg-[#faf9f6] hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[#171717]">
                            {jd.title}
                          </span>
                          <span className="shrink-0 rounded border border-[#e5e5e0] bg-white px-1.5 py-0.5 text-[10px] text-[#57534e]">
                            {PLATFORM_LABELS[jd.platform]}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[#57534e]">
                          {[jd.company, jd.salary, jd.location].filter(Boolean).join(' · ') || '未填写公司/薪资'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveJd(jd.id);
                        }}
                        className="rounded p-1 text-[#57534e] hover:text-[#be123c]"
                        aria-label={`删除 JD ${jd.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active JD structured inspector */}
          {activeJd && (
            <div className="space-y-4 rounded-xl border border-[#e5e5e0] bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#171717]">{activeJd.title}</h4>
                  <p className="mt-0.5 text-xs text-[#57534e]">
                    {[activeJd.company, activeJd.salary, activeJd.location].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {activeJd.sourceUrl && (
                  <a
                    href={activeJd.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#0f766e] hover:underline"
                  >
                    <span>原链接</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {activeJd.suggestedTrack && activeJd.suggestedTrack !== targetTrack && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2.5 text-xs">
                  <span className="text-[#b45309]">
                    AI 判断该 JD 更匹配「{TRACK_REGISTRY[activeJd.suggestedTrack].label}」
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeJd.suggestedTrack) {
                        onSelectTrack(activeJd.suggestedTrack);
                        onNotify(`已切换目标方向为「${TRACK_REGISTRY[activeJd.suggestedTrack].label}」。`, 'success');
                      }
                    }}
                    className="rounded-md bg-[#b45309] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#92400e]"
                  >
                    采纳推荐方向
                  </button>
                </div>
              )}

              {activeJd.mustHaveSkills.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-[#171717]">必备技能</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeJd.mustHaveSkills.map((s, idx) => (
                      <span
                        key={`${s}-${idx}`}
                        className="rounded border border-[#0f766e]/25 bg-[#0f766e]/8 px-2 py-0.5 text-[11px] font-medium text-[#0f766e]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeJd.niceToHaveSkills.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-[#57534e]">加分技能</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeJd.niceToHaveSkills.map((s, idx) => (
                      <span
                        key={`${s}-${idx}`}
                        className="rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[11px] text-[#57534e]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeJd.domainKeywords.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-[#57534e]">领域关键词</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeJd.domainKeywords.map((kw, idx) => (
                      <span
                        key={`${kw}-${idx}`}
                        className="rounded bg-[#f5f5f4] px-2 py-0.5 text-[11px] text-[#171717]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeJd.responsibilities.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-[#171717]">核心职责</div>
                  <ul className="space-y-1 text-xs leading-relaxed text-[#57534e]">
                    {activeJd.responsibilities.map((item, idx) => (
                      <li key={`${idx}-${item.slice(0, 20)}`}>· {item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeJd.mustHaveSkills.length === 0 && activeJd.rawText && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-[#57534e]">JD 原文</div>
                  <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#faf9f6] p-2.5 text-xs leading-relaxed text-[#57534e]">
                    {activeJd.rawText}
                  </p>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0f766e] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#115e59]"
          >
            <span>下一步：进入项目审查与工程重构</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </section>
      </div>
    </div>
  );
}
