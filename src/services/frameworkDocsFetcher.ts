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
    '浏览器直连该官网文档被 CORS 限制，且本地代理未启动。你可以：1) 直接贴 GitHub 源码/Markdown 链接（免代理直连，如 github.com/.../blob/...）；2) 运行最新版 python3 companion/proxy_zero_deps.py 后重试；3) 或直接复制官网正文粘贴到下方文本框提炼。',
  );
}
