import type { LlmSettings } from '../domain/types';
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
  sourceFileCount: number;
  hasTests: boolean;
  directorySummary: string;
  detectedDependencies: string[];
  fetchedFiles: FetchedProjectRepoFile[];
  fetchMode: 'github_api' | 'github_api_auth' | 'companion_api' | 'companion_zip';
  promptBlock: string;
  originalTextDigest: string;
}

const ROLE_LABELS: Record<ProjectRepoFileRole, string> = {
  readme: '项目文档/架构与评测说明',
  manifest: '依赖与构建清单',
  source: '核心源码实现',
  eval_config: '评测/训练/配置脚本',
};

// Filter out hidden dot-dirs (.trae/, .cursor/, .pdf_cache/, .github/, .git/, .venv/, etc.),
// build outputs, model weights/caches, generated charts, lockfiles, and binaries.
const IGNORED_PROJECT_PATH_REGEX =
  /(?:^|\/)\.[^/]+(?:\/|$)|(?:^|\/)(?:node_modules|dist|build|out|output|outputs|target|vendor|third_party|__pycache__|venv|env|coverage|assets|images|img|icons|fonts|public|static|locales|i18n|migrations|fixtures|testdata|mocks|snapshots|__snapshots__|logs?|cache|caches|checkpoints?|weights?|embedding_models|models--[^/]+|docs\/interview)(?:\/|$)|(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|changelog\.md|license(?:\.md|\.txt)?|contributing\.md|code_of_conduct\.md|security\.md|cookies\.txt)$|\.(?:png|jpg|jpeg|gif|svg|webp|ico|pdf|zip|tar|gz|tgz|whl|pyc|pyo|so|dylib|dll|exe|bin|wasm|map|min\.js|min\.css|d\.ts|woff2?|ttf|eot|mp4|mp3|wav|onnx|ort|pt|pth|ckpt|safetensors|parquet|csv|tsv|sqlite|db|xlsx|xls|docx|pptx|css|scss|less|sass|bat|ps1)$/i;

const TEST_PATH_REGEX =
  /(?:^|\/)(?:tests?|__tests__|spec|e2e)(?:\/|$)|(?:^|\/)test_[^/]+$|(?:_test|\.(?:test|spec))\.[a-z0-9]+$|(?:^|\/)(?:simple_test|final_test)\.[a-z0-9]+$/i;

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

const PYTHON_STDLIB = new Set([
  'abc', 'argparse', 'asyncio', 'base64', 'collections', 'concurrent', 'contextlib', 'copy', 'csv',
  'dataclasses', 'datetime', 'decimal', 'enum', 'functools', 'gc', 'glob', 'gzip', 'hashlib', 'hmac',
  'html', 'http', 'importlib', 'inspect', 'io', 'itertools', 'json', 'logging', 'math', 'mimetypes',
  'multiprocessing', 'operator', 'os', 'pathlib', 'pickle', 'platform', 'pprint', 'queue', 'random',
  're', 'secrets', 'shutil', 'signal', 'socket', 'sqlite3', 'ssl', 'stat', 'statistics', 'string',
  'struct', 'subprocess', 'sys', 'tarfile', 'tempfile', 'textwrap', 'threading', 'time', 'traceback',
  'types', 'typing', 'unicodedata', 'unittest', 'urllib', 'uuid', 'warnings', 'weakref', 'xml',
  'zipfile', 'zlib', '__future__',
]);

const LOCAL_IMPORT_PREFIXES = new Set([
  'src', 'app', 'core', 'utils', 'models', 'services', 'domain', 'config', 'agents', 'rag', 'llm',
  'data', 'reports', 'api', 'common', 'internal', 'pkg', 'cmd', 'lib', 'modules', 'components',
  'schemas', 'parsers', 'handlers', 'controllers', 'middleware', 'monitoring', 'sentiment',
  'visualization', 'market_data',
]);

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

function detectPreferredLanguageDir(paths: string[], focusHint = ''): string | null {
  const topDirs = new Set(
    paths
      .map((p) => p.split('/')[0]?.toLowerCase() ?? '')
      .filter((d) => d === 'python' || d === 'golang' || d === 'go' || d === 'java' || d === 'typescript' || d === 'rust'),
  );
  if (topDirs.size < 2) return null;

  const lowerHint = focusHint.toLowerCase();
  if (/\b(?:go|golang)\b/.test(lowerHint)) {
    if (topDirs.has('golang')) return 'golang';
    if (topDirs.has('go')) return 'go';
  }
  if (/\bjava\b|spring/.test(lowerHint) && topDirs.has('java')) return 'java';
  if (/\brust\b/.test(lowerHint) && topDirs.has('rust')) return 'rust';
  if (/\b(?:ts|typescript|node|react)\b/.test(lowerHint) && topDirs.has('typescript')) return 'typescript';
  if (topDirs.has('python')) return 'python';
  return null;
}

export function selectGithubProjectFiles(
  paths: string[],
  owner: string,
  repo: string,
  branch: string,
  subpath = '',
  maxFiles = 20,
  focusHint = '',
): SelectedProjectRepoFile[] {
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const visiblePaths = prefix
    ? paths.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length))
    : paths;
  const preferredLangDir = detectPreferredLanguageDir(visiblePaths, focusHint);

  const readmes: SelectedProjectRepoFile[] = [];
  const evalDocs: SelectedProjectRepoFile[] = [];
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
    const topDir = segments[0]?.toLowerCase() ?? '';
    const baseName = segments[segments.length - 1].toLowerCase();
    const depth = segments.length;

    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fullPath}`;
    const blobUrl = `https://github.com/${owner}/${repo}/blob/${branch}/${fullPath}`;

    const isParallelLangRoot =
      topDir === 'python' ||
      topDir === 'golang' ||
      topDir === 'go' ||
      topDir === 'java' ||
      topDir === 'rust' ||
      topDir === 'typescript';
    if (preferredLangDir && isParallelLangRoot && topDir !== preferredLangDir) {
      continue;
    }

    const langBias = preferredLangDir && topDir === preferredLangDir ? 24 : 0;

    // 1. README, architecture docs, and measured evaluation / benchmark reports
    if (/\.mdx?$/i.test(baseName)) {
      if (
        /(?:^|\/)(?:eval|evals|evaluation|benchmark|benchmarks)\//i.test(relPath) ||
        /^(?:measured|evaluation[-_]?report|benchmark[-_]?report|metrics)\.md$/i.test(baseName) ||
        /(?:^|\/)docs?\/[^/]*(?:evaluation[-_]?report|benchmark|measured)[^/]*\.md$/i.test(relPath)
      ) {
        const evalScore =
          /measured/i.test(baseName)
            ? 98
            : /evaluation[-_]?report|benchmark[-_]?report/i.test(baseName)
              ? 92
              : 84;
        evalDocs.push({ path: fullPath, role: 'readme', score: evalScore, rawUrl, blobUrl });
        continue;
      }

      let score = 0;
      if (/^readme(?:\.zh(?:[-_]cn)?|_zh(?:[-_]cn)?)?\.md$/i.test(relPath)) {
        score = baseName.includes('zh') ? 105 : 100;
      } else if (/^(?:architecture|design|overview|system[-_]?design|implementation[-_]?summary)\.md$/i.test(baseName)) {
        score = depth <= 2 ? 90 : 76;
      } else if (/(?:^|\/)docs?\//i.test(relPath)) {
        score = 48;
        if (/architecture|design|overview|pipeline|workflow|benchmark|eval|rag|agent|model/i.test(relPath)) {
          score += 24;
        }
        if (/tutorial|getting[-_]?started|install|faq|quickstart|changelog/i.test(relPath)) {
          score -= 22;
        }
      } else if (depth === 1 && /doc|summary|arch|design/i.test(baseName)) {
        score = 50;
      }
      if (score > 24) {
        readmes.push({ path: fullPath, role: 'readme', score, rawUrl, blobUrl });
      }
      continue;
    }

    // 2. Dependency & build manifests (root and depth-2 subprojects like python/requirements.txt, golang/go.mod)
    if (MANIFEST_BASENAMES.has(baseName)) {
      let score = 72 - (depth - 1) * 10 + langBias;
      if (baseName === 'package.json' || baseName === 'pyproject.toml' || baseName === 'requirements.txt') {
        score += 22;
      } else if (baseName === 'go.mod' || baseName === 'cargo.toml' || baseName === 'pom.xml') {
        score += 20;
      } else if (baseName === 'dockerfile' || baseName.startsWith('docker-compose')) {
        score += 8;
      }
      if (depth <= 2 && score > 25) {
        manifests.push({ path: fullPath, role: 'manifest', score, rawUrl, blobUrl });
      }
      continue;
    }

    // 3. Evaluation / benchmark / training / pipeline scripts
    if (
      SOURCE_EXT_REGEX.test(baseName) &&
      /(?:eval|benchmark|metric|train|finetune|sft|rlhf|grpo|dpo|infer|predict|pipeline|workflow|monitor|risk_model|mlflow)/i.test(
        relPath,
      )
    ) {
      let score = 68 - Math.max(0, depth - 3) * 5 + langBias;
      if (/(?:^|\/)(?:src|app|core|services|domain|engine|pipeline|eval|train|models?|agent|agents|rag|monitoring)\//i.test(relPath)) {
        score += 14;
      }
      if (score > 22) {
        evalConfigs.push({ path: fullPath, role: 'eval_config', score, rawUrl, blobUrl });
      }
      continue;
    }

    // 4. General core source files
    if (SOURCE_EXT_REGEX.test(baseName)) {
      let score = 38 - Math.max(0, depth - 4) * 4 + langBias;
      if (
        /(?:^|\/)(?:src|app|core|services|domain|engine|server|api|backend|pkg|internal|cmd|lib|models?|agent|agents|rag|retrieval|search|ml|nlp|llm|reports|pdf_parser|file_parser|data|sentiment|monitoring)\//i.test(
          relPath,
        )
      ) {
        score += 22;
      }
      if (
        /(?:main|app|web_app|server|index|engine|agent|workflow|graph|router|retriev|rerank|chunk|index|model|scheduler|executor|orchestrat|service|client|factory|parser|processor|analyzer|assessor|generator|store|manager|event_bus|knowledge_graph|handler|controller|worker|proxy)/i.test(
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
      if (/^(?:__init__|constants|types|utils|helpers|config|setup|convert_sample_data|convert_data)\.[a-z0-9]+$/i.test(baseName)) {
        score -= 14;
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
  evalDocs.sort(sortDesc);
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

  // Reserve slots so docs/manifests don't crowd out source code:
  // max 2 README/architecture docs, max 2 measured eval/benchmark reports, max 3 manifests,
  // then broad round-robin across ALL source subdirectories
  for (const item of readmes.slice(0, 2)) pushItem(item);
  for (const item of evalDocs.slice(0, 2)) pushItem(item);
  for (const item of manifests.slice(0, 3)) pushItem(item);

  // Group all source & eval files by their subsystem directory (up to 3 path segments, e.g. src/utils/pdf_parser, src/rag, python/core, python/agents)
  const codePool = [...evalConfigs, ...sources].sort(sortDesc);
  const bySubsystem = new Map<string, SelectedProjectRepoFile[]>();
  for (const item of codePool) {
    const parts = item.path.split('/');
    const dirKey = parts.length <= 1 ? '(root)' : parts.slice(0, Math.min(3, parts.length - 1)).join('/');
    const bucket = bySubsystem.get(dirKey);
    if (bucket) bucket.push(item);
    else bySubsystem.set(dirKey, [item]);
  }

  const subsystemBuckets = Array.from(bySubsystem.values()).sort(
    (a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0),
  );

  // Round-robin across subsystem buckets so every major module in the repo gets inspected
  for (let round = 0; round < 5 && selected.length < maxFiles; round += 1) {
    let progressed = false;
    for (const bucket of subsystemBuckets) {
      const candidate = bucket[round];
      if (!candidate) continue;
      if (pushItem(candidate)) progressed = true;
      if (selected.length >= maxFiles) break;
    }
    if (!progressed) break;
  }

  for (const item of [...codePool, ...manifests.slice(3), ...readmes.slice(2)]) {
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

  return Array.from(found).slice(0, 28);
}

export function extractImportsFromSource(path: string, content: string): string[] {
  const lower = path.toLowerCase();
  const found = new Set<string>();

  if (lower.endsWith('.py')) {
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      const fromMatch = /^from\s+([A-Za-z_][A-Za-z0-9_]*)(?:\.[A-Za-z0-9_]+)*\s+import\b/.exec(trimmed);
      if (fromMatch) {
        const pkg = fromMatch[1];
        if (!PYTHON_STDLIB.has(pkg) && !LOCAL_IMPORT_PREFIXES.has(pkg.toLowerCase())) {
          found.add(pkg);
        }
        continue;
      }
      const importMatch = /^import\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
      if (importMatch) {
        const pkg = importMatch[1];
        if (!PYTHON_STDLIB.has(pkg) && !LOCAL_IMPORT_PREFIXES.has(pkg.toLowerCase())) {
          found.add(pkg);
        }
      }
    }
  } else if (/\.(?:ts|tsx|js|jsx)$/.test(lower)) {
    const importRegex = /(?:from\s+['"]|require\(\s*['"])([^.'"/][^'"]*)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(content)) !== null) {
      const spec = match[1];
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
      if (pkg && !pkg.startsWith('node:')) found.add(pkg);
    }
  } else if (lower.endsWith('.go')) {
    const goImportRegex = /"([a-z0-9.-]+\.[a-z]{2,}\/[^"]+)"/gi;
    let match: RegExpExecArray | null;
    while ((match = goImportRegex.exec(content)) !== null) {
      const parts = match[1].split('/');
      if (parts.length >= 2) found.add(parts.slice(-2).join('/'));
    }
  }

  return Array.from(found).slice(0, 16);
}

export function extractSmartSourceExcerpt(
  path: string,
  rawContent: string,
  budgetChars: number,
): { content: string; truncated: boolean } {
  const cleaned = rawContent.trim();
  if (cleaned.length <= budgetChars) {
    return { content: cleaned, truncated: false };
  }

  const lines = cleaned.split(/\r?\n/);
  const lower = path.toLowerCase();
  const isPython = lower.endsWith('.py');
  const isJsTs = /\.(?:ts|tsx|js|jsx)$/.test(lower);
  const isGo = lower.endsWith('.go');
  const isJavaLike = /\.(?:java|kt|cs|scala)$/.test(lower);

  // 1. Extract structural outline (classes, functions, methods, structs) across the ENTIRE file
  const symbols: string[] = [];
  for (const line of lines) {
    if (symbols.length >= 28) break;
    if (isPython) {
      const m = /^(\s{0,4})(?:async\s+)?(class\s+[A-Za-z_][A-Za-z0-9_]*[^:]*|def\s+[A-Za-z_][A-Za-z0-9_]*\([^)]*\))/.exec(
        line,
      );
      if (m) {
        symbols.push(`${m[1]}${m[2].trim()}`.slice(0, 110));
      }
    } else if (isJsTs) {
      const m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:class\s+[A-Za-z_]\w*|interface\s+[A-Za-z_]\w*|function\s+[A-Za-z_]\w*\([^)]*\))/.exec(
        line,
      );
      if (m) {
        symbols.push(m[0].trim().slice(0, 110));
      }
    } else if (isGo) {
      const m = /^(?:type\s+[A-Za-z_]\w*\s+(?:struct|interface)|func\s+(?:\([^)]*\)\s*)?[A-Za-z_]\w*\([^)]*\))/.exec(
        line,
      );
      if (m) {
        symbols.push(m[0].trim().slice(0, 110));
      }
    } else if (isJavaLike) {
      const m = /^\s*(?:public|protected)\s+(?:static\s+)?(?:class|interface|enum|[\w<>[\]]+\s+[a-zA-Z_]\w*\([^)]*\))/.exec(
        line,
      );
      if (m) {
        symbols.push(m[0].trim().slice(0, 110));
      }
    }
  }

  // 2. Skip boilerplate license/import header so the body excerpt focuses on actual logic
  let bodyStart = 0;
  let inBlockComment = false;
  for (let i = 0; i < Math.min(lines.length, 90); i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      bodyStart = i + 1;
      continue;
    }
    if (trimmed.startsWith('/*') && !trimmed.includes('*/')) {
      inBlockComment = true;
      bodyStart = i + 1;
      continue;
    }
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      bodyStart = i + 1;
      continue;
    }
    if (
      trimmed.startsWith('#') ||
      trimmed.startsWith('//') ||
      /^(?:import\s+|from\s+\S+\s+import\s+|package\s+|using\s+)/.test(trimmed)
    ) {
      bodyStart = i + 1;
      continue;
    }
    break;
  }
  if (bodyStart >= lines.length - 5) {
    bodyStart = 0;
  }

  const outlineBlock =
    symbols.length > 0 ? `[类与函数大纲]\n${symbols.join('\n')}\n\n[核心实现片段]\n` : '';
  const bodyBudget = Math.max(400, budgetChars - outlineBlock.length);
  const bodyText = lines.slice(bodyStart).join('\n').trim().slice(0, bodyBudget).trim();

  return {
    content: `${outlineBlock}${bodyText}`.slice(0, budgetChars).trim(),
    truncated: true,
  };
}

export function buildDirectorySummary(paths: string[], subpath = '', maxEntries = 72): string {
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const visible = paths
    .filter((p) => !prefix || p.startsWith(prefix))
    .map((p) => (prefix ? p.slice(prefix.length) : p))
    .filter((p) => p && !IGNORED_PROJECT_PATH_REGEX.test(p));

  const sorted = [...visible].sort((a, b) => {
    const depthDiff = a.split('/').length - b.split('/').length;
    return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
  });

  const shown = sorted.slice(0, maxEntries);
  const more = sorted.length - shown.length;
  return [...shown, ...(more > 0 ? [`...（其余 ${more} 个非噪声文件已省略）`] : [])].join('\n');
}

function perFileCharBudget(role: ProjectRepoFileRole): number {
  switch (role) {
    case 'readme':
      return 4200;
    case 'manifest':
      return 2000;
    case 'eval_config':
      return 2200;
    case 'source':
      return 2000;
  }
}

export function buildGithubProjectPromptBlock(
  ctx: Omit<GithubProjectContext, 'promptBlock' | 'originalTextDigest'>,
): string {
  const lines: string[] = [
    '=== GitHub 真实仓库源码与项目事实档案（严格以此为唯一技术事实来源，禁止编造仓库中不存在的框架、组件或业务数字） ===',
    `仓库地址：${ctx.repoUrl}（分支：${ctx.branch}${ctx.subpath ? `，子目录：${ctx.subpath}` : ''}）`,
    ctx.description ? `仓库简介：${ctx.description}` : '',
    ctx.primaryLanguage ? `主要语言：${ctx.primaryLanguage}` : '',
    ctx.topics.length > 0 ? `仓库标签：${ctx.topics.join(' / ')}` : '',
    ctx.stars > 0 || ctx.forks > 0 ? `社区热度：${ctx.stars} Stars / ${ctx.forks} Forks` : '',
    ctx.suggestedPeriod ? `仓库活跃周期：${ctx.suggestedPeriod}` : '',
    ctx.homepage ? `演示/文档主页：${ctx.homepage}` : '',
    `代码规模线索：共扫描 ${ctx.totalFiles} 个文件，本次深度读取 ${ctx.fetchedFiles.length} 个文件（其中核心源码/脚本 ${ctx.sourceFileCount} 个）${ctx.hasTests ? '，仓库含自动化测试' : ''}`,
    ctx.detectedDependencies.length > 0
      ? `依赖清单与源码 import 实测白名单（仅允许从中或源码实际出现的技术中选用）：${ctx.detectedDependencies.join('、')}`
      : '',
    ctx.directorySummary ? `\n【仓库目录结构概览】\n${ctx.directorySummary}` : '',
    '\n【已深度读取的关键文档、清单与核心源码（含完整类/函数大纲与实现片段）】',
  ];

  for (const file of ctx.fetchedFiles) {
    lines.push(
      `\n--- FILE: ${file.path} [${ROLE_LABELS[file.role]}${file.truncated ? ' · 骨架+核心片段' : ''}] ---\n${file.content}`,
    );
  }

  return lines.filter(Boolean).join('\n');
}

export function buildGithubOriginalTextDigest(
  ctx: Omit<GithubProjectContext, 'promptBlock' | 'originalTextDigest'>,
): string {
  const sourcePaths = ctx.fetchedFiles
    .filter((f) => f.role === 'source' || f.role === 'eval_config')
    .map((f) => f.path);
  const otherPaths = ctx.fetchedFiles
    .filter((f) => f.role === 'readme' || f.role === 'manifest')
    .map((f) => f.path);
  return [
    `GitHub 仓库：${ctx.repoUrl}${ctx.subpath ? ` (子目录: ${ctx.subpath})` : ''}`,
    ctx.description ? `仓库简介：${ctx.description}` : '',
    ctx.primaryLanguage || ctx.detectedDependencies.length > 0
      ? `实测技术栈白名单：${[ctx.primaryLanguage, ...ctx.detectedDependencies.slice(0, 16)].filter(Boolean).join(' / ')}`
      : '',
    ctx.stars > 0 ? `开源热度：${ctx.stars} Stars / ${ctx.forks} Forks` : '',
    ctx.hasTests ? '工程规范：仓库包含自动化测试文件' : '',
    otherPaths.length > 0 ? `已读文档与清单（${otherPaths.length} 个）：${otherPaths.join('、')}` : '',
    sourcePaths.length > 0
      ? `已深度分析源码（${sourcePaths.length} 个）：${sourcePaths.join('、')}`
      : `已分析文件（${ctx.fetchedFiles.length} 个）：${ctx.fetchedFiles.map((f) => f.path).join('、')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

interface ResolvedRepoTree {
  branch: string;
  description: string;
  primaryLanguage: string;
  topics: string[];
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string;
  homepage: string;
  blobPaths: string[];
  fetchMode: GithubProjectContext['fetchMode'];
}

async function tryCompanionRepoTree(
  companionUrl: string,
  ref: GithubRepoRef,
  token: string,
  signal?: AbortSignal,
): Promise<{ tree: ResolvedRepoTree | null; outdatedProxy: boolean }> {
  const base = companionUrl.trim().replace(/\/+$/, '');
  if (!base) return { tree: null, outdatedProxy: false };
  try {
    const resp = await fetch(`${base}/api/github/repo-tree`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        owner: ref.owner,
        repo: ref.repo,
        branch: ref.branch ?? '',
        token,
      }),
      signal,
    });
    if (resp.status === 404) {
      return { tree: null, outdatedProxy: true };
    }
    if (!resp.ok) return { tree: null, outdatedProxy: false };
    const data = (await resp.json()) as {
      ok?: boolean;
      branch?: string;
      description?: string;
      primary_language?: string;
      topics?: string[];
      stars?: number;
      forks?: number;
      created_at?: string;
      pushed_at?: string;
      homepage?: string;
      blob_paths?: string[];
      via?: string;
      error?: string | null;
    };
    if (!data.ok || !Array.isArray(data.blob_paths) || data.blob_paths.length === 0) {
      if (data.error && /404/.test(data.error)) {
        throw new Error(data.error);
      }
      return { tree: null, outdatedProxy: false };
    }
    return {
      outdatedProxy: false,
      tree: {
        branch: data.branch || ref.branch || 'main',
        description: data.description || '',
        primaryLanguage: data.primary_language || '',
        topics: Array.isArray(data.topics) ? data.topics : [],
        stars: Number(data.stars ?? 0) || 0,
        forks: Number(data.forks ?? 0) || 0,
        createdAt: data.created_at || '',
        pushedAt: data.pushed_at || '',
        homepage: data.homepage || '',
        blobPaths: data.blob_paths,
        fetchMode: data.via === 'companion_codeload_zip' ? 'companion_zip' : 'companion_api',
      },
    };
  } catch (err) {
    if (err instanceof Error && /404/.test(err.message)) {
      throw err;
    }
    return { tree: null, outdatedProxy: false };
  }
}

async function fetchDirectRepoTree(
  ref: GithubRepoRef,
  token: string,
  signal?: AbortSignal,
  outdatedProxy = false,
): Promise<ResolvedRepoTree> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const repoResp = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, {
    headers,
    signal,
  });

  if (repoResp.status === 403) {
    throw new Error(
      outdatedProxy
        ? '检测到本机运行的是旧版 companion 代理（缺少 /api/github/repo-tree 免限流接口），且浏览器直连 GitHub API 触发匿名限流（403）。请重启最新版 python3 companion/proxy_zero_deps.py，或在右上角「模型配置」填入一个 GitHub Personal Access Token。'
        : 'GitHub 匿名 API 触发限流（60 次/小时），无法拉取完整目录树与源码文件（仅读 README 极易导致模型脱离真实代码脑补技术栈）。请任选以下方式解决：1) 在右上角「模型配置」中填写一个 GitHub Personal Access Token（配额提升至 5000 次/小时）；2) 启动/重启最新版 companion 本地代理（python3 companion/proxy_zero_deps.py，自动免限流拉取完整源码树）。',
    );
  }
  if (repoResp.status === 404) {
    throw new Error(
      '未找到该 GitHub 仓库（HTTP 404）：请确认链接拼写正确且仓库为公开可见（Public）；如需解析私有仓库，请在右上角「模型配置」中填写有权限的 GitHub Token。',
    );
  }
  if (!repoResp.ok) {
    throw new Error(`无法读取 GitHub 仓库元数据（HTTP ${repoResp.status}），请检查网络后重试。`);
  }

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
  const branch = ref.branch || meta.default_branch || 'main';

  const treeResp = await fetch(
    `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers, signal },
  );
  if (treeResp.status === 403) {
    throw new Error(
      'GitHub API 拉取目录树触发限流（HTTP 403）。请在右上角「模型配置」中填写 GitHub Token，或启动最新版 companion 本地代理以读取完整源码。',
    );
  }
  if (!treeResp.ok) {
    throw new Error(`拉取仓库目录树失败（HTTP ${treeResp.status}），请确认分支「${branch}」存在。`);
  }

  const treeData = (await treeResp.json()) as {
    tree?: Array<{ path?: string; type?: string }>;
  };
  const blobPaths = (treeData.tree ?? [])
    .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
    .map((entry) => entry.path as string);

  return {
    branch,
    description: (meta.description || '').trim(),
    primaryLanguage: (meta.language || '').trim(),
    topics: Array.isArray(meta.topics) ? meta.topics.filter((t): t is string => typeof t === 'string') : [],
    stars: Number(meta.stargazers_count ?? 0) || 0,
    forks: Number(meta.forks_count ?? 0) || 0,
    createdAt: meta.created_at || '',
    pushedAt: meta.pushed_at || '',
    homepage: (meta.homepage || '').trim(),
    blobPaths,
    fetchMode: token ? 'github_api_auth' : 'github_api',
  };
}

async function fetchSingleRepoFileText(
  file: SelectedProjectRepoFile,
  owner: string,
  repo: string,
  branch: string,
  token: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const resp = await fetch(file.rawUrl, { method: 'GET', signal });
    if (resp.ok) {
      const text = (await resp.text()).trim();
      if (text) return text;
    }
  } catch {
    // Fall through to authenticated GitHub Contents API for private repos
  }

  if (token) {
    try {
      const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
      const apiResp = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
        {
          headers: {
            Accept: 'application/vnd.github.raw',
            Authorization: `Bearer ${token}`,
          },
          signal,
        },
      );
      if (apiResp.ok) {
        const text = (await apiResp.text()).trim();
        if (text) return text;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchGithubProjectContext(
  rawUrl: string,
  options: {
    maxFiles?: number;
    maxTotalChars?: number;
    focusHint?: string;
    settings?: Pick<LlmSettings, 'companionUrl' | 'githubToken'>;
    signal?: AbortSignal;
  } = {},
): Promise<GithubProjectContext> {
  const ref = parseGithubProjectUrl(rawUrl);
  if (!ref) {
    throw new Error(
      '请输入有效的 GitHub 仓库链接，例如 https://github.com/owner/repo 或子目录链接 https://github.com/owner/repo/tree/main/subdir',
    );
  }

  const maxFiles = options.maxFiles ?? 20;
  const maxTotalChars = options.maxTotalChars ?? 36000;
  const token = options.settings?.githubToken?.trim() ?? '';
  const companionUrl = options.settings?.companionUrl?.trim() ?? '';
  const repoUrl = `https://github.com/${ref.owner}/${ref.repo}`;

  // Resolution priority:
  // 1) Authenticated GitHub API if user set githubToken (5000 req/hr, supports private repos)
  // 2) Local Companion /api/github/repo-tree (uses local gh auth token OR codeload ZIP with zero rate limit!)
  // 3) Direct browser anonymous GitHub API (throws actionable guidance on 403 rather than silently faking from README)
  let resolvedTree: ResolvedRepoTree | null = null;
  let outdatedProxy = false;
  if (token) {
    resolvedTree = await fetchDirectRepoTree(ref, token, options.signal);
  } else {
    if (companionUrl) {
      const companionRes = await tryCompanionRepoTree(companionUrl, ref, token, options.signal);
      resolvedTree = companionRes.tree;
      outdatedProxy = companionRes.outdatedProxy;
    }
    if (!resolvedTree) {
      resolvedTree = await fetchDirectRepoTree(ref, '', options.signal, outdatedProxy);
    }
  }

  const selected = selectGithubProjectFiles(
    resolvedTree.blobPaths,
    ref.owner,
    ref.repo,
    resolvedTree.branch,
    ref.subpath ?? '',
    maxFiles,
    options.focusHint ?? '',
  );

  if (selected.length === 0) {
    throw new Error('未在该 GitHub 仓库中发现可读的 README、依赖清单或源码文件。');
  }

  const dependencySet = new Set<string>();
  const rawResults = await Promise.all(
    selected.map(async (file) => {
      const text = await fetchSingleRepoFileText(
        file,
        ref.owner,
        ref.repo,
        resolvedTree.branch,
        token,
        options.signal,
      );
      if (!text) return null;

      if (file.role === 'manifest') {
        for (const dep of extractDependenciesFromManifest(file.path, text)) {
          dependencySet.add(dep);
        }
      } else if (file.role === 'source' || file.role === 'eval_config') {
        for (const dep of extractImportsFromSource(file.path, text)) {
          dependencySet.add(dep);
        }
      }

      const budget = perFileCharBudget(file.role);
      if (file.role === 'source' || file.role === 'eval_config') {
        const excerpt = extractSmartSourceExcerpt(file.path, text, budget);
        return {
          path: file.path,
          role: file.role,
          chars: excerpt.content.length,
          truncated: excerpt.truncated,
          content: excerpt.content,
        } satisfies FetchedProjectRepoFile;
      }

      const slice = text.slice(0, budget).trim();
      return {
        path: file.path,
        role: file.role,
        chars: slice.length,
        truncated: text.length > budget,
        content: slice,
      } satisfies FetchedProjectRepoFile;
    }),
  );

  const fetchedFiles: FetchedProjectRepoFile[] = [];
  let totalChars = 0;
  for (const entry of rawResults) {
    if (!entry) continue;
    const remaining = maxTotalChars - totalChars;
    if (remaining < 350) break;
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

  if (fetchedFiles.length === 0) {
    throw new Error('仓库核心源码拉取失败，请检查网络连接（私有仓库请在「模型配置」中填入 GitHub Token）。');
  }

  const selectedSourceCount = selected.filter(
    (f) => f.role === 'source' || f.role === 'eval_config',
  ).length;
  const sourceFileCount = fetchedFiles.filter(
    (f) => f.role === 'source' || f.role === 'eval_config',
  ).length;
  if (selectedSourceCount > 0 && sourceFileCount === 0) {
    throw new Error(
      `已发现 ${selectedSourceCount} 个源码文件，但拉取源码原文均失败（仅拿到文档/清单）。请检查访问 raw.githubusercontent.com 的网络状况，或在「模型配置」中填写 GitHub Token 后重试。`,
    );
  }
  const hasTests = resolvedTree.blobPaths.some((p) => TEST_PATH_REGEX.test(p));

  const baseContext = {
    owner: ref.owner,
    repo: ref.repo,
    branch: resolvedTree.branch,
    subpath: ref.subpath ?? '',
    repoUrl,
    homepage: resolvedTree.homepage,
    description: resolvedTree.description,
    primaryLanguage: resolvedTree.primaryLanguage,
    topics: resolvedTree.topics,
    stars: resolvedTree.stars,
    forks: resolvedTree.forks,
    createdAt: resolvedTree.createdAt,
    pushedAt: resolvedTree.pushedAt,
    suggestedPeriod: buildSuggestedPeriod(resolvedTree.createdAt, resolvedTree.pushedAt),
    totalFiles: resolvedTree.blobPaths.length,
    sourceFileCount,
    hasTests,
    directorySummary: buildDirectorySummary(resolvedTree.blobPaths, ref.subpath ?? ''),
    detectedDependencies: Array.from(dependencySet).slice(0, 32),
    fetchedFiles,
    fetchMode: resolvedTree.fetchMode,
  };

  return {
    ...baseContext,
    promptBlock: buildGithubProjectPromptBlock(baseContext),
    originalTextDigest: buildGithubOriginalTextDigest(baseContext),
  };
}
