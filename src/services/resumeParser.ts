/// <reference types="vite/client" />
import type {
  EducationEntry,
  ProjectItem,
  ResumeDoc,
  ResumeLayoutProfile,
  WorkEntry,
} from '../domain/types';
import {
  detectSectionKeyFromHeading,
  extractLayoutFromDocxBuffer,
  extractLayoutFromPdfDocument,
  extractLayoutFromText,
} from './layoutExtractor';
import { clearOriginalSourceFile, saveOriginalSourceFile } from './sourceFileStore';

type SectionKey = 'header' | 'summary' | 'skills' | 'education' | 'work' | 'projects' | 'extra';

const DATE_RANGE_REGEX =
  /(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?\s*(?:[-–—~～至到]+\s*(?:(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?|至今|现在|present|now))|(?:19|20)\d{2}\s*[-–—~～至到]\s*(?:(?:19|20)\d{2}|至今|现在|present|now)/i;

const BULLET_PREFIX_REGEX = /^(?:[-•*·▪●○◆▸►]|\(\d+\)|（\d+）)\s*/;

const DETAIL_LABEL_REGEX =
  /^(?:项目背景|背景|业务背景|核心职责|职责|主要工作|架构|技术架构|技术方案|方案|核心难点|难点|挑战|优化|量化成果|成果|效果|业绩|收益|技术栈|使用技术|关键词|结果|产出)\s*[：:]/;

export async function extractResumeFromFile(file: File): Promise<{
  rawText: string;
  layoutProfile: ResumeLayoutProfile;
}> {
  const lowerName = file.name.toLowerCase();

  if (
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.markdown') ||
    lowerName.endsWith('.txt') ||
    file.type.startsWith('text/')
  ) {
    const rawText = (await file.text()).trim();
    await clearOriginalSourceFile();
    const format = lowerName.endsWith('.md') || lowerName.endsWith('.markdown') ? 'markdown' : 'text';
    const layoutProfile = extractLayoutFromText(rawText, { format, fileName: file.name });
    return { rawText, layoutProfile };
  }

  if (lowerName.endsWith('.docx')) {
    const [mammoth, arrayBuffer] = await Promise.all([import('mammoth'), file.arrayBuffer()]);
    await saveOriginalSourceFile({
      name: file.name,
      mimeType:
        file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      format: 'docx',
      buffer: arrayBuffer,
    });
    const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer.slice(0) });
    const rawText = result.value.trim();
    const layoutProfile = await extractLayoutFromDocxBuffer(arrayBuffer, file.name, rawText);
    return { rawText, layoutProfile };
  }

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const [pdfjs, workerModule, arrayBuffer] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      file.arrayBuffer(),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

    await saveOriginalSourceFile({
      name: file.name,
      mimeType: file.type || 'application/pdf',
      format: 'pdf',
      buffer: arrayBuffer,
    });

    const data = new Uint8Array(arrayBuffer.slice(0));
    const loadingTask = pdfjs.getDocument({ data });
    const pdf = await loadingTask.promise;

    const pageTexts: string[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          if (currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ')) {
            currentLine +=
              /^[A-Za-z0-9]/.test(item.str) && /[A-Za-z0-9]$/.test(currentLine) ? ' ' : '';
          }
          currentLine += item.str;
        }
        if (item.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = '';
          lastY = null;
        } else if (y !== null) {
          lastY = y;
        }
      }
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }
      pageTexts.push(lines.join('\n'));
    }

    const rawText = pageTexts.join('\n\n').trim();
    const layoutProfile = await extractLayoutFromPdfDocument(pdf, file.name, rawText);
    return { rawText, layoutProfile };
  }

  throw new Error('暂不支持该文件格式，请上传 .pdf、.docx、.md 或 .txt 简历文件。');
}

export async function extractTextFromFile(file: File): Promise<string> {
  const { rawText } = await extractResumeFromFile(file);
  return rawText;
}

function detectSectionHeading(line: string): SectionKey | null {
  return detectSectionKeyFromHeading(line);
}

function extractDateRange(line: string): { period: string; rest: string } {
  const match = DATE_RANGE_REGEX.exec(line);
  if (!match) return { period: '', rest: line.trim() };
  const period = match[0].trim();
  const rest = `${line.slice(0, match.index)} ${line.slice(match.index + match[0].length)}`
    .replace(/[|｜/—–]+\s*$/, '')
    .replace(/^\s*[|｜/—–]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { period, rest };
}

function parseHeaderLines(lines: string[]): ResumeDoc['profile'] {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  let name = '';
  const contactParts: string[] = [];
  let targetTitle = '';
  let yearsOfExperience = '';

  const contactRegex = /@|1[3-9]\d{9}|github\.com|linkedin|微信|wechat|电话|邮箱|手机|城市|坐标|北京|上海|深圳|杭州|广州|成都|南京/i;
  const targetRegex = /(?:求职意向|意向岗位|目标岗位|期望职位|应聘岗位)\s*[：:]\s*(.+)/i;
  const yearsRegex = /(\d+\s*(?:\+|多)?\s*年(?:以上)?(?:相关|算法|开发|工作)?经验|应届(?:生|毕业生)?)/;

  for (const rawLine of nonEmpty) {
    const line = rawLine.replace(/^#+\s*/, '').trim();
    const targetMatch = targetRegex.exec(line);
    if (targetMatch) {
      targetTitle = targetMatch[1].trim();
      continue;
    }
    const yearsMatch = yearsRegex.exec(line);
    if (yearsMatch && !yearsOfExperience) {
      yearsOfExperience = yearsMatch[1].trim();
    }

    if (contactRegex.test(line)) {
      contactParts.push(line);
      continue;
    }

    if (!name) {
      const parts = line
        .split(/[|｜—–]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const firstPart = parts[0] || line;
      if (firstPart.length <= 24) {
        name = firstPart;
        if (parts.length > 1 && !targetTitle) {
          const titlePart = parts
            .slice(1)
            .find((p) => !yearsRegex.test(p) && !contactRegex.test(p));
          if (titlePart) targetTitle = titlePart;
        }
        continue;
      }
    }

    if (!targetTitle && line.length <= 40) {
      targetTitle = line;
    } else {
      contactParts.push(line);
    }
  }

  return {
    name,
    contact: contactParts.join(' | '),
    targetTitle,
    yearsOfExperience,
    summary: '',
  };
}

function parseSkillsLines(lines: string[]): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];

  for (const rawLine of lines) {
    const cleaned = rawLine
      .trim()
      .replace(BULLET_PREFIX_REGEX, '')
      .replace(/^[^：:]{1,12}[：:]\s*/, '');
    if (!cleaned) continue;

    const tokens = cleaned
      .split(/[、，,;；|｜/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.length <= 40);

    for (const token of tokens) {
      const norm = token.toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        skills.push(token);
      }
    }
  }

  return skills;
}

function parseEducationLines(lines: string[]): EducationEntry[] {
  const entries: EducationEntry[] = [];
  const degreeRegex = /(博士|硕士|研究生|本科|学士|Ph\.?D|Master|Bachelor|M\.S\.|B\.S\.)/i;
  let current: EducationEntry | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isBullet = BULLET_PREFIX_REGEX.test(line);
    const { period, rest } = extractDateRange(line);

    if (!isBullet && (period || /大学|学院|University|Institute/i.test(line))) {
      if (current) entries.push(current);
      const degreeMatch = degreeRegex.exec(rest);
      const degree = degreeMatch ? degreeMatch[1] : '';
      const parts = rest
        .split(/[|｜·/—–\t]+|\s{2,}/)
        .map((s) => s.trim())
        .filter(Boolean);

      const school = parts[0] || rest;
      const majorParts = parts.slice(1).filter((p) => p !== degree);
      const major = majorParts[0] || '';
      const highlights = majorParts.slice(1).join('；');

      current = {
        id: `edu_${entries.length + 1}`,
        school,
        degree,
        major,
        period,
        highlights,
      };
    } else if (current) {
      const text = line.replace(BULLET_PREFIX_REGEX, '').trim();
      current.highlights = current.highlights ? `${current.highlights}\n${text}` : text;
    }
  }

  if (current) entries.push(current);
  return entries;
}

function parseWorkLines(lines: string[]): WorkEntry[] {
  const entries: WorkEntry[] = [];
  let current: WorkEntry | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isBullet = BULLET_PREFIX_REGEX.test(line);
    const isMarkdownHeader = /^#{2,5}\s+/.test(line);
    const cleanLine = line.replace(/^#{2,5}\s+/, '').trim();
    const { period, rest } = extractDateRange(cleanLine);

    const looksLikeHeader =
      isMarkdownHeader ||
      (!isBullet &&
        !DETAIL_LABEL_REGEX.test(cleanLine) &&
        (Boolean(period) || (/[|｜]/.test(cleanLine) && cleanLine.length <= 60)));

    if (looksLikeHeader) {
      if (current) entries.push(current);
      const parts = rest
        .split(/[|｜·—–\t]+|\s{2,}/)
        .map((s) => s.trim())
        .filter(Boolean);
      current = {
        id: `work_${entries.length + 1}`,
        company: parts[0] || rest || cleanLine,
        role: parts[1] || '',
        period,
        summary: parts.slice(2).join(' | '),
      };
    } else if (current) {
      current.summary = current.summary ? `${current.summary}\n${line}` : line;
    } else {
      current = {
        id: `work_${entries.length + 1}`,
        company: cleanLine,
        role: '',
        period: '',
        summary: '',
      };
    }
  }

  if (current) entries.push(current);
  return entries;
}

function isProjectHeaderLine(line: string, prevWasBlank: boolean, currentBodyCount: number): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (BULLET_PREFIX_REGEX.test(trimmed)) return false;
  if (DETAIL_LABEL_REGEX.test(trimmed)) return false;

  if (/^#{2,5}\s+/.test(trimmed)) return true;
  if (/^(?:\d+[.、)）]|[一二三四五六七八九十]+、|项目\s*[一二三四五六七八九十\d]+[：:]?)\s*\S+/.test(trimmed)) {
    return true;
  }
  if (DATE_RANGE_REGEX.test(trimmed) && trimmed.length <= 90) return true;
  if (prevWasBlank && currentBodyCount > 0 && trimmed.length <= 64 && !/[。；;]$/.test(trimmed)) {
    return true;
  }
  if (/[|｜]/.test(trimmed) && trimmed.length <= 72 && !/[。；;]/.test(trimmed)) {
    return true;
  }
  return false;
}

function parseProjectHeader(rawHeader: string): {
  name: string;
  companyOrContext: string;
  role: string;
  period: string;
} {
  const cleaned = rawHeader
    .trim()
    .replace(/^#{2,5}\s+/, '')
    .replace(/^(?:\d+[.、)）]|[一二三四五六七八九十]+、|项目\s*[一二三四五六七八九十\d]+\s*[：:]?)\s*/, '')
    .replace(/^【([^】]+)】/, '$1')
    .trim();

  const { period, rest } = extractDateRange(cleaned);
  const parts = rest
    .split(/[|｜\t]+|\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const name = parts[0] || rest || cleaned;
  let role = '';
  let companyOrContext = '';

  for (const part of parts.slice(1)) {
    if (!role && /(?:工程师|算法|开发|负责人|实习生|架构师|Leader|Owner|核心成员|成员)/i.test(part)) {
      role = part;
    } else if (!companyOrContext) {
      companyOrContext = part;
    } else if (!role) {
      role = part;
    }
  }

  return { name, companyOrContext, role, period };
}

function parseProjectLines(lines: string[]): ProjectItem[] {
  const blocks: Array<{ header: string; body: string[] }> = [];
  let current: { header: string; body: string[] } | null = null;
  let prevWasBlank = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      prevWasBlank = true;
      continue;
    }

    if (isProjectHeaderLine(trimmed, prevWasBlank, current?.body.length ?? 0)) {
      if (current) blocks.push(current);
      current = { header: trimmed, body: [] };
    } else if (current) {
      current.body.push(trimmed);
    } else {
      current = { header: trimmed, body: [] };
    }
    prevWasBlank = false;
  }

  if (current) blocks.push(current);

  return blocks.map((block, index) => {
    const meta = parseProjectHeader(block.header);
    const originalText = [block.header, ...block.body].join('\n').trim();
    return {
      id: `proj_${index + 1}`,
      name: meta.name || `项目 ${index + 1}`,
      companyOrContext: meta.companyOrContext,
      period: meta.period,
      role: meta.role,
      source: 'original',
      userHint: '',
      originalText,
      decision: 'keep',
      audit: null,
      optimizedDraft: null,
      realismFindings: [],
      interviewQAs: [],
    };
  });
}

export function parseResumeHeuristically(rawText: string): {
  resume: ResumeDoc;
  projects: ProjectItem[];
} {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  const buckets: Record<SectionKey, string[]> = {
    header: [],
    summary: [],
    skills: [],
    education: [],
    work: [],
    projects: [],
    extra: [],
  };

  let activeSection: SectionKey = 'header';
  for (const line of lines) {
    const detected = detectSectionHeading(line);
    if (detected) {
      activeSection = detected;
      continue;
    }
    buckets[activeSection].push(line);
  }

  const profile = parseHeaderLines(buckets.header);
  const summaryText = buckets.summary
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
  if (summaryText) {
    profile.summary = summaryText;
  }

  const skills = parseSkillsLines(buckets.skills);
  const education = parseEducationLines(buckets.education);
  const workExperiences = parseWorkLines(buckets.work);
  const projects = parseProjectLines(buckets.projects);
  const extraNotes = buckets.extra
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

  return {
    resume: {
      profile,
      education,
      skills,
      workExperiences,
      extraNotes,
      rawText: normalized.trim(),
    },
    projects,
  };
}
