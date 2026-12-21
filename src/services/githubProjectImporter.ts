import { parseGithubPagesUrl, parseGithubRepoUrl, type GithubRepoRef } from './frameworkDocsFetcher';

export type ProjectRepoFileRole = 'readme' | 'manifest' | 'source' | 'eval_config';

export interface SelectedProjectRepoFile {
  path: string;
  role: ProjectRepoFileRole;
  score: number;
  rawUrl: string;
  blobUrl: string;
}

export interface FetchedProjectRepoFile {
  path: string;
  role: ProjectRepoFileRole;
  chars: number;
  truncated: boolean;
  content: string;
}

export interface GithubProjectContext {
  owner: string;
  repo: string;
  branch: string;
  subpath: string;
  repoUrl: string;
  homepage: string;
  description: string;
  primaryLanguage: string;
  topics: string[];
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string;
  suggestedPeriod: string;
  totalFiles: number;
  hasTests: boolean;
  directorySummary: string;
  detectedDependencies: string[];
  fetchedFiles: FetchedProjectRepoFile[];
  fetchMode: 'github_api' | 'raw_fallback';
  promptBlock: string;
  originalTextDigest: string;
}

const ROLE_LABELS: Record<ProjectRepoFileRole, string> = {
  readme: '项目文档/架构说明',
  manifest: '依赖与构建清单',
  source: '核心源码实现',
  eval_config: '评测/训练/配置脚本',
};

const IGNORED_PROJECT_PATH_REGEX =
  /(?:^|\/)(?:node_modules|dist|build|out|target|vendor|third_party|__pycache__|\.git|\.github|\.vitepress|\.docusaurus|\.next|\.nuxt|\.venv|venv|env|coverage|assets|images|img|icons|fonts|public|static|locales|i18n|migrations|fixtures|testdata|mocks|snapshots|__snapshots__)(?:\/|$)|(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|changelog\.md|license(?:\.md|\.txt)?|contributing\.md|code_of_conduct\.md|security\.md)$|\.(?:png|jpg|jpeg|gif|svg|webp|ico|pdf|zip|tar|gz|tgz|whl|pyc|pyo|so|dylib|dll|exe|bin|wasm|map|min\.js|min\.css|d\.ts|woff2?|ttf|eot|mp4|mp3|wav|onnx|ort|pt|pth|ckpt|safetensors|parquet|csv|tsv|sqlite|db|css|scss|less|sass)$/i;

const TEST_PATH_REGEX =
  /(?:^|\/)(?:tests?|__tests__|spec|e2e)(?:\/|$)|(?:^|\/)test_[^/]+$|(?:_test|\.(?:test|spec))\.[a-z0-9]+$/i;

const MANIFEST_BASENAMES = new Set([
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'setup.cfg',
  'go.mod',
  'cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'cmakelists.txt',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'makefile',
]);

const SOURCE_EXT_REGEX = /\.(?:py|ts|tsx|js|jsx|go|rs|java|kt|cpp|cc|c|h|hpp|scala|swift|cs|rb|php)$/i;

export function parseGithubProjectUrl(rawUrl: string): GithubRepoRef | null {
  let cleaned = rawUrl.trim();
  if (!cleaned) return null;
  if (/^github\.com\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  let normalized = cleaned;
  try {
    const url = new URL(cleaned);
    url.search = '';
    url.hash = '';
    normalized = url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }

  const blobMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i.exec(
    normalized,
  );
  if (blobMatch) {
    return {
      owner: blobMatch[1],
      repo: blobMatch[2].replace(/\.git$/i, ''),
      branch: blobMatch[3],
      subpath: '',
    };
  }

  return parseGithubRepoUrl(normalized) ?? parseGithubPagesUrl(normalized);
}

function formatYearMonth(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate.trim());
  return match ? `${match[1]}.${match[2]}` : '';
}

export function buildSuggestedPeriod(createdAt: string, pushedAt: string): string {
  const start = formatYearMonth(createdAt);
  const end = formatYearMonth(pushedAt);
  if (!start && !end) return '';
  if (!end || start === end) return start || end;
  return `${start} - ${end}`;
}

export function selectGithubProjectFiles(
  paths: string[],
  owner: string,
  repo: string,
  branch: string,
  subpath = '',
  maxFiles = 10,
): SelectedProjectRepoFile[] {
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const readmes: SelectedProjectRepoFile[] = [];
  const manifests: SelectedProjectRepoFile[] = [];
  const sources: SelectedProjectRepoFile[] = [];
  const evalConfigs: SelectedProjectRepoFile[] = [];

  for (const fullPath of paths) {
    if (prefix && !fullPath.startsWith(prefix)) continue;
    const relPath = prefix ? fullPath.slice(prefix.length) : fullPath;
    if (!relPath || IGNORED_PROJECT_PATH_REGEX.test(relPath)) continue;
    if (TEST_PATH_REGEX.test(relPath)) continue;

    const lower = relPath.toLowerCase();
    const segments = relPath.split('/');
    const baseName = segments[segments.length - 1].toLowerCase();
    const depth = segments.length;

    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fullPath}`;
    const blobUrl = `https://github.com/${owner}/${repo}/blob/${branch}/${fullPath}`;

    // 1. README & architecture docs
    if (/\.mdx?$/i.test(baseName)) {
      let score = 0;
      if (/^readme(?:\.zh(?:[-_]cn)?|_zh(?:[-_]cn)?)?\.md$/i.test(relPath)) {
        score = baseName.includes('zh') ? 105 : 100;
      } else if (/^(?:architecture|design|overview|system[-_]?design)\.md$/i.test(baseName)) {
        score = depth <= 2 ? 90 : 78;
      } else if (/(?:^|\/)docs?\//i.test(relPath)) {
        score = 52;
        if (/architecture|design|overview|pipeline|workflow|benchmark|eval|rag|agent|model/i.test(relPath)) {
          score += 24;
        }
        if (/getting[-_]?started|install|faq|quickstart|changelog/i.test(baseName)) {
          score -= 22;
        }
      } else if (depth === 1) {
        score = 45;
      }
      if (score > 20) {
        readmes.push({ path: fullPath, role: 'readme', score, rawUrl, blobUrl });
      }
      continue;
    }

    // 2. Dependency & build manifests
    if (MANIFEST_BASENAMES.has(baseName)) {
      let score = 70 - (depth - 1) * 16;
      if (baseName === 'package.json' || baseName === 'pyproject.toml' || baseName === 'requirements.txt') {
        score += 22;
      } else if (baseName === 'go.mod' || baseName === 'cargo.toml' || baseName === 'pom.xml') {
        score += 20;
      } else if (baseName === 'dockerfile' || baseName.startsWith('docker-compose')) {
        score += 8;
      }
      if (score > 25) {
        manifests.push({ path: fullPath, role: 'manifest', score, rawUrl, blobUrl });
      }
      continue;
    }

    // 3. Evaluation / benchmark / training scripts
    if (
      SOURCE_EXT_REGEX.test(baseName) &&
      /(?:eval|benchmark|metric|train|finetune|sft|rlhf|grpo|dpo|infer|predict|pipeline|workflow)/i.test(
        relPath,
      )
    ) {
      let score = 68 - Math.max(0, depth - 3) * 6;
      if (/(?:^|\/)(?:src|app|core|services|domain|engine|pipeline|eval|train|models?|agent|rag)\//i.test(relPath)) {
        score += 14;
      }
      evalConfigs.push({ path: fullPath, role: 'eval_config', score, rawUrl, blobUrl });
      continue;
    }

    // 4. General core source files
    if (SOURCE_EXT_REGEX.test(baseName)) {
      let score = 34 - Math.max(0, depth - 3) * 5;
      if (
        /(?:^|\/)(?:src|app|core|services|domain|engine|server|api|backend|pkg|internal|cmd|lib|models?|agent|rag|retrieval|search|ml|nlp)\//i.test(
          relPath,
        )
      ) {
        score += 22;
      }
      if (
        /(?:main|app|server|index|engine|agent|workflow|graph|router|retriev|rerank|chunk|index|model|scheduler|executor|orchestrat|service|client|parser|store|handler|controller|worker|manager|proxy)/i.test(
          baseName,
        )
      ) {
        score += 18;
      }
      if (
        /(?:^|\/)(?:components|pages|views|ui|widgets|layouts)\//i.test(relPath) &&
        !/workflow|editor|workbench|chat|studio|canvas|graph/i.test(baseName)
      ) {
        score -= 10;
      }
      if (/^(?:__init__|constants|types|utils|helpers|config|setup)\.[a-z0-9]+$/i.test(baseName)) {
        score -= 8;
      }
      if (lower.includes('generated') || lower.includes('pb.go') || lower.includes('.pb.')) {
        score -= 30;
      }
      if (score > 20) {
        sources.push({ path: fullPath, role: 'source', score, rawUrl, blobUrl });
      }
    }
  }

  const sortDesc = (a: SelectedProjectRepoFile, b: SelectedProjectRepoFile) =>
    b.score - a.score || a.path.localeCompare(b.path);
  readmes.sort(sortDesc);
  manifests.sort(sortDesc);
  evalConfigs.sort(sortDesc);
  sources.sort(sortDesc);

  const selected: SelectedProjectRepoFile[] = [];
  const seen = new Set<string>();
  const pushItem = (item: SelectedProjectRepoFile | undefined) => {
    if (!item || seen.has(item.path) || selected.length >= maxFiles) return false;
    seen.add(item.path);
    selected.push(item);
    return true;
  };

  // Pick up to 2 docs/READMEs, up to 2 manifests, up to 2 eval/pipeline scripts
  for (const item of readmes.slice(0, 2)) pushItem(item);
  for (const item of manifests.slice(0, 2)) pushItem(item);
  for (const item of evalConfigs.slice(0, 2)) pushItem(item);

  // Pick remaining core sources with directory diversity (prefer distinct parent dirs first)
  const usedDirs = new Set<string>();
  const remainingPool = [...sources, ...evalConfigs.slice(2), ...manifests.slice(2), ...readmes.slice(2)];
  for (const item of remainingPool) {
    if (selected.length >= maxFiles) break;
    const parentDir = item.path.split('/').slice(0, 2).join('/');
    if (!usedDirs.has(parentDir)) {
      if (pushItem(item)) usedDirs.add(parentDir);
    }
  }
  for (const item of remainingPool) {
    if (selected.length >= maxFiles) break;
    pushItem(item);
  }

  return selected;
}

export function extractDependenciesFromManifest(path: string, content: string): string[] {
  const baseName = path.split('/').pop()?.toLowerCase() ?? '';
  const found = new Set<string>();

  if (baseName === 'package.json') {
    try {
      const pkg = JSON.parse(content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const name of Object.keys(pkg.dependencies ?? {})) {
        if (!name.startsWith('@types/')) found.add(name);
      }
      for (const name of Object.keys(pkg.devDependencies ?? {})) {
        if (/^(?:typescript|vite|vitest|tailwindcss|next|nuxt|webpack|jest|playwright|prisma|drizzle)/i.test(name)) {
          found.add(name);
        }
      }
    } catch {
      // Ignore malformed JSON snippet
    }
  } else if (baseName === 'requirements.txt') {
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('-')) continue;
      const pkgName = /^([A-Za-z0-9_.-]+)/.exec(line)?.[1];
      if (pkgName) found.add(pkgName);
    }
  } else if (baseName === 'pyproject.toml') {
    const depBlocks = content.match(/dependencies\s*=\s*\[([\s\S]*?)\]/gi) ?? [];
    for (const block of depBlocks) {
      const matches = block.match(/["']([A-Za-z0-9_.-]+)(?:[\[=<>!~;\s][^"']*)?["']/g) ?? [];
      for (const raw of matches) {
        const cleaned = raw.replace(/^["']|["']$/g, '');
        const pkgName = /^([A-Za-z0-9_.-]+)/.exec(cleaned)?.[1];
        if (pkgName) found.add(pkgName);
      }
    }
  } else if (baseName === 'go.mod') {
    const matches = content.match(/^\s*([a-z0-9.-]+\/[^\s]+)\s+v\d/gim) ?? [];
    for (const line of matches) {
      const modPath = line.trim().split(/\s+/)[0] ?? '';
      const shortName = modPath.split('/').slice(-2).join('/');
      if (shortName) found.add(shortName);
    }
  } else if (baseName === 'cargo.toml') {
    const depSection = /\[dependencies\]([\s\S]*?)(?:\n\[|$)/i.exec(content)?.[1] ?? '';
    for (const rawLine of depSection.split(/\r?\n/)) {
      const crate = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(rawLine)?.[1];
      if (crate) found.add(crate);
    }
  }

  return Array.from(found).slice(0, 24);
}

export function buildDirectorySummary(paths: string[], subpath = '', maxEntries = 48): string {
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const visible = paths
    .filter((p) => (!prefix || p.startsWith(prefix)))
    .map((p) => (prefix ? p.slice(prefix.length) : p))
    .filter((p) => p && !IGNORED_PROJECT_PATH_REGEX.test(p));

  const sorted = [...visible].sort((a, b) => {
    const depthDiff = a.split('/').length - b.split('/').length;
    return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
  });

  const shown = sorted.slice(0, maxEntries);
  const more = sorted.length - shown.length;
  return [...shown, ...(more > 0 ? [`...（其余 ${more} 个文件已省略）`] : [])].join('\n');
}

function perFileCharBudget(role: ProjectRepoFileRole): number {
  switch (role) {
    case 'readme':
      return 5500;
    case 'manifest':
      return 2200;
    case 'eval_config':
      return 2600;
    case 'source':
      return 2600;
  }
}

export function buildGithubProjectPromptBlock(ctx: Omit<GithubProjectContext, 'promptBlock' | 'originalTextDigest'>): string {
  const lines: string[] = [
    '=== GitHub 真实仓库源码与项目事实档案（严格以此为唯一技术事实来源，禁止编造仓库中不存在的框架、组件或业务数字） ===',
    `仓库地址：${ctx.repoUrl}（分支：${ctx.branch}${ctx.subpath ? `，子目录：${ctx.subpath}` : ''}）`,
    ctx.description ? `仓库简介：${ctx.description}` : '',
    ctx.primaryLanguage ? `主要语言：${ctx.primaryLanguage}` : '',
    ctx.topics.length > 0 ? `仓库标签：${ctx.topics.join(' / ')}` : '',
    ctx.stars > 0 || ctx.forks > 0 ? `社区热度：${ctx.stars} Stars / ${ctx.forks} Forks` : '',
    ctx.suggestedPeriod ? `仓库活跃周期：${ctx.suggestedPeriod}` : '',
    ctx.homepage ? `演示/文档主页：${ctx.homepage}` : '',
    `代码规模线索：共扫描 ${ctx.totalFiles} 个文件${ctx.hasTests ? '（含自动化测试目录/用例）' : ''}`,
    ctx.detectedDependencies.length > 0
      ? `依赖清单中实际检测到的库/组件：${ctx.detectedDependencies.join('、')}`
      : '',
    ctx.fetchMode === 'raw_fallback'
      ? '说明：因 GitHub API 匿名限流，本次已自动降级为直连读取 README 与核心依赖清单。'
      : '',
    ctx.directorySummary ? `\n【仓库目录结构概览】\n${ctx.directorySummary}` : '',
    '\n【已抓取的关键文档、清单与核心源码摘录】',
  ];

  for (const file of ctx.fetchedFiles) {
    lines.push(
      `\n--- FILE: ${file.path} [${ROLE_LABELS[file.role]}${file.truncated ? ' · 已截断' : ''}] ---\n${file.content}`,
    );
  }

  return lines.filter(Boolean).join('\n');
}

export function buildGithubOriginalTextDigest(
  ctx: Omit<GithubProjectContext, 'promptBlock' | 'originalTextDigest'>,
): string {
  const topFiles = ctx.fetchedFiles.map((f) => f.path).join('、');
  return [
    `GitHub 仓库：${ctx.repoUrl}${ctx.subpath ? ` (子目录: ${ctx.subpath})` : ''}`,
    ctx.description ? `仓库简介：${ctx.description}` : '',
    ctx.primaryLanguage || ctx.detectedDependencies.length > 0
      ? `实际技术栈线索：${[ctx.primaryLanguage, ...ctx.detectedDependencies.slice(0, 12)].filter(Boolean).join(' / ')}`
      : '',
    ctx.stars > 0 ? `开源热度：${ctx.stars} Stars / ${ctx.forks} Forks` : '',
    ctx.hasTests ? '工程规范：仓库包含自动化测试文件' : '',
    topFiles ? `已分析文件（${ctx.fetchedFiles.length} 个）：${topFiles}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

async function fetchRawFallbackFiles(
  ref: GithubRepoRef,
  signal?: AbortSignal,
): Promise<{ branch: string; files: FetchedProjectRepoFile[] }> {
  const branchesToTry = Array.from(new Set([ref.branch, 'main', 'master'].filter(Boolean) as string[]));
  const prefix = ref.subpath ? `${ref.subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const probeTargets: Array<{ rel: string; role: ProjectRepoFileRole }> = [
    { rel: 'README.md', role: 'readme' },
    { rel: 'README_zh.md', role: 'readme' },
    { rel: 'ARCHITECTURE.md', role: 'readme' },
    { rel: 'package.json', role: 'manifest' },
    { rel: 'pyproject.toml', role: 'manifest' },
    { rel: 'requirements.txt', role: 'manifest' },
    { rel: 'go.mod', role: 'manifest' },
    { rel: 'Cargo.toml', role: 'manifest' },
    { rel: 'Dockerfile', role: 'manifest' },
  ];

  for (const branch of branchesToTry) {
    const fetched = await Promise.all(
      probeTargets.map(async (target) => {
        const path = `${prefix}${target.rel}`;
        const rawUrl = `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${branch}/${path}`;
        try {
          const resp = await fetch(rawUrl, { method: 'GET', signal });
          if (!resp.ok) return null;
          const text = (await resp.text()).trim();
          if (!text) return null;
          const budget = perFileCharBudget(target.role);
          const slice = text.slice(0, budget).trim();
          return {
            path,
            role: target.role,
            chars: slice.length,
            truncated: text.length > budget,
            content: slice,
          } satisfies FetchedProjectRepoFile;
        } catch {
          return null;
        }
      }),
    );

    const valid = fetched.filter((item): item is FetchedProjectRepoFile => item !== null);
    if (valid.length > 0) {
      return { branch, files: valid };
    }
  }

  return { branch: ref.branch || 'main', files: [] };
}

export async function fetchGithubProjectContext(
  rawUrl: string,
  options: { maxFiles?: number; maxTotalChars?: number; signal?: AbortSignal } = {},
): Promise<GithubProjectContext> {
  const ref = parseGithubProjectUrl(rawUrl);
  if (!ref) {
    throw new Error(
      '请输入有效的 GitHub 仓库链接，例如 https://github.com/owner/repo 或子目录链接 https://github.com/owner/repo/tree/main/subdir',
    );
  }

  const maxFiles = options.maxFiles ?? 10;
  const maxTotalChars = options.maxTotalChars ?? 24000;
  const headers = { Accept: 'application/vnd.github+json' };
  const repoUrl = `https://github.com/${ref.owner}/${ref.repo}`;

  let branch = ref.branch || '';
  let description = '';
  let primaryLanguage = '';
  let topics: string[] = [];
  let stars = 0;
  let forks = 0;
  let createdAt = '';
  let pushedAt = '';
  let homepage = '';
  let rateLimited = false;

  const repoResp = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, {
    headers,
    signal: options.signal,
  });

  if (repoResp.status === 403) {
    rateLimited = true;
  } else if (repoResp.status === 404) {
    throw new Error(
      '未找到该 GitHub 仓库（HTTP 404）：请确认链接拼写正确且仓库为公开可见（Public）。私有仓库请将 README 与核心模块说明粘贴到「原项目内容」中生成。',
    );
  } else if (!repoResp.ok) {
    throw new Error(`无法读取 GitHub 仓库元数据（HTTP ${repoResp.status}），请检查网络后重试。`);
  } else {
    const meta = (await repoResp.json()) as {
      default_branch?: string;
      description?: string;
      language?: string;
      topics?: string[];
      stargazers_count?: number;
      forks_count?: number;
      created_at?: string;
      pushed_at?: string;
      homepage?: string;
    };
    if (!branch) branch = meta.default_branch || 'main';
    description = (meta.description || '').trim();
    primaryLanguage = (meta.language || '').trim();
    topics = Array.isArray(meta.topics) ? meta.topics.filter((t): t is string => typeof t === 'string') : [];
    stars = Number(meta.stargazers_count ?? 0) || 0;
    forks = Number(meta.forks_count ?? 0) || 0;
    createdAt = meta.created_at || '';
    pushedAt = meta.pushed_at || '';
    homepage = (meta.homepage || '').trim();
  }

  let blobPaths: string[] = [];
  let fetchMode: 'github_api' | 'raw_fallback' = 'github_api';
  let fetchedFiles: FetchedProjectRepoFile[] = [];

  if (!rateLimited) {
    const treeResp = await fetch(
      `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers, signal: options.signal },
    );
    if (treeResp.status === 403) {
      rateLimited = true;
    } else if (!treeResp.ok) {
      throw new Error(`拉取仓库目录树失败（HTTP ${treeResp.status}），请确认分支「${branch}」存在。`);
    } else {
      const treeData = (await treeResp.json()) as {
        tree?: Array<{ path?: string; type?: string }>;
      };
      blobPaths = (treeData.tree ?? [])
        .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
        .map((entry) => entry.path as string);

      const selected = selectGithubProjectFiles(
        blobPaths,
        ref.owner,
        ref.repo,
        branch,
        ref.subpath ?? '',
        maxFiles,
      );

      const rawResults = await Promise.all(
        selected.map(async (file) => {
          try {
            const resp = await fetch(file.rawUrl, { method: 'GET', signal: options.signal });
            if (!resp.ok) return null;
            const text = (await resp.text()).trim();
            if (!text) return null;
            const budget = perFileCharBudget(file.role);
            const slice = text.slice(0, budget).trim();
            return {
              path: file.path,
              role: file.role,
              chars: slice.length,
              truncated: text.length > budget,
              content: slice,
            } satisfies FetchedProjectRepoFile;
          } catch {
            return null;
          }
        }),
      );

      let totalChars = 0;
      for (const entry of rawResults) {
        if (!entry) continue;
        const remaining = maxTotalChars - totalChars;
        if (remaining < 300) break;
        if (entry.content.length > remaining) {
          fetchedFiles.push({
            ...entry,
            content: entry.content.slice(0, remaining).trim(),
            chars: remaining,
            truncated: true,
          });
          totalChars += remaining;
          break;
        }
        fetchedFiles.push(entry);
        totalChars += entry.content.length;
      }
    }
  }

  if (rateLimited) {
    fetchMode = 'raw_fallback';
    const fallback = await fetchRawFallbackFiles(ref, options.signal);
    branch = fallback.branch;
    fetchedFiles = fallback.files;
    blobPaths = fallback.files.map((f) => f.path);
  }

  if (fetchedFiles.length === 0) {
    throw new Error(
      rateLimited
        ? 'GitHub API 触发匿名限流（60 次/小时），且直连读取 README/依赖清单未命中。请稍后重试，或确认仓库为公开可见。'
        : '未能从该 GitHub 仓库读取到有效的 README、依赖清单或核心源码文件。',
    );
  }

  const dependencySet = new Set<string>();
  for (const file of fetchedFiles) {
    if (file.role === 'manifest') {
      for (const dep of extractDependenciesFromManifest(file.path, file.content)) {
        dependencySet.add(dep);
      }
    }
  }

  const hasTests = blobPaths.some((p) => TEST_PATH_REGEX.test(p));
  const baseContext = {
    owner: ref.owner,
    repo: ref.repo,
    branch,
    subpath: ref.subpath ?? '',
    repoUrl,
    homepage,
    description,
    primaryLanguage,
    topics,
    stars,
    forks,
    createdAt,
    pushedAt,
    suggestedPeriod: buildSuggestedPeriod(createdAt, pushedAt),
    totalFiles: blobPaths.length,
    hasTests,
    directorySummary: buildDirectorySummary(blobPaths, ref.subpath ?? ''),
    detectedDependencies: Array.from(dependencySet).slice(0, 24),
    fetchedFiles,
    fetchMode,
  };

  return {
    ...baseContext,
    promptBlock: buildGithubProjectPromptBlock(baseContext),
    originalTextDigest: buildGithubOriginalTextDigest(baseContext),
  };
}
