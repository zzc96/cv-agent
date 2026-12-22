import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { PROVIDER_PRESETS } from '../domain/tracks';
import type { LlmSettings, ProviderPresetId, WorkspaceState } from '../domain/types';
import type { CompanionHealth } from '../services/jdExtractor';
import { fetchAvailableModels, testLlmConnection } from '../services/llmClient';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: LlmSettings;
  onUpdateSettings: (patch: Partial<LlmSettings>) => void;
  companionHealth: CompanionHealth;
  onCheckCompanion: () => Promise<void>;
  onExportWorkspace: () => void;
  onImportWorkspace: (state: WorkspaceState) => void;
  onResetWorkspace: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const PRESET_ORDER: ProviderPresetId[] = [
  'deepseek',
  'siliconflow',
  'qwen',
  'kimi',
  'zhipu',
  'openrouter',
  'openai',
  'magpie',
  'ollama',
  'custom',
];

export function SettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  companionHealth,
  onCheckCompanion,
  onExportWorkspace,
  onImportWorkspace,
  onResetWorkspace,
  onNotify,
}: SettingsModalProps) {
  const [showKey, setShowKey] = useState(false);
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    reply: string;
    error?: string;
  } | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const activePreset = PROVIDER_PRESETS[settings.providerPreset];

  function handleSelectPreset(presetId: ProviderPresetId) {
    const preset = PROVIDER_PRESETS[presetId];
    setTestResult(null);
    setFetchedModels([]);
    setModelsError(null);
    const patch: Partial<LlmSettings> = {
      providerPreset: presetId,
      apiBaseUrl: preset.apiBaseUrl || settings.apiBaseUrl,
      model:
        presetId === 'magpie'
          ? settings.providerPreset === 'magpie'
            ? settings.model
            : ''
          : preset.defaultModel || settings.model,
    };
    if (preset.defaultApiKey && (!settings.apiKey.trim() || settings.apiKey.trim() === 'magpie')) {
      patch.apiKey = preset.defaultApiKey;
    } else if (!preset.defaultApiKey && settings.apiKey.trim() === 'magpie') {
      patch.apiKey = '';
    }
    onUpdateSettings(patch);
  }

  async function handleFetchModels() {
    setLoadingModels(true);
    setModelsError(null);
    try {
      const models = await fetchAvailableModels(settings);
      setFetchedModels(models);
      if (!models.includes(settings.model) && models.length > 0) {
        onUpdateSettings({ model: models[0] });
      }
      onNotify(`已从接口拉取 ${models.length} 个可用模型。`, 'success');
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : '拉取模型列表失败。');
    } finally {
      setLoadingModels(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testLlmConnection(settings);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  }

  async function handleCheckCompanion() {
    setCheckingHealth(true);
    try {
      await onCheckCompanion();
    } finally {
      setCheckingHealth(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceState;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.projects)) {
        throw new Error('JSON 文件不是有效的 CV Agent 工作台备份格式。');
      }
      onImportWorkspace(parsed);
      onNotify('工作台备份已成功导入。', 'success');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导入备份失败。', 'error');
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#e5e5e0] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e5e5e0] px-6 py-4">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-[#171717]">
              模型与工作台配置
            </h2>
            <p className="mt-0.5 text-xs text-[#57534e]">
              兼容任意 OpenAI{' '}
              <code className="rounded bg-[#faf9f6] px-1 py-0.5 font-mono text-[11px] text-[#171717]">
                /chat/completions
              </code>{' '}
              接口，支持直连与本地代理
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#57534e] transition-colors hover:bg-[#faf9f6] hover:text-[#171717]"
            aria-label="关闭设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Provider Preset Grid */}
          <section className="space-y-2.5">
            <label className="block text-xs font-semibold tracking-wide text-[#57534e] uppercase">
              模型服务商预设
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PRESET_ORDER.map((id) => {
                const preset = PROVIDER_PRESETS[id];
                const selected = settings.providerPreset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectPreset(id)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#0f766e] bg-[#0f766e]/8 text-[#0f766e]'
                        : 'border-[#e5e5e0] bg-white text-[#171717] hover:bg-[#faf9f6]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#57534e]">{activePreset.corsNote}</p>
          </section>

          {/* Endpoint + Key + Model */}
          <section className="space-y-4">
            {settings.providerPreset === 'magpie' && (
              <div className="rounded-lg border border-[#0f766e]/25 bg-[#0f766e]/[0.04] p-3.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="magpie-web-url"
                    className="text-xs font-medium text-[#171717]"
                  >
                    Magpie Web 面板地址（用于登录 WorkBuddy / Trae 插件，同时决定顶部「Magpie 面板」跳转目标）
                  </label>
                  <a
                    href={
                      /^https?:\/\//i.test(settings.magpieWebUrl.trim())
                        ? settings.magpieWebUrl.trim()
                        : 'http://127.0.0.1:3430'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded bg-[#0f766e] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#115e59]"
                  >
                    <span>打开 Magpie 去登录</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  id="magpie-web-url"
                  type="url"
                  value={settings.magpieWebUrl}
                  onChange={(e) => onUpdateSettings({ magpieWebUrl: e.target.value })}
                  placeholder="http://127.0.0.1:3430 或你自托管的 https://magpie.example.com"
                  className="w-full rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[#57534e]">
                  Magpie 为后端网关（Go + 插件运行时），无法托管在纯静态 GitHub Pages 上。可在你本机运行（默认 3430 端口）或用仓库内的{' '}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">
                    companion/docker-compose.magpie.yml
                  </code>{' '}
                  自托管到服务器/NAS 后把地址填在这里。
                </p>
              </div>
            )}

            <div>
              <label
                htmlFor="llm-base-url"
                className="mb-1 block text-xs font-medium text-[#171717]"
              >
                API Base URL
              </label>
              <input
                id="llm-base-url"
                type="url"
                value={settings.apiBaseUrl}
                onChange={(e) => onUpdateSettings({ apiBaseUrl: e.target.value })}
                placeholder="https://api.deepseek.com/v1"
                className="w-full rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="llm-api-key"
                className="mb-1 flex items-center justify-between text-xs font-medium text-[#171717]"
              >
                <span>API Key</span>
                <span className="inline-flex items-center gap-1 font-normal text-[#047857]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  仅保存在本地浏览器 localStorage
                </span>
              </label>
              <div className="relative">
                <input
                  id="llm-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={settings.apiKey}
                  onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                  placeholder={
                    settings.providerPreset === 'ollama'
                      ? '本地 Ollama 可留空'
                      : settings.providerPreset === 'magpie'
                        ? '本机默认 magpie，远程填写 Gateway Key'
                        : 'sk-...'
                  }
                  className="w-full rounded-lg border border-[#e5e5e0] bg-white py-2 pr-10 pl-3 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#57534e] hover:text-[#171717]"
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="llm-model"
                    className="block text-xs font-medium text-[#171717]"
                  >
                    Model 名称
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleFetchModels()}
                    disabled={loadingModels || !settings.apiBaseUrl.trim()}
                    className="inline-flex items-center gap-1 rounded border border-[#e5e5e0] bg-[#faf9f6] px-2 py-0.5 text-[11px] font-medium text-[#0f766e] transition-colors hover:border-[#0f766e]/40 hover:bg-[#0f766e]/5 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                    <span>{loadingModels ? '拉取中...' : '拉取模型列表'}</span>
                  </button>
                </div>
                <input
                  id="llm-model"
                  type="text"
                  value={settings.model}
                  onChange={(e) => onUpdateSettings({ model: e.target.value })}
                  placeholder={
                    settings.providerPreset === 'magpie'
                      ? '点击右上角「拉取模型列表」选择（如 workbuddy/... 或 trae/...）'
                      : activePreset.defaultModel || 'deepseek-chat'
                  }
                  className="w-full rounded-lg border border-[#e5e5e0] bg-white px-3 py-2 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
                {modelsError && (
                  <p className="mt-1.5 text-[11px] text-[#be123c]">{modelsError}</p>
                )}
                {(fetchedModels.length > 0 ? fetchedModels : activePreset.suggestedModels).length >
                  0 && (
                  <div className="mt-1.5 space-y-1">
                    {fetchedModels.length > 0 && (
                      <div className="text-[11px] text-[#047857]">
                        已同步 {fetchedModels.length} 个可用模型，点击选用：
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto">
                      <div className="flex flex-wrap gap-1.5">
                        {(fetchedModels.length > 0
                          ? fetchedModels
                          : activePreset.suggestedModels
                        ).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => onUpdateSettings({ model: m })}
                            className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                              settings.model === m
                                ? 'border-[#0f766e] bg-[#0f766e]/10 text-[#0f766e]'
                                : 'border-[#e5e5e0] bg-[#faf9f6] text-[#57534e] hover:text-[#171717]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="llm-temp"
                  className="mb-1 flex items-center justify-between text-xs font-medium text-[#171717]"
                >
                  <span>Temperature</span>
                  <span className="font-mono text-[#0f766e]">{settings.temperature.toFixed(2)}</span>
                </label>
                <input
                  id="llm-temp"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.temperature}
                  onChange={(e) => onUpdateSettings({ temperature: Number(e.target.value) })}
                  className="mt-2 w-full accent-[#0f766e]"
                />
                <div className="flex justify-between text-[10px] text-[#57534e]">
                  <span>严谨 0.0</span>
                  <span>发散 1.0</span>
                </div>
              </div>
            </div>

            {/* Test LLM Connection */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115e59] disabled:opacity-60"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5" />
                )}
                <span>{testing ? '正在测试连接...' : '测试模型连接'}</span>
              </button>

              {testResult && (
                <div
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs ${
                    testResult.ok
                      ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]'
                      : 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c]'
                  }`}
                >
                  {testResult.ok ? (
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        连接成功（{testResult.latencyMs}ms），模型回复：{testResult.reply}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{testResult.error}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Local Python Companion */}
          <section className="space-y-3 rounded-lg border border-[#e5e5e0] bg-[#faf9f6] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#0f766e]" />
                <h3 className="text-xs font-semibold text-[#171717]">
                  本地 Python 辅助服务（可选）
                </h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    companionHealth.online
                      ? 'bg-[#ecfdf5] text-[#047857]'
                      : 'bg-[#e5e5e0] text-[#57534e]'
                  }`}
                >
                  {companionHealth.online
                    ? companionHealth.playwrightAvailable
                      ? '在线 · Playwright 可用'
                      : '在线 · 仅 HTTP/代理'
                    : '未连接'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCheckCompanion}
                disabled={checkingHealth}
                className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
              >
                <RefreshCw className={`h-3 w-3 ${checkingHealth ? 'animate-spin' : ''}`} />
                <span>检测状态</span>
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="companion-url"
                  className="mb-1 block text-xs font-medium text-[#57534e]"
                >
                  辅助服务地址
                </label>
                <input
                  id="companion-url"
                  type="url"
                  value={settings.companionUrl}
                  onChange={(e) => onUpdateSettings({ companionUrl: e.target.value })}
                  placeholder="http://127.0.0.1:8787"
                  className="w-full rounded-md border border-[#e5e5e0] bg-white px-2.5 py-1.5 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-[#e5e5e0] bg-white p-2.5">
                <input
                  type="checkbox"
                  checked={settings.useCompanionProxy}
                  onChange={(e) => onUpdateSettings({ useCompanionProxy: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded accent-[#0f766e]"
                />
                <span className="text-xs leading-relaxed text-[#171717]">
                  <span className="font-medium">通过本地代理转发 LLM 请求</span>
                  <span className="block text-[11px] text-[#57534e]">
                    用于绕开浏览器 CORS 跨域限制或从网页端调用本地 Ollama
                  </span>
                </span>
              </label>
            </div>
            <div className="border-t border-[#e5e5e0] pt-3">
              <label
                htmlFor="github-token"
                className="mb-1 flex items-center justify-between text-xs font-medium text-[#171717]"
              >
                <span>GitHub Personal Access Token（可选 · 深度源码分析免限流）</span>
                <span className="font-normal text-[#57534e]">仅存本地 · 导出 JSON 自动剥离</span>
              </label>
              <div className="relative">
                <input
                  id="github-token"
                  type={showGithubToken ? 'text' : 'password'}
                  value={settings.githubToken ?? ''}
                  onChange={(e) => onUpdateSettings({ githubToken: e.target.value })}
                  placeholder="ghp_... 或 github_pat_...（留空则优先复用本地代理 / gh CLI）"
                  className="w-full rounded-md border border-[#e5e5e0] bg-white py-1.5 pr-9 pl-2.5 font-mono text-xs text-[#171717] focus:border-[#0f766e] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowGithubToken((prev) => !prev)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[#57534e] hover:text-[#171717]"
                  aria-label={showGithubToken ? '隐藏 GitHub Token' : '显示 GitHub Token'}
                >
                  {showGithubToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-[#57534e]">
                可将 GitHub API 配额从匿名 60 次/小时提升至 5000 次/小时，并支持读取私有仓库完整源码；若本机已启动最新版代理（<code className="rounded bg-white px-1 font-mono text-[10px]">companion/proxy_zero_deps.py</code>），公开仓库无需填写也可免限流扫描完整代码树。
              </p>
            </div>
          </section>

          {/* Workspace Backup / Import / Reset */}
          <section className="space-y-3 border-t border-[#e5e5e0] pt-4">
            <h3 className="text-xs font-semibold tracking-wide text-[#57534e] uppercase">
              工作台数据管理
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportWorkspace}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
              >
                <Download className="h-3.5 w-3.5 text-[#0f766e]" />
                <span>下载工作台 JSON 备份</span>
              </button>

              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e5e0] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#faf9f6]"
              >
                <Upload className="h-3.5 w-3.5 text-[#0f766e]" />
                <span>导入 JSON 备份</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />

              <div className="ml-auto">
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-1.5 text-xs font-medium text-[#be123c] hover:bg-[#ffe4e6]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>重置工作台</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-2.5 py-1 text-xs">
                    <span className="font-medium text-[#be123c]">确认清空所有简历与 JD？</span>
                    <button
                      type="button"
                      onClick={() => {
                        onResetWorkspace();
                        setConfirmReset(false);
                        onNotify('工作台已重置（已保留当前模型配置）。', 'info');
                        onClose();
                      }}
                      className="rounded bg-[#be123c] px-2 py-0.5 font-medium text-white hover:bg-[#9f1239]"
                    >
                      确认清空
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded border border-[#e5e5e0] bg-white px-2 py-0.5 text-[#57534e] hover:text-[#171717]"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>
            </div>
            <p className="text-[11px] text-[#57534e]">
              导出 JSON 默认自动剥离 API Key 与 GitHub Token；重置工作台不会清空你已配置的模型接口与密钥。
            </p>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-[#e5e5e0] bg-[#faf9f6] px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#171717] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#292524]"
          >
            完成并关闭
          </button>
        </div>
      </div>
    </div>
  );
}
