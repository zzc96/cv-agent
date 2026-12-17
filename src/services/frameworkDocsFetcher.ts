import type { LlmSettings } from '../domain/types';

export interface FetchedOfficialDoc {
  url: string;
  resolvedUrl: string;
  title: string;
  content: string;
  contentType: string;
  truncated: boolean;
  via: 'direct' | 'companion';
}

const MAX_DOC_CHARS = 18000;

export function normalizeOfficialDocUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim();
  const githubBlobMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i.exec(
    cleaned,
  );
  if (githubBlobMatch) {
    const [, owner, repo, ref, filePath] = githubBlobMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`;
  }
  return cleaned;
}

function isDirectCorsFriendlyUrl(resolvedUrl: string): boolean {
  return (
    /^https:\/\/raw\.githubusercontent\.com\//i.test(resolvedUrl) ||
    /\/llms(?:-full)?\.txt$/i.test(resolvedUrl) ||
    /\.md(?:\?.*)?$/i.test(resolvedUrl)
  );
}

function stripHtmlFallback(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const withoutNoise = html
    .replace(/<(script|style|noscript|nav|header|footer|aside|svg)[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<(h[1-4]|p|li|pre|div|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: withoutNoise };
}

function inferTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    return segments[segments.length - 1] || parsed.hostname;
  } catch {
    return '官方文档';
  }
}

export interface GithubRepoRef {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
}

export type RepoFileCategory =
  | 'architecture'
  | 'context'
  | 'tools_mcp'
  | 'memory'
  | 'multi_agent'
  | 'sandbox_security'
  | 'rag_retrieval'
  | 'rl_training'
  | 'overview';

export const REPO_CATEGORY_LABELS: Record<RepoFileCategory, string> = {
  architecture: '架构编排',
  context: '上下文工程',
  tools_mcp: '工具/MCP/Skills',
  memory: '长期记忆',
  multi_agent: '多Agent协作',
  sandbox_security: '沙箱/安全',
  rag_retrieval: '检索/切片/重排',
  rl_training: 'RL/后训练/算法',
  overview: '总览文档',
};

export interface DiscoveredRepoFile {
  path: string;
  category: RepoFileCategory;
  score: number;
  rawUrl: string;
  blobUrl: string;
}

export interface DiscoveredGithubRepo {
  owner: string;
  repo: string;
  branch: string;
  description: string;
  files: DiscoveredRepoFile[];
}

export interface FetchedRepoBundle {
  repoUrl: string;
  branch: string;
  fetchedFiles: Array<{ path: string; category: RepoFileCategory; chars: number }>;
  content: string;
  truncated: boolean;
}

export function parseGithubRepoUrl(rawUrl: string): GithubRepoRef | null {
  const cleaned = rawUrl.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const treeMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)(?:\/(.+))?$/i.exec(
    cleaned,
  );
  if (treeMatch) {
    return {
      owner: treeMatch[1],
      repo: treeMatch[2],
      branch: treeMatch[3],
      subpath: treeMatch[4] || '',
    };
  }
  const rootMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)$/i.exec(cleaned);
  if (rootMatch) {
    return {
      owner: rootMatch[1],
      repo: rootMatch[2],
    };
  }
  return null;
}

export function parseGithubPagesUrl(rawUrl: string): GithubRepoRef | null {
  const cleaned = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }
  if (!/^https?:$/i.test(parsed.protocol)) return null;
  const hostMatch = /^([a-z0-9-]+)\.github\.io$/i.exec(parsed.hostname);
  if (!hostMatch) return null;
  const owner = hostMatch[1];
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { owner, repo: `${owner}.github.io` };
  }
  const repo = segments[0];
  if (/\.[a-z0-9]{2,5}$/i.test(repo)) {
    return { owner, repo: `${owner}.github.io` };
  }
  return { owner, repo };
}

const IGNORED_PATH_REGEX =
  /(?:^|\/)(?:node_modules|dist|build|vendor|third_party|__pycache__|\.git|\.github|\.vitepress|\.docusaurus|\.next|\.nuxt|tests?|__tests__|fixtures|testdata|migrations|examples\/assets|assets|images|img|locales|i18n|benchmarks|public)(?:\/|$)|(?:^|\/)(?:changelog|license|contributing[^/]*|code_of_conduct|security_policy|releasing|install|start|dev|seo-review|source)\.md$|\.run\.md$|\.(?:png|jpg|jpeg|gif|svg|webp|ico|pdf|zip|tar|gz|lock|sum|json|yaml|yml|toml|css|scss|html|map|woff2?|ttf|onnx|ort)$/i;

const LOCALE_README_REGEX = /(?:^|\/)README_[a-z]{2}(?:_[A-Z]{2})?\.md$/i;
const TRANSLATION_DUPLICATE_REGEX = /(?:^|\/)(?:translations\/[a-z]{2}\/|content\/en\/)/i;

const CATEGORY_PATTERNS: Array<{ category: RepoFileCategory; regex: RegExp }> = [
  {
    category: 'rl_training',
    regex:
      /\b(?:grpo|dapo|gspo|ppo|rlhf|cispo|opd|opsd|dpo|sft|lora|qlora|verl|trl|retool|toolrl|alfworld|swegym|pytrio|tinker)\b|search[-_]?r1|loss[-_]?functions?|reward|rollout|post[-_]?train|distill|reinforce|tournament[-_]?grpo|vision[-_]?grpo|agentopsd/i,
  },
  {
    category: 'multi_agent',
    regex: /subagent|multi[-_]?agent|handoff|swarm|orchestrat|delegat|team|supervisor|planner|coordinator|msghub/i,
  },
  {
    category: 'memory',
    regex: /memory|deermem|mem0|honcho|eviction|long[-_]?term|recall|persistence|checkpointer/i,
  },
  {
    category: 'context',
    regex: /context|compact|summariz|continuity|budget|loop[-_]?detect|dangling|prompt|token[-_]?budget/i,
  },
  {
    category: 'tools_mcp',
    regex: /\bmcp\b|tool[-_]?search|deferred|skills?|function[-_]?call|tool[-_]?call|approval|hitl|plugin/i,
  },
  {
    category: 'sandbox_security',
    regex: /sandbox|security|guardrail|isolation|lease|authz|permission|trust[-_]?boundary|provisioner/i,
  },
  {
    category: 'rag_retrieval',
    regex:
      /rag|retriev|rerank|chunk|hybrid|deepdoc|knowledge|citation|indexer|indexing|(?:search|vector|inverted)[-_]?index|vector|bm25|embedding/i,
  },
  {
    category: 'architecture',
    regex: /architecture|design|workflow|graph|scheduler|runtime|agent\.py$|agent\.go$|compose|state|engine/i,
  },
];

export function scoreAndSelectRepoFiles(
  paths: string[],
  owner: string,
  repo: string,
  branch: string,
  subpath = '',
  maxFiles = 24,
): DiscoveredRepoFile[] {
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const hasPrimaryNonTranslationDocs = paths.some(
    (p) =>
      /\.(?:md|mdx)$/i.test(p) &&
      !IGNORED_PATH_REGEX.test(p) &&
      !LOCALE_README_REGEX.test(p) &&
      !TRANSLATION_DUPLICATE_REGEX.test(p) &&
      /(?:^|\/)(?:docs?|experiments)\//i.test(p),
  );
  const scored: DiscoveredRepoFile[] = [];

  for (const path of paths) {
    if (prefix && !path.startsWith(prefix)) continue;
    if (IGNORED_PATH_REGEX.test(path) || LOCALE_README_REGEX.test(path)) continue;
    if (hasPrimaryNonTranslationDocs && TRANSLATION_DUPLICATE_REGEX.test(path)) continue;

    const lower = path.toLowerCase();
    const isMarkdown = lower.endsWith('.md') || lower.endsWith('.mdx');
    const isSource = /\.(?:py|go|ts|tsx|rs|java)$/.test(lower);
    if (!isMarkdown && !isSource) continue;
    if (lower.includes('test_') || lower.includes('_test.') || lower.includes('.spec.')) continue;

    let category: RepoFileCategory | null = null;
    for (const rule of CATEGORY_PATTERNS) {
      if (rule.regex.test(path)) {
        category = rule.category;
        break;
      }
    }

    const isRootReadme = /^readme\.md$/i.test(path);
    const isDocsFile = /(?:^|\/)docs?\//i.test(path) && isMarkdown;
    const isExperimentChapter = /^experiments\/[^/]+\/readme\.md$/i.test(path);
    if (!category) {
      if (isRootReadme || isDocsFile || isExperimentChapter) {
        category = 'overview';
      } else {
        continue;
      }
    }

    let score = 0;
    if (isDocsFile) score += 36;
    if (isExperimentChapter) score += 42;
    if (isMarkdown && /architecture|design/i.test(path)) score += 32;
    if (isMarkdown && /(?:^|\/)docs\/(?:content\/)?guide\//i.test(path)) score += 28;
    if (isMarkdown && category === 'rl_training') score += 24;
    if (
      isExperimentChapter &&
      /\/(?:grpo|dapo|gspo|loss-functions|general-opd|opsd|search-r1|retool|toolrl)\//i.test(path)
    ) {
      score += 8;
    }
    if (isRootReadme) score += 18;
    if (isSource) score += 14;
    if (/(?:middleware|core|executor|scheduler|reranker|retrieval|eviction|tool_search|agent\.py|graph)/i.test(path)) {
      score += 18;
    }
    if (/(?:^|\/)(?:getting[-_]?started|quickstart|index)\.md$/i.test(path)) {
      score -= 18;
    }
    const depth = path.split('/').length;
    score -= Math.max(0, depth - 4) * 2;

    if (score <= 0) continue;

    scored.push({
      path,
      category,
      score,
      rawUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`,
      blobUrl: `https://github.com/${owner}/${repo}/blob/${branch}/${path}`,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const topScore = scored[0]?.score ?? 0;
  const diversityMinScore = Math.max(24, topScore - 40);

  // Round-robin pick across distinct high-signal categories first for balanced multi-dimension coverage,
  // then fill remaining slots up to maxFiles by highest score so deep single-domain repos
  // (e.g. RL algorithm labs with 15+ chapters) are never artificially truncated at 3 files.
  const bucketOrder: RepoFileCategory[] = [
    'rl_training',
    'architecture',
    'context',
    'tools_mcp',
    'memory',
    'multi_agent',
    'sandbox_security',
    'rag_retrieval',
    'overview',
  ];
  const buckets = new Map<RepoFileCategory, DiscoveredRepoFile[]>();
  for (const cat of bucketOrder) buckets.set(cat, []);
  for (const item of scored) {
    buckets.get(item.category)?.push(item);
  }

  const selected: DiscoveredRepoFile[] = [];
  const seen = new Set<string>();
  for (let round = 0; round < 3 && selected.length < maxFiles; round += 1) {
    for (const cat of bucketOrder) {
      const candidate = buckets.get(cat)?.[round];
      if (!candidate || seen.has(candidate.path)) continue;
      if (candidate.score < diversityMinScore) continue;
      seen.add(candidate.path);
      selected.push(candidate);
      if (selected.length >= maxFiles) break;
    }
  }
  for (const candidate of scored) {
    if (selected.length >= maxFiles) break;
    if (seen.has(candidate.path)) continue;
    seen.add(candidate.path);
    selected.push(candidate);
  }

  return selected;
}

export async function discoverGithubRepoDocs(rawUrl: string): Promise<DiscoveredGithubRepo> {
  const ref = parseGithubRepoUrl(rawUrl) ?? parseGithubPagesUrl(rawUrl);
  if (!ref) {
    throw new Error(
      '请输入有效的 GitHub 仓库或 GitHub Pages 链接，例如 https://github.com/bytedance/deer-flow',
    );
  }

  const headers = { Accept: 'application/vnd.github+json' };
  let branch = ref.branch || '';
  let description = '';

  const repoResp = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, { headers });
  if (!repoResp.ok) {
    if (repoResp.status === 403) {
      throw new Error(
        'GitHub 公开 API 匿名访问触发限流（60 次/小时）。请稍后再试，或直接粘贴具体文件的 github.com/.../blob/... 链接（raw.githubusercontent.com 无此限流）。',
      );
    }
    throw new Error(`无法读取 GitHub 仓库元数据（HTTP ${repoResp.status}），请确认仓库公开且地址正确。`);
  }
  const repoMeta = (await repoResp.json()) as {
    default_branch?: string;
    description?: string;
  };
  if (!branch) {
    branch = repoMeta.default_branch || 'main';
  }
  description = repoMeta.description || '';

  const treeResp = await fetch(
    `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers },
  );
  if (!treeResp.ok) {
    throw new Error(`拉取仓库目录树失败（HTTP ${treeResp.status}）。`);
  }
  const treeData = (await treeResp.json()) as {
    tree?: Array<{ path?: string; type?: string }>;
  };
  const blobPaths = (treeData.tree ?? [])
    .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
    .map((entry) => entry.path as string);

  const files = scoreAndSelectRepoFiles(blobPaths, ref.owner, ref.repo, branch, ref.subpath, 24);
  if (files.length === 0) {
    throw new Error('未在该仓库中发现可读的 Markdown 文档或核心源码文件。');
  }

  return {
    owner: ref.owner,
    repo: ref.repo,
    branch,
    description,
    files,
  };
}

export async function fetchGithubRepoBundle(
  repoInfo: DiscoveredGithubRepo,
  selectedPaths: string[],
  maxTotalChars = 32000,
): Promise<FetchedRepoBundle> {
  const chosen = repoInfo.files.filter((f) => selectedPaths.includes(f.path));
  if (chosen.length === 0) {
    throw new Error('请至少勾选 1 个文档或源码文件。');
  }

  const perFileBudget = Math.max(2500, Math.floor(maxTotalChars / chosen.length));
  const fetchedFiles: Array<{ path: string; category: RepoFileCategory; chars: number }> = [];
  const sections: string[] = [];
  let truncated = false;

  const results = await Promise.all(
    chosen.map(async (file) => {
      try {
        const resp = await fetch(file.rawUrl, { method: 'GET' });
        if (!resp.ok) return null;
        const text = (await resp.text()).trim();
        if (!text) return null;
        return { file, text };
      } catch {
        return null;
      }
    }),
  );

  for (const entry of results) {
    if (!entry) continue;
    const isFileTruncated = entry.text.length > perFileBudget;
    if (isFileTruncated) truncated = true;
    const slice = entry.text.slice(0, perFileBudget).trim();
    fetchedFiles.push({
      path: entry.file.path,
      category: entry.file.category,
      chars: slice.length,
    });
    sections.push(
      `=== FILE: ${entry.file.path} [维度: ${REPO_CATEGORY_LABELS[entry.file.category]}] (URL: ${entry.file.blobUrl}) ===\n${slice}`,
    );
  }

  if (sections.length === 0) {
    throw new Error('所选 GitHub 原文拉取失败，请检查网络连接或手动粘贴正文。');
  }

  const combined = sections.join('\n\n');
  return {
    repoUrl: `https://github.com/${repoInfo.owner}/${repoInfo.repo}`,
    branch: repoInfo.branch,
    fetchedFiles,
    content: combined.slice(0, maxTotalChars + 2000),
    truncated: truncated || combined.length > maxTotalChars + 2000,
  };
}

export async function fetchOfficialDocContent(
  rawUrl: string,
  settings: LlmSettings,
): Promise<FetchedOfficialDoc> {
  const originalUrl = rawUrl.trim();
  if (!/^https?:\/\//i.test(originalUrl)) {
    throw new Error('请输入以 http:// 或 https:// 开头的官方文档或 GitHub 源码链接。');
  }

  const resolvedUrl = normalizeOfficialDocUrl(originalUrl);
  const companionBase = settings.companionUrl.trim().replace(/\/+$/, '');

  // 1. Try direct browser fetch first for GitHub raw / Markdown / llms.txt URLs (zero proxy required)
  if (isDirectCorsFriendlyUrl(resolvedUrl)) {
    try {
      const resp = await fetch(resolvedUrl, { method: 'GET' });
      if (resp.ok) {
        const contentType = resp.headers.get('content-type') || 'text/plain';
        const rawText = await resp.text();
        let title = inferTitleFromUrl(originalUrl);
        let content = rawText;

        if (contentType.includes('text/html') || /^\s*<!doctype\s+html/i.test(rawText)) {
          const stripped = stripHtmlFallback(rawText);
          title = stripped.title || title;
          content = stripped.text;
        } else {
          const mdHeading = /^#\s+(.+)$/m.exec(rawText);
          if (mdHeading) {
            title = mdHeading[1].trim();
          }
        }

        const truncated = content.length > MAX_DOC_CHARS;
        return {
          url: originalUrl,
          resolvedUrl,
          title,
          content: content.slice(0, MAX_DOC_CHARS).trim(),
          contentType,
          truncated,
          via: 'direct',
        };
      }
    } catch {
      // Fall through to companion proxy if direct fetch fails due to CORS or network.
    }
  }

  // 2. Fetch through local companion /api/docs/fetch (works for HTML doc portals like ragflow.io/docs/*)
  if (companionBase) {
    try {
      const resp = await fetch(`${companionBase}/api/docs/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: originalUrl }),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          url?: string;
          resolved_url?: string;
          title?: string;
          content?: string;
          content_type?: string;
          truncated?: boolean;
          error?: string | null;
        };
        if (data.ok && data.content) {
          return {
            url: data.url || originalUrl,
            resolvedUrl: data.resolved_url || resolvedUrl,
            title: data.title || inferTitleFromUrl(originalUrl),
            content: data.content,
            contentType: data.content_type || 'text/plain',
            truncated: Boolean(data.truncated),
            via: 'companion',
          };
        }
        throw new Error(data.error || '本地代理未能提取到有效文档正文。');
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('Failed to fetch')) {
        throw err;
      }
    }
  }

  throw new Error(
    '浏览器直连该官网文档被 CORS 限制，且本地代理未启动。你可以：1) 直接贴 GitHub 仓库或源码链接（免代理直连，如 github.com/owner/repo 或 .../blob/...）；2) 运行最新版 python3 companion/proxy_zero_deps.py 后重试；3) 或直接复制官网正文粘贴到下方文本框提炼。',
  );
}

export interface DiscoveredDocsSitePage {
  url: string;
  path: string;
  title: string;
  category: RepoFileCategory;
  score: number;
}

export interface DiscoveredDocsSite {
  url: string;
  siteTitle: string;
  docsEntryUrl: string | null;
  githubRepoUrl: string | null;
  totalDiscovered: number;
  pages: DiscoveredDocsSitePage[];
}

export interface FetchedDocsSiteBundle {
  fetchedPages: Array<{ url: string; title: string; chars: number }>;
  content: string;
  truncated: boolean;
}

function normalizeCategory(raw: string | undefined): RepoFileCategory {
  if (raw && raw in REPO_CATEGORY_LABELS) {
    return raw as RepoFileCategory;
  }
  return 'overview';
}

export async function discoverDocsSite(
  rawUrl: string,
  settings: LlmSettings,
): Promise<DiscoveredDocsSite> {
  const originalUrl = rawUrl.trim();
  if (!/^https?:\/\//i.test(originalUrl)) {
    throw new Error('请输入以 http:// 或 https:// 开头的官网文档链接。');
  }
  const companionBase = settings.companionUrl.trim().replace(/\/+$/, '');
  if (!companionBase) {
    throw new Error(
      '扫描官网多页面目录需要本地代理以绕过浏览器 CORS：请在 companion 目录执行 git pull && python3 proxy_zero_deps.py 后重试，或直接粘贴该项目的 GitHub 仓库链接（免代理直连扫描）。',
    );
  }

  let resp: Response;
  try {
    resp = await fetch(`${companionBase}/api/docs/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: originalUrl }),
    });
  } catch {
    throw new Error(
      '未能连接到本地代理（无法扫描官网多页面目录）。请在 companion 目录运行最新版 python3 proxy_zero_deps.py，或直接粘贴该框架的 GitHub 仓库链接（免代理直连）。',
    );
  }

  if (resp.status === 404) {
    throw new Error(
      '检测到本机运行的是旧版代理脚本（缺少 /api/docs/discover 多页目录扫描接口）。请在 companion 目录执行 git pull 并重启 python3 proxy_zero_deps.py 后重试。',
    );
  }
  if (!resp.ok) {
    throw new Error(`本地代理扫描官网目录失败（HTTP ${resp.status}）。`);
  }

  const data = (await resp.json()) as {
    ok?: boolean;
    url?: string;
    site_title?: string;
    docs_entry_url?: string | null;
    github_repo_url?: string | null;
    total_discovered?: number;
    pages?: Array<{
      url: string;
      path: string;
      title: string;
      category?: string;
      score?: number;
    }>;
    error?: string | null;
  };

  if (!data.ok) {
    throw new Error(data.error || '未能从该官网发现文档目录。');
  }

  const pages: DiscoveredDocsSitePage[] = (data.pages ?? []).map((p) => ({
    url: p.url,
    path: p.path,
    title: p.title,
    category: normalizeCategory(p.category),
    score: Number(p.score ?? 0),
  }));

  return {
    url: data.url || originalUrl,
    siteTitle: data.site_title || originalUrl,
    docsEntryUrl: data.docs_entry_url ?? null,
    githubRepoUrl: data.github_repo_url ?? null,
    totalDiscovered: Number(data.total_discovered ?? pages.length),
    pages,
  };
}

export async function fetchDocsSiteBundle(
  selectedUrls: string[],
  settings: LlmSettings,
  maxTotalChars = 32000,
): Promise<FetchedDocsSiteBundle> {
  const cleaned = selectedUrls.map((u) => u.trim()).filter(Boolean).slice(0, 12);
  if (cleaned.length === 0) {
    throw new Error('请至少勾选 1 个官网文档页面。');
  }
  const companionBase = settings.companionUrl.trim().replace(/\/+$/, '');
  if (!companionBase) {
    throw new Error('批量抓取官网文档页面需要启动本地代理（companion/proxy_zero_deps.py）。');
  }

  const resp = await fetch(`${companionBase}/api/docs/fetch-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls: cleaned, max_total_chars: maxTotalChars }),
  });

  if (resp.status === 404) {
    throw new Error(
      '本机代理脚本为旧版本（缺少 /api/docs/fetch-batch 接口），请在 companion 目录执行 git pull 并重启 python3 proxy_zero_deps.py。',
    );
  }
  if (!resp.ok) {
    throw new Error(`批量抓取官网文档失败（HTTP ${resp.status}）。`);
  }

  const data = (await resp.json()) as {
    ok?: boolean;
    fetched_pages?: Array<{ url: string; title: string; chars: number }>;
    content?: string;
    truncated?: boolean;
    error?: string | null;
  };

  if (!data.ok || !data.content) {
    throw new Error(data.error || '未能从所选页面提取到有效文档正文。');
  }

  return {
    fetchedPages: data.fetched_pages ?? [],
    content: data.content,
    truncated: Boolean(data.truncated),
  };
}
