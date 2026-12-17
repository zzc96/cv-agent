import type { LlmSettings } from '../domain/types';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionOptions {
  jsonMode?: boolean;
  temperature?: number;
  signal?: AbortSignal;
}

export function repairJsonStringEscapes(text: string): string {
  let out = '';
  let inString = false;
  let inDisplayMath = false;
  let inInlineMath = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
        inDisplayMath = false;
        inInlineMath = false;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      inDisplayMath = false;
      inInlineMath = false;
      out += ch;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }

    if (ch === '$') {
      if (text[i + 1] === '$') {
        inDisplayMath = !inDisplayMath;
        out += '$$';
        i += 1;
        continue;
      }
      if (!inDisplayMath) {
        inInlineMath = !inInlineMath;
      }
      out += '$';
      continue;
    }

    if (ch === '\\') {
      const next = text[i + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }
      // Already-escaped backslash, quote, or slash — consume pair as-is so valid \\frac / \\sum stay intact.
      if (next === '\\' || next === '"' || next === '/') {
        out += '\\' + next;
        i += 1;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
        out += text.slice(i, i + 6);
        i += 5;
        continue;
      }

      const rest = text.slice(i + 1);
      const inMath = inDisplayMath || inInlineMath;

      if (next === 'f' || next === 'b') {
        // ASCII formfeed/backspace never legitimately precedes letters in JSON prose; it is LaTeX (\frac, \beta, \begin, \bar, \big, \boxed, \binom, \forall).
        if (/^[fb][a-zA-Z]/.test(rest)) {
          out += '\\\\' + next;
          i += 1;
          continue;
        }
        out += '\\' + next;
        i += 1;
        continue;
      }

      if (next === 't') {
        if (
          /^t(?:heta|ext(?=[{\s])|au(?![a-zA-Z])|imes(?![a-zA-Z])|ilde|anh|riangle|iny(?![a-zA-Z])|hick)/.test(
            rest,
          ) ||
          (inMath && /^t(?:ext|o(?![a-zA-Z])|op(?![a-zA-Z]))/.test(rest))
        ) {
          out += '\\\\t';
          i += 1;
          continue;
        }
        out += '\\t';
        i += 1;
        continue;
      }

      if (next === 'r') {
        if (
          /^r(?:ight|ho(?![a-zA-Z])|angle|floor|ceil)/.test(rest) ||
          (inMath && /^r(?:ule|ef|eal|m(?![a-zA-Z]))/.test(rest))
        ) {
          out += '\\\\r';
          i += 1;
          continue;
        }
        out += '\\r';
        i += 1;
        continue;
      }

      if (next === 'n') {
        if (
          /^n(?:abla|eq(?![a-zA-Z])|orm(?![a-zA-Z])|less|gtr|subseteq)/.test(rest) ||
          (inMath && /^n(?:u(?![a-zA-Z])|ot(?![a-zA-Z])|i(?![a-zA-Z])|ewline|mid)/.test(rest))
        ) {
          out += '\\\\n';
          i += 1;
          continue;
        }
        out += '\\n';
        i += 1;
        continue;
      }

      // Any other \X inside JSON string (e.g. \sum, \pi, \left, \cdot, \clip, \mathbb, \mathcal, \epsilon, \|, \{) is illegal JSON -> double-escape.
      out += '\\\\' + next;
      i += 1;
      continue;
    }

    out += ch;
  }

  return out;
}

function tryParseJsonWithRepair(candidate: string): { parsed: unknown; jsonText: string } | null {
  const repaired = repairJsonStringEscapes(candidate);
  try {
    return { parsed: JSON.parse(repaired), jsonText: repaired };
  } catch {
    if (repaired !== candidate) {
      try {
        return { parsed: JSON.parse(candidate), jsonText: candidate };
      } catch {
        return null;
      }
    }
    return null;
  }
}

function findBalancedJson(text: string): string | null {
  for (let start = 0; start < text.length; start += 1) {
    const ch = text[start];
    if (ch !== '{' && ch !== '[') continue;

    const stack: string[] = [ch === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;

    for (let i = start + 1; i < text.length; i += 1) {
      const cur = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (cur === '\\') {
          escaped = true;
        } else if (cur === '"') {
          inString = false;
        }
        continue;
      }

      if (cur === '"') {
        inString = true;
      } else if (cur === '{') {
        stack.push('}');
      } else if (cur === '[') {
        stack.push(']');
      } else if (cur === '}' || cur === ']') {
        if (stack.length > 0 && stack[stack.length - 1] === cur) {
          stack.pop();
          if (stack.length === 0) {
            const candidate = text.slice(start, i + 1);
            const parsed = tryParseJsonWithRepair(candidate);
            if (parsed) {
              return parsed.jsonText;
            }
            break;
          }
        } else {
          break;
        }
      }
    }
  }
  return null;
}

export function salvageTruncatedJsonObjects(raw: string): Record<string, unknown>[] {
  let text = raw.trim();
  if (!text) return [];
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const repaired = repairJsonStringEscapes(text);

  // Start scanning from the array opening `[` of `"topics": [` / `"chapters": [` / top-level `[`
  const arrayFieldMatch = /"(?:topics|chapters|items|cards|modules)"\s*:\s*\[/i.exec(repaired);
  const scanStart = arrayFieldMatch
    ? arrayFieldMatch.index + arrayFieldMatch[0].length
    : repaired.indexOf('[') >= 0
      ? repaired.indexOf('[') + 1
      : 0;

  const objects: Record<string, unknown>[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objStart = -1;

  for (let i = scanStart; i < repaired.length; i += 1) {
    const cur = repaired[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (cur === '\\') {
        escaped = true;
      } else if (cur === '"') {
        inString = false;
      }
      continue;
    }

    if (cur === '"') {
      inString = true;
    } else if (cur === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (cur === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart >= 0) {
          const slice = repaired.slice(objStart, i + 1);
          try {
            const parsed: unknown = JSON.parse(slice);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              objects.push(parsed as Record<string, unknown>);
            }
          } catch {
            // Skip malformed fragment
          }
          objStart = -1;
        }
      }
    } else if (cur === ']' && depth === 0) {
      break;
    }
  }

  return objects;
}

export function extractJsonFromText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const direct = tryParseJsonWithRepair(trimmed);
  if (direct) return direct.jsonText;

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const inner = match[1].trim();
    if (!inner) continue;
    const fenced = tryParseJsonWithRepair(inner);
    if (fenced) return fenced.jsonText;
    const balanced = findBalancedJson(inner);
    if (balanced) return balanced;
  }

  const balanced = findBalancedJson(trimmed);
  return balanced ?? repairJsonStringEscapes(trimmed);
}

export function parseJsonBoundary<T>(
  raw: string,
  validator: (val: unknown) => val is T,
  label: string,
): T {
  const extracted = extractJsonFromText(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`${label} JSON 解析失败：${detail}`);
  }

  if (!validator(parsed)) {
    throw new Error(`${label} 返回的 JSON 结构不符合预期字段要求。`);
  }
  return parsed;
}

function isLocalEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl);
}

function extractErrorDetail(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return '';
  try {
    const obj = JSON.parse(trimmed) as {
      error?: { message?: string } | string;
      detail?: string;
      message?: string;
    };
    if (typeof obj.error === 'string') return obj.error;
    if (obj.error && typeof obj.error.message === 'string') return obj.error.message;
    if (typeof obj.detail === 'string') return obj.detail;
    if (typeof obj.message === 'string') return obj.message;
  } catch {
    // Plain text fallback.
  }
  return trimmed.slice(0, 240);
}

function formatHttpError(status: number, detail: string): string {
  const suffix = detail ? `（${detail}）` : '';
  if (status === 401) {
    return `API Key 无效或未通过认证（HTTP 401），请检查模型设置${suffix}。`;
  }
  if (status === 403) {
    return `当前账号无权调用该模型或接口（HTTP 403）${suffix}。`;
  }
  if (status === 404) {
    return `接口路径或模型名称不存在（HTTP 404），请确认 API Base URL 与 Model${suffix}。`;
  }
  if (status === 429) {
    return `模型请求触发限流或额度不足（HTTP 429），请稍后重试${suffix}。`;
  }
  if (status >= 500) {
    return `模型服务端返回异常（HTTP ${status}），请稍后重试${suffix}。`;
  }
  return `模型请求失败（HTTP ${status}）${suffix}。`;
}

function readAssistantContent(data: unknown): string {
  if (!data || typeof data !== 'object') {
    throw new Error('模型返回结果格式异常：响应体不是有效 JSON 对象。');
  }
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error('模型返回结果中缺少 choices 内容。');
  }
  const first = choices[0] as { message?: { content?: unknown } };
  const content = first?.message?.content;

  if (typeof content === 'string') {
    const trimmed = content.trim();
    if (!trimmed) throw new Error('模型返回了空内容，请重试。');
    return trimmed;
  }

  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('')
      .trim();
    if (joined) return joined;
  }

  throw new Error('模型返回内容无法解析为文本。');
}

async function sendRequest(
  settings: LlmSettings,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  const apiBaseUrl = settings.apiBaseUrl.trim().replace(/\/$/, '');
  const apiKey = settings.apiKey.trim();

  if (settings.useCompanionProxy) {
    const companionBase = settings.companionUrl.trim().replace(/\/$/, '');
    if (!companionBase) {
      throw new Error('已开启本地代理转发，请先填写本地辅助服务地址（默认 http://127.0.0.1:8787）。');
    }
    try {
      return await fetch(`${companionBase}/api/llm/proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_base_url: apiBaseUrl,
          api_key: apiKey,
          payload,
        }),
        signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('模型请求已取消。');
      }
      throw new Error(
        `无法连接本地辅助服务（${companionBase}），请先在 companion 目录运行 uvicorn app:app --host 127.0.0.1 --port 8787，或关闭本地代理模式。`,
      );
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    return await fetch(`${apiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('模型请求已取消。');
    }
    throw new Error(
      '浏览器直连模型接口失败（通常是目标 API 未开放 CORS 跨域或网络不可达）。建议启动本地 Python 辅助服务并在设置中开启「通过本地代理转发 LLM 请求」。',
    );
  }
}

export async function chatCompletion(
  settings: LlmSettings,
  messages: ChatMessage[],
  options: ChatCompletionOptions = {},
): Promise<string> {
  const apiBaseUrl = settings.apiBaseUrl.trim();
  const model = settings.model.trim();

  if (!apiBaseUrl) {
    throw new Error('请先在模型设置中填写 API Base URL。');
  }
  if (!model) {
    throw new Error('请先在模型设置中填写模型名称（Model）。');
  }
  if (!settings.apiKey.trim() && !isLocalEndpoint(apiBaseUrl)) {
    throw new Error('请先在模型设置中填写 API Key（本地 Ollama 接口可留空）。');
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: options.temperature ?? settings.temperature,
  };
  if (options.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  let response = await sendRequest(settings, payload, options.signal);

  if (!response.ok && response.status === 400 && options.jsonMode) {
    const errBody = await response.text();
    if (/response_format|json_object/i.test(errBody)) {
      const fallbackPayload = { ...payload };
      delete fallbackPayload.response_format;
      response = await sendRequest(settings, fallbackPayload, options.signal);
    } else {
      throw new Error(formatHttpError(response.status, extractErrorDetail(errBody)));
    }
  }

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(formatHttpError(response.status, extractErrorDetail(errBody)));
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('模型接口返回的响应不是合法 JSON。');
  }

  return readAssistantContent(data);
}

function extractDeltaText(parsed: unknown): string {
  if (!parsed || typeof parsed !== 'object') return '';
  const choices = (parsed as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const first = choices[0] as {
    delta?: { content?: unknown };
    message?: { content?: unknown };
  };
  const content = first?.delta?.content ?? first?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

export function parseSseLinesFromText(rawText: string): string {
  let accumulated = '';
  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed: unknown = JSON.parse(payload);
      accumulated += extractDeltaText(parsed);
    } catch {
      // Ignore partial or non-JSON SSE keepalive lines.
    }
  }
  return accumulated;
}

export interface ChatStreamOptions {
  temperature?: number;
  signal?: AbortSignal;
  onDelta?: (delta: string, accumulated: string) => void;
  onStreamFallback?: (reason: 'outdated_proxy' | 'upstream_non_streaming') => void;
}

export async function chatCompletionStream(
  settings: LlmSettings,
  messages: ChatMessage[],
  options: ChatStreamOptions = {},
): Promise<string> {
  const apiBaseUrl = settings.apiBaseUrl.trim();
  const model = settings.model.trim();

  if (!apiBaseUrl) {
    throw new Error('请先在模型设置中填写 API Base URL。');
  }
  if (!model) {
    throw new Error('请先在模型设置中填写模型名称（Model）。');
  }
  if (!settings.apiKey.trim() && !isLocalEndpoint(apiBaseUrl)) {
    throw new Error('请先在模型设置中填写 API Key（本地 Ollama 接口可留空）。');
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: options.temperature ?? settings.temperature,
    stream: true,
  };

  const response = await sendRequest(settings, payload, options.signal);

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(formatHttpError(response.status, extractErrorDetail(errBody)));
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('application/json') || !response.body) {
    const raw = await response.text();
    try {
      const data: unknown = JSON.parse(raw);
      if (
        data &&
        typeof data === 'object' &&
        'error' in data &&
        typeof (data as { error?: { message?: unknown } }).error?.message === 'string' &&
        (data as { error: { message: string } }).error.message.includes('data:')
      ) {
        const recovered = parseSseLinesFromText(
          (data as { error: { message: string } }).error.message,
        ).trim();
        if (recovered) {
          options.onStreamFallback?.('outdated_proxy');
          options.onDelta?.(recovered, recovered);
          return recovered;
        }
      }
      const content = readAssistantContent(data);
      options.onStreamFallback?.('upstream_non_streaming');
      options.onDelta?.(content, content);
      return content;
    } catch (err) {
      const recovered = parseSseLinesFromText(raw).trim();
      if (recovered) {
        options.onStreamFallback?.(
          settings.useCompanionProxy ? 'outdated_proxy' : 'upstream_non_streaming',
        );
        options.onDelta?.(recovered, recovered);
        return recovered;
      }
      throw err instanceof Error ? err : new Error('模型接口返回的响应无法解析。');
    }
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed: unknown = JSON.parse(dataStr);
          const delta = extractDeltaText(parsed);
          if (delta) {
            accumulated += delta;
            options.onDelta?.(delta, accumulated);
          }
        } catch {
          // Ignore malformed keepalive fragments.
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      const tail = parseSseLinesFromText(buffer);
      if (tail) {
        accumulated += tail;
        options.onDelta?.(tail, accumulated);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (accumulated.trim()) {
        return accumulated.trim();
      }
      throw new Error('模型请求已取消。');
    }
    throw err;
  } finally {
    reader.releaseLock();
  }

  const finalText = accumulated.trim();
  if (!finalText) {
    throw new Error('模型返回了空内容，请重试。');
  }
  return finalText;
}

export async function chatCompletionJson<T>(
  settings: LlmSettings,
  messages: ChatMessage[],
  validator: (val: unknown) => val is T,
  label: string,
  options: {
    temperature?: number;
    signal?: AbortSignal;
    salvageFallback?: (raw: string) => T | null;
  } = {},
): Promise<T> {
  const firstRaw = await chatCompletion(settings, messages, {
    temperature: options.temperature,
    signal: options.signal,
    jsonMode: true,
  });

  try {
    return parseJsonBoundary(firstRaw, validator, label);
  } catch (firstErr) {
    const firstSalvaged = options.salvageFallback?.(firstRaw);
    if (firstSalvaged !== null && firstSalvaged !== undefined) {
      return firstSalvaged;
    }

    const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
    const repairMessages: ChatMessage[] = [
      ...messages,
      { role: 'assistant', content: firstRaw },
      {
        role: 'user',
        content:
          `你上一次的输出未通过严格 JSON 校验（原因：${errMsg}）。` +
          '请不要输出任何解释文字或 Markdown 代码块，仅返回一个严格合法、字段完整的 JSON 对象；JSON 字符串中若包含 LaTeX 公式，请务必将所有反斜杠双写（例如 \\\\frac、\\\\sum、\\\\theta），并控制篇幅确保 JSON 完整闭合。',
      },
    ];

    const repairedRaw = await chatCompletion(settings, repairMessages, {
      signal: options.signal,
      jsonMode: true,
      temperature: 0.1,
    });
    try {
      return parseJsonBoundary(repairedRaw, validator, `${label}（自动修复后）`);
    } catch (repairErr) {
      const repairedSalvaged = options.salvageFallback?.(repairedRaw);
      if (repairedSalvaged !== null && repairedSalvaged !== undefined) {
        return repairedSalvaged;
      }
      throw repairErr;
    }
  }
}

export async function testLlmConnection(
  settings: LlmSettings,
): Promise<{ ok: boolean; latencyMs: number; reply: string; error?: string }> {
  const startedAt = Date.now();
  try {
    const reply = await chatCompletion(
      settings,
      [
        { role: 'system', content: '你是一个连通性测试助手，请用最简短的一句话回复。' },
        { role: 'user', content: '请只回复 OK' },
      ],
      { temperature: 0 },
    );
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      reply,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      reply: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractModelIds(data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const rawList =
    Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: unknown[] }).data
      : Array.isArray((data as { models?: unknown }).models)
        ? (data as { models: unknown[] }).models
        : [];

  const ids = new Set<string>();
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      ids.add(item.trim());
    } else if (item && typeof item === 'object') {
      const candidate =
        typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id
          : typeof (item as { name?: unknown }).name === 'string'
            ? (item as { name: string }).name
            : '';
      if (candidate.trim()) ids.add(candidate.trim());
    }
  }
  return Array.from(ids);
}

export async function fetchAvailableModels(settings: LlmSettings): Promise<string[]> {
  const apiBaseUrl = settings.apiBaseUrl.trim().replace(/\/$/, '');
  const apiKey = settings.apiKey.trim();

  if (!apiBaseUrl) {
    throw new Error('请先填写 API Base URL。');
  }

  let response: Response;
  if (settings.useCompanionProxy) {
    const companionBase = settings.companionUrl.trim().replace(/\/$/, '');
    if (!companionBase) {
      throw new Error('已开启本地代理转发，请先填写本地辅助服务地址。');
    }
    try {
      response = await fetch(`${companionBase}/api/llm/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_base_url: apiBaseUrl, api_key: apiKey }),
      });
    } catch {
      throw new Error(
        `无法连接本地辅助服务（${companionBase}），请确认 companion 已启动。`,
      );
    }
  } else {
    const headers: Record<string, string> = {};
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    try {
      response = await fetch(`${apiBaseUrl}/models`, {
        method: 'GET',
        headers,
      });
    } catch {
      throw new Error(
        '拉取模型列表失败（可能是跨域限制或网关未启动）。如使用本机 Magpie，请确认网关已启动或开启本地代理。',
      );
    }
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    throw new Error(formatHttpError(response.status, raw));
  }

  const data: unknown = await response.json();
  const models = extractModelIds(data);
  if (models.length === 0) {
    throw new Error('接口已连通，但未返回可用模型列表，请手动输入模型 ID。');
  }
  return models;
}
