import type { JdPlatform, JobDescription } from '../domain/types';

export interface CompanionHealth {
  online: boolean;
  playwrightAvailable: boolean;
  browserOpen: boolean;
  currentUrl: string | null;
}

export interface CompanionJdResult {
  ok: boolean;
  platform: JdPlatform;
  sourceUrl: string;
  title: string;
  company: string;
  salary: string;
  location: string;
  rawText: string;
  blockedReason: string | null;
}

const VALID_PLATFORMS = new Set<JdPlatform>([
  'boss',
  'zhilian',
  '51job',
  'lagou',
  'liepin',
  'other',
]);

export function detectPlatformFromUrl(url: string): JdPlatform {
  const lower = url.toLowerCase();
  if (lower.includes('zhipin.com')) return 'boss';
  if (lower.includes('zhaopin.com')) return 'zhilian';
  if (lower.includes('51job.com')) return '51job';
  if (lower.includes('lagou.com')) return 'lagou';
  if (lower.includes('liepin.com')) return 'liepin';
  return 'other';
}

function normalizePlatform(value: unknown, url: string): JdPlatform {
  if (typeof value === 'string' && VALID_PLATFORMS.has(value as JdPlatform)) {
    return value as JdPlatform;
  }
  return detectPlatformFromUrl(url);
}

export function buildJdBookmarkletCode(): string {
  const script = [
    '(function(){',
    'function q(s){for(var i=0;i<s.length;i++){var e=document.querySelector(s[i]);if(e){var t=(e.textContent||"").replace(/\\s+/g," ").trim();if(t)return t;}}return "";}',
    'function qr(s){for(var i=0;i<s.length;i++){var e=document.querySelector(s[i]);if(e){var t=(e.innerText||e.textContent||"").trim();if(t.length>30)return t;}}return "";}',
    'var h=location.hostname.toLowerCase(),p="other",ti="",co="",sa="",lo="",rt="";',
    'if(h.indexOf("zhipin.com")>-1){p="boss";ti=q([".job-banner .name h1",".info-primary .name h1","h1"]);sa=q([".job-banner .salary",".info-primary .salary"]);co=q([".sider-company .company-info a[title]",".sider-company .company-info",".company-name"]);lo=q([".job-banner .text-city",".info-primary p a",".location-address"]);rt=qr([".job-detail-section .job-sec-text",".job-sec-text",".detail-content"]);}',
    'else if(h.indexOf("zhaopin.com")>-1){p="zhilian";ti=q([".summary-plane__title",".job-summary h1","h1"]);sa=q([".summary-plane__salary",".job-summary .salary"]);co=q([".company__title",".company-name"]);lo=q([".summary-plane__info li",".job-address__content-text"]);rt=qr([".describtion__detail-content",".job-detail__content"]);}',
    'else if(h.indexOf("51job.com")>-1){p="51job";ti=q([".cn h1",".job-title","h1"]);sa=q([".cn strong",".salary"]);co=q([".cname a",".com_name"]);lo=q([".cn .msg.ltype",".area"]);rt=qr([".bmsg.job_msg",".job_msg"]);}',
    'else if(h.indexOf("lagou.com")>-1){p="lagou";ti=q([".position-head-content-position-name",".job-name .name","h1"]);sa=q([".salary",".position-head-content .salary"]);co=q([".company",".job_company .fl"]);lo=q([".work_addr",".position-head-content .city"]);rt=qr([".job-detail",".job_bt"]);}',
    'else if(h.indexOf("liepin.com")>-1){p="liepin";ti=q([".name-box .title",".job-apply-content .name","h1"]);sa=q([".name-box .salary",".salary"]);co=q([".company-info-container .name",".company-card .name"]);lo=q([".job-properties span",".basic-info span"]);rt=qr([".job-intro-container",".paragraph-box"]);}',
    'if(!ti)ti=q(["h1"])||document.title;',
    'if(!rt)rt=(document.body.innerText||"").trim().slice(0,12000);',
    'var pl=JSON.stringify({__cv_agent_jd:true,platform:p,sourceUrl:location.href,title:ti,company:co,salary:sa,location:lo,rawText:rt});',
    'function toast(m){var d=document.createElement("div");d.textContent=m;d.style.cssText="position:fixed;right:20px;bottom:20px;z-index:2147483647;background:#0f172a;color:#f8fafc;padding:12px 16px;border-radius:10px;font-size:13px;font-family:sans-serif;box-shadow:0 10px 25px rgba(0,0,0,0.28);";document.body.appendChild(d);setTimeout(function(){d.remove();},3600);}',
    'function modal(){var ov=document.createElement("div");ov.style.cssText="position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;";var bx=document.createElement("div");bx.style.cssText="background:#fff;color:#0f172a;width:min(560px,100%);border-radius:12px;padding:16px;font-family:sans-serif;box-shadow:0 16px 40px rgba(0,0,0,0.3);";var hd=document.createElement("div");hd.style.cssText="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:600;font-size:14px;";hd.textContent="浏览器禁止自动复制，请按 Ctrl+C / Cmd+C 复制后粘贴到 cv-agent";var bt=document.createElement("button");bt.textContent="关闭";bt.style.cssText="border:1px solid #cbd5e1;background:#f8fafc;border-radius:6px;padding:4px 10px;cursor:pointer;";bt.onclick=function(){ov.remove();};hd.appendChild(bt);var ta=document.createElement("textarea");ta.value=pl;ta.style.cssText="width:100%;height:180px;font-size:12px;font-family:monospace;padding:8px;border:1px solid #cbd5e1;border-radius:8px;box-sizing:border-box;";bx.appendChild(hd);bx.appendChild(ta);ov.appendChild(bx);document.body.appendChild(ov);ta.focus();ta.select();}',
    'if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(pl).then(function(){toast("已复制 JD 到剪贴板，请回到 cv-agent 粘贴。");}).catch(modal);}else{modal();}',
    '})();',
  ].join('');
  return `javascript:${script}`;
}

export function parseBookmarkletPayload(input: string): Partial<JobDescription> | null {
  const trimmed = input.trim().replace(/^CV_AGENT_JD:\s*/i, '');
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.__cv_agent_jd !== true) return null;

  const sourceUrl = typeof obj.sourceUrl === 'string' ? obj.sourceUrl.trim() : '';
  return {
    title: typeof obj.title === 'string' ? obj.title.trim() : '',
    company: typeof obj.company === 'string' ? obj.company.trim() : '',
    salary: typeof obj.salary === 'string' ? obj.salary.trim() : '',
    location: typeof obj.location === 'string' ? obj.location.trim() : '',
    sourceUrl,
    platform: normalizePlatform(obj.platform, sourceUrl),
    source: 'bookmarklet',
    rawText: typeof obj.rawText === 'string' ? obj.rawText.trim() : '',
  };
}

function normalizeCompanionBase(companionUrl: string): string {
  const base = companionUrl.trim().replace(/\/$/, '');
  if (!base) {
    throw new Error('请先填写本地辅助服务地址（默认 http://127.0.0.1:8787）。');
  }
  return base;
}

function mapCompanionJdResponse(raw: Record<string, unknown>, fallbackUrl = ''): CompanionJdResult {
  const sourceUrl = typeof raw.source_url === 'string' ? raw.source_url : fallbackUrl;
  return {
    ok: Boolean(raw.ok),
    platform: normalizePlatform(raw.platform, sourceUrl),
    sourceUrl,
    title: typeof raw.title === 'string' ? raw.title : '',
    company: typeof raw.company === 'string' ? raw.company : '',
    salary: typeof raw.salary === 'string' ? raw.salary : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    rawText: typeof raw.raw_text === 'string' ? raw.raw_text : '',
    blockedReason: typeof raw.blocked_reason === 'string' && raw.blocked_reason ? raw.blocked_reason : null,
  };
}

export async function checkCompanionHealth(companionUrl: string): Promise<CompanionHealth> {
  const base = companionUrl.trim().replace(/\/$/, '');
  if (!base) {
    return { online: false, playwrightAvailable: false, browserOpen: false, currentUrl: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${base}/health`, { method: 'GET', signal: controller.signal });
    if (!res.ok) {
      return { online: false, playwrightAvailable: false, browserOpen: false, currentUrl: null };
    }
    const data = (await res.json()) as Record<string, unknown>;
    return {
      online: true,
      playwrightAvailable: Boolean(data.playwright_available),
      browserOpen: Boolean(data.browser_open),
      currentUrl: typeof data.current_url === 'string' ? data.current_url : null,
    };
  } catch {
    return { online: false, playwrightAvailable: false, browserOpen: false, currentUrl: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJdViaCompanionUrl(
  companionUrl: string,
  url: string,
): Promise<CompanionJdResult> {
  const base = normalizeCompanionBase(companionUrl);
  const res = await fetch(`${base}/api/jd/fetch-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.trim() }),
  });
  if (!res.ok) {
    throw new Error(`本地抓取服务返回错误（HTTP ${res.status}）。`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return mapCompanionJdResponse(data, url.trim());
}

export async function openCompanionBrowser(
  companionUrl: string,
  url?: string,
): Promise<{ ok: boolean; browserOpen: boolean; currentUrl: string | null; message: string }> {
  const base = normalizeCompanionBase(companionUrl);
  const res = await fetch(`${base}/api/jd/browser/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url?.trim() ?? '' }),
  });
  if (!res.ok) {
    throw new Error(`启动本地受控浏览器失败（HTTP ${res.status}）。`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return {
    ok: Boolean(data.ok),
    browserOpen: Boolean(data.browser_open),
    currentUrl: typeof data.current_url === 'string' ? data.current_url : null,
    message: typeof data.message === 'string' ? data.message : '',
  };
}

export async function extractJdFromCompanionBrowser(
  companionUrl: string,
): Promise<CompanionJdResult> {
  const base = normalizeCompanionBase(companionUrl);
  const res = await fetch(`${base}/api/jd/browser/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    throw new Error(`从本地浏览器提取 JD 失败（HTTP ${res.status}）。`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return mapCompanionJdResponse(data);
}

export async function closeCompanionBrowser(companionUrl: string): Promise<{ ok: boolean }> {
  const base = normalizeCompanionBase(companionUrl);
  const res = await fetch(`${base}/api/jd/browser/close`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    throw new Error(`关闭本地浏览器失败（HTTP ${res.status}）。`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return { ok: Boolean(data.ok) };
}
