import { DOMParser } from '@xmldom/xmldom';
import {
  DEFAULT_SECTION_ORDER,
  DEFAULT_SECTION_TITLES,
  createDefaultLayoutProfile,
  normalizeLayoutProfile,
} from '../domain/layoutDefaults';
import type {
  LayoutColumnMode,
  LayoutDensity,
  LayoutDividerStyle,
  LayoutEntryRowStyle,
  LayoutFontFamily,
  LayoutHeaderStyle,
  LayoutProjectStyle,
  LayoutSkillsStyle,
  ResumeLayoutProfile,
  ResumeSectionId,
  ResumeSourceFormat,
} from '../domain/types';

export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
  hasEOL?: boolean;
}

export interface PdfTextContentLike {
  items: ReadonlyArray<PdfTextItemLike | object>;
  styles?: Record<string, { fontFamily?: string; ascent?: number; descent?: number }>;
}

export interface PdfPageLike {
  getViewport(params: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<PdfTextContentLike>;
  getOperatorList?: () => Promise<{ fnArray: number[]; argsArray: unknown[] }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

const SECTION_HEADING_PATTERNS: Array<{ key: ResumeSectionId; regex: RegExp }> = [
  {
    key: 'target',
    regex: /^(?:求职意向|意向岗位|目标岗位|期望职位|应聘岗位|career\s*objective|objective)$/i,
  },
  {
    key: 'summary',
    regex:
      /^(?:个人总结|自我评价|个人优势|核心优势|职业概述|个人简介|个人概述|求职总结|summary|profile|about\s*me|professional\s*summary)$/i,
  },
  {
    key: 'skills',
    regex:
      /^(?:专业技能|技术栈|技能清单|核心技能|掌握技能|技能特长|技术能力|skills|technical\s*skills|core\s*skills)$/i,
  },
  {
    key: 'education',
    regex: /^(?:教育背景|教育经历|学历背景|学术背景|求学经历|education|academic\s*background)$/i,
  },
  {
    key: 'work',
    regex:
      /^(?:工作经历|工作经验|实习经历|工作与实习|职业经历|工作履历|work\s*experience|professional\s*experience|experience|employment|internship)$/i,
  },
  {
    key: 'projects',
    regex:
      /^(?:项目经历|项目经验|核心项目|核心项目经历|代表项目|代表项目经历|项目实践|科研项目|主要项目|projects|project\s*experience|selected\s*projects)$/i,
  },
  {
    key: 'extra',
    regex:
      /^(?:证书|资格证书|荣誉证书|个人证书|语言与证书|荣誉奖项|获奖情况|论文专利|开源贡献|开源项目|证书与奖项|其他信息|补充信息|个人荣誉|奖项与证书|publications|awards|certifications|honors|additional\s*information)$/i,
  },
];

const BULLET_LINE_GUARD_REGEX = /^(?:[-•*·▪●○◆▸►\uf06c\uf0b7\uf0a7\uf075\uf0d8]|\(\d+\)|（\d+）)\s*/;
const NUMBERED_SECTION_PREFIX_REGEX = /^(?:[一二三四五六七八九十]+[、.]|\d+[.、])\s*/;
const COMPACT_DATE_REGEX =
  /(?:19|20)\d{2}\s*(?:[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?)?\s*[-–—~～至到]+\s*(?:(?:19|20)\d{2}(?:\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?)?|至今|现在|present|now)/i;
const PROJECT_BULLET_STRUCTURE_REGEX =
  /^(?:[-•*·▪●○◆▸►]\s*)?(?:项目描述|技术内容|项目难点|项目效果)\s*[：:]/;
const SERIF_FONT_REGEX =
  /SimSun|宋体|Songti|NSimSun|STSong|FangSong|仿宋|KaiTi|楷体|Times|Georgia|Cambria|Garamond|Mincho|\bserif\b/i;
const SANS_FONT_REGEX =
  /PingFang|Microsoft\s*YaHei|微软雅黑|SimHei|黑体|Noto\s*Sans|Source\s*Han\s*Sans|Inter|Helvetica|Arial|Calibri|Segoe|Roboto|sans-serif/i;

export function normalizeBulletGlyphs(text: string): string {
  return text
    .replace(/[\uf06c\uf0b7]/g, '●')
    .replace(/\uf0a7/g, '▪')
    .replace(/[\uf075\uf0d8]/g, '◆');
}

function normalizeHeadingTitle(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[\[【(（]\s*/, '')
    .replace(/\s*[\]】)）]$/, '')
    .replace(/[：:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectSectionKeyFromHeading(line: string): ResumeSectionId | null {
  const trimmed = normalizeBulletGlyphs(line).trim();
  if (!trimmed || trimmed.length > 36) return null;
  if (BULLET_LINE_GUARD_REGEX.test(trimmed)) return null;

  const candidate = normalizeHeadingTitle(trimmed);
  for (const entry of SECTION_HEADING_PATTERNS) {
    if (entry.regex.test(candidate)) {
      return entry.key;
    }
  }

  const withoutNumber = candidate.replace(NUMBERED_SECTION_PREFIX_REGEX, '').trim();
  if (withoutNumber && withoutNumber !== candidate) {
    for (const entry of SECTION_HEADING_PATTERNS) {
      if (entry.regex.test(withoutNumber)) {
        return entry.key;
      }
    }
  }

  return null;
}

function detectHeadingStyleFromLine(line: string): string {
  const trimmed = line.trim();
  if (/^###\s+/.test(trimmed)) return '### ';
  if (/^##\s+/.test(trimmed)) return '## ';
  if (/^【.+】$/.test(trimmed)) return '【';
  return '';
}

function detectDominantBulletSymbol(lines: string[]): string {
  const counts: Record<string, number> = {
    '-': 0,
    '*': 0,
    '•': 0,
    '·': 0,
    '●': 0,
  };

  for (const rawLine of lines) {
    const trimmed = normalizeBulletGlyphs(rawLine).trim();
    if (!trimmed) continue;
    if (/^---+$/.test(trimmed) || /^\*\*/.test(trimmed)) continue;
    const match = /^([-*•·●])(?:\s+\S|\S)/.exec(trimmed);
    if (!match) continue;
    const sym = match[1];
    // For '-' and '*', require trailing space to avoid matching markdown bold or hyphenated tokens.
    if ((sym === '-' || sym === '*') && !/^[-*]\s+\S/.test(trimmed)) {
      continue;
    }
    counts[sym] += 1;
  }

  let bestSymbol = '-';
  let bestCount = 0;
  for (const sym of ['-', '•', '●', '*', '·']) {
    if (counts[sym] > bestCount) {
      bestCount = counts[sym];
      bestSymbol = sym;
    }
  }
  return bestSymbol;
}

function detectContentLayoutStyles(
  sectionBuckets: Partial<Record<ResumeSectionId, string[]>>,
): {
  skillsDisplayStyle: LayoutSkillsStyle;
  entryRowStyle: LayoutEntryRowStyle;
  projectStyle: LayoutProjectStyle;
} {
  // 1. Skills display style: list vs inline
  const skillLines = (sectionBuckets.skills ?? []).map((l) => l.trim()).filter(Boolean);
  let bulletedSkillCount = 0;
  let totalSkillLen = 0;
  for (const line of skillLines) {
    if (BULLET_LINE_GUARD_REGEX.test(line)) {
      bulletedSkillCount += 1;
    }
    totalSkillLen += line.replace(BULLET_LINE_GUARD_REGEX, '').trim().length;
  }
  const avgSkillLen = skillLines.length > 0 ? totalSkillLen / skillLines.length : 0;
  const skillsDisplayStyle: LayoutSkillsStyle =
    skillLines.length >= 2 && (bulletedSkillCount >= 2 || avgSkillLen > 16) ? 'list' : 'inline';

  // 2. Entry row style: table_row when education/work entries are compact single-line rows
  const eduLines = (sectionBuckets.education ?? []).map((l) => l.trim()).filter(Boolean);
  const workLines = (sectionBuckets.work ?? []).map((l) => l.trim()).filter(Boolean);
  const entryLines = [...eduLines, ...workLines];
  let entryRowStyle: LayoutEntryRowStyle = 'stacked';
  if (entryLines.length > 0) {
    let dateLineCount = 0;
    let allCompactSingleRows = true;
    for (const line of entryLines) {
      const hasBullet = BULLET_LINE_GUARD_REGEX.test(line);
      const hasDetailPrefix = /^(?:主修课程|荣誉|职责|主要工作|负责|成果|业绩|项目)[：:]/.test(line);
      const endsWithSentencePunct = /[。；;]$/.test(line);
      const hasDate = COMPACT_DATE_REGEX.test(line);
      if (hasDate) dateLineCount += 1;
      if (hasBullet || hasDetailPrefix || endsWithSentencePunct || line.length > 68) {
        allCompactSingleRows = false;
        break;
      }
    }
    if (allCompactSingleRows && dateLineCount >= Math.ceil(entryLines.length * 0.5)) {
      entryRowStyle = 'table_row';
    }
  }

  // 3. Project style: bullets vs labeled
  const projectLines = (sectionBuckets.projects ?? []).map((l) => l.trim()).filter(Boolean);
  let projectBulletCount = 0;
  let projectStructuredLabelCount = 0;
  for (const line of projectLines) {
    if (BULLET_LINE_GUARD_REGEX.test(line)) {
      projectBulletCount += 1;
    }
    if (PROJECT_BULLET_STRUCTURE_REGEX.test(line)) {
      projectStructuredLabelCount += 1;
    }
  }
  const projectStyle: LayoutProjectStyle =
    projectBulletCount >= 3 || projectStructuredLabelCount >= 2 ? 'bullets' : 'labeled';

  return { skillsDisplayStyle, entryRowStyle, projectStyle };
}

export function extractLayoutFromText(
  rawText: string,
  meta?: { format?: ResumeSourceFormat; fileName?: string },
): ResumeLayoutProfile {
  const normalized = normalizeBulletGlyphs(rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
  const lines = normalized.split('\n');

  const discoveredOrder: ResumeSectionId[] = [];
  const sectionTitles: Record<ResumeSectionId, string> = { ...DEFAULT_SECTION_TITLES };
  const headingStyleCounts = new Map<string, number>();
  const sectionBuckets: Partial<Record<ResumeSectionId, string[]>> = {};

  let activeSection: ResumeSectionId | null = null;
  for (const line of lines) {
    const key = detectSectionKeyFromHeading(line);
    if (key) {
      activeSection = key;
      if (!sectionBuckets[key]) sectionBuckets[key] = [];
      if (!discoveredOrder.includes(key)) {
        discoveredOrder.push(key);
        const cleanTitle = normalizeHeadingTitle(line);
        if (cleanTitle) {
          sectionTitles[key] = cleanTitle;
        }
      }

      const style = detectHeadingStyleFromLine(line);
      headingStyleCounts.set(style, (headingStyleCounts.get(style) ?? 0) + 1);
      continue;
    }

    if (activeSection) {
      if (!sectionBuckets[activeSection]) sectionBuckets[activeSection] = [];
      sectionBuckets[activeSection]!.push(line);
    }
  }

  let dominantHeadingPrefix = '## ';
  if (headingStyleCounts.size > 0) {
    let bestStyle = '';
    let bestCount = -1;
    for (const [style, count] of headingStyleCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        bestStyle = style;
      }
    }
    dominantHeadingPrefix = bestStyle;
  }

  const bulletSymbol = detectDominantBulletSymbol(lines);
  const showTargetSection = discoveredOrder.includes('target');
  const { skillsDisplayStyle, entryRowStyle, projectStyle } = detectContentLayoutStyles(sectionBuckets);
  const inferredFormat: ResumeSourceFormat =
    meta?.format ??
    (dominantHeadingPrefix === '## ' || dominantHeadingPrefix === '### ' || /^#\s+/m.test(normalized)
      ? 'markdown'
      : 'text');

  const notes: string[] = [];
  if (discoveredOrder.length > 0) {
    const labels = discoveredOrder.map((id) => sectionTitles[id]).join(' → ');
    notes.push(`已识别原简历模块顺序：${labels}`);
  }
  if (dominantHeadingPrefix === '【') {
    notes.push('已识别原简历标题格式：【模块标题】');
  } else if (dominantHeadingPrefix === '### ' || dominantHeadingPrefix === '## ') {
    notes.push(`已识别 Markdown 标题层级：${dominantHeadingPrefix.trim()}`);
  }
  if (bulletSymbol !== '-') {
    notes.push(`已识别原简历列表符号：「${bulletSymbol}」`);
  }
  if (showTargetSection) {
    notes.push('已识别独立「求职意向」板块');
  }
  if (skillsDisplayStyle === 'list') {
    notes.push('技能展示：逐条圆点列表');
  }
  if (entryRowStyle === 'table_row') {
    notes.push('教育/工作经历：紧凑四列表格对齐');
  }
  if (projectStyle === 'bullets') {
    notes.push('项目详情：分级圆点列表结构');
  }

  return normalizeLayoutProfile({
    ...createDefaultLayoutProfile(),
    sourceFormat: inferredFormat,
    sourceFileName: meta?.fileName ?? '',
    sectionOrder: discoveredOrder.length > 0 ? discoveredOrder : [...DEFAULT_SECTION_ORDER],
    sectionTitles,
    showTargetSection,
    skillsDisplayStyle,
    entryRowStyle,
    projectStyle,
    bulletSymbol,
    markdownHeadingPrefix: dominantHeadingPrefix,
    preservedDocxAvailable: false,
    preservedPdfAvailable: false,
    detectedNotes: notes,
  });
}

// --- XML helpers for DOCX inspection ---

type XmlElement = NonNullable<ReturnType<DOMParser['parseFromString']>['documentElement']>;

function localNameOf(node: { localName?: string | null; nodeName: string }): string {
  if (node.localName) return node.localName;
  const idx = node.nodeName.indexOf(':');
  return idx >= 0 ? node.nodeName.slice(idx + 1) : node.nodeName;
}

function getChildElements(parent: { childNodes: { length: number; item(i: number): unknown } }): XmlElement[] {
  const result: XmlElement[] = [];
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const child = parent.childNodes.item(i) as XmlElement | null;
    if (child && child.nodeType === 1) {
      result.push(child);
    }
  }
  return result;
}

function findFirstChild(parent: XmlElement | null | undefined, name: string): XmlElement | null {
  if (!parent) return null;
  for (const child of getChildElements(parent)) {
    if (localNameOf(child) === name) return child;
  }
  return null;
}

function findDescendants(root: XmlElement | null | undefined, name: string): XmlElement[] {
  const result: XmlElement[] = [];
  if (!root) return result;
  const walk = (el: XmlElement) => {
    for (const child of getChildElements(el)) {
      if (localNameOf(child) === name) {
        result.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return result;
}

function getAttr(el: XmlElement | null | undefined, name: string): string {
  if (!el || !el.attributes) return '';
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes.item(i);
    if (!attr) continue;
    const attrLocal = attr.localName || (attr.name.includes(':') ? attr.name.split(':')[1] : attr.name);
    if (attrLocal === name) {
      return attr.value ?? '';
    }
  }
  return '';
}

function extractParagraphText(p: XmlElement): string {
  const parts: string[] = [];
  const walk = (el: XmlElement) => {
    for (let i = 0; i < el.childNodes.length; i += 1) {
      const child = el.childNodes.item(i) as XmlElement | null;
      if (!child) continue;
      if (child.nodeType === 1) {
        const name = localNameOf(child);
        if (name === 't') {
          parts.push(child.textContent ?? '');
        } else if (name === 'tab') {
          parts.push('\t');
        } else if (name === 'br' || name === 'cr') {
          parts.push('\n');
        } else {
          walk(child);
        }
      }
    }
  };
  walk(p);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  return `#${trimmed.toLowerCase()}`;
}

function isAccentHexColor(hex: string): boolean {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return false;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  if (luminance > 244 || luminance < 20) return false;
  return chroma >= 18;
}

function isDarkNeutralColor(hex: string): boolean {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return false;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return r <= 90 && g <= 95 && b <= 105 && max - min <= 30;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

interface ParsedStyleInfo {
  color?: string;
  shdFill?: string;
  bottomBorderColor?: string;
  leftBorderColor?: string;
  hasTopBorder?: boolean;
  hasBottomBorder?: boolean;
  hasLeftBorder?: boolean;
  jc?: string;
  fonts: string[];
  fontSizePt?: number;
}

function collectFontsFromRPr(rPr: XmlElement | null | undefined): string[] {
  const rFonts = findFirstChild(rPr, 'rFonts');
  if (!rFonts) return [];
  const names = [
    getAttr(rFonts, 'eastAsia'),
    getAttr(rFonts, 'ascii'),
    getAttr(rFonts, 'hAnsi'),
    getAttr(rFonts, 'cs'),
  ].filter(Boolean);
  return names;
}

function parseStylesXml(stylesXml: string): {
  byId: Map<string, ParsedStyleInfo>;
  defaultFonts: string[];
  defaultFontSizePt?: number;
} {
  const byId = new Map<string, ParsedStyleInfo>();
  const defaultFonts: string[] = [];
  let defaultFontSizePt: number | undefined;

  try {
    const doc = new DOMParser().parseFromString(stylesXml, 'application/xml');
    const root = doc.documentElement;

    const docDefaults = findFirstChild(root, 'docDefaults');
    const rPrDefault = findFirstChild(docDefaults, 'rPrDefault');
    const defaultRPr = findFirstChild(rPrDefault, 'rPr');
    if (defaultRPr) {
      defaultFonts.push(...collectFontsFromRPr(defaultRPr));
      const sz = findFirstChild(defaultRPr, 'sz');
      const szVal = Number.parseInt(getAttr(sz, 'val'), 10);
      if (Number.isFinite(szVal) && szVal > 0) {
        defaultFontSizePt = szVal / 2;
      }
    }

    for (const styleEl of findDescendants(root, 'style')) {
      const styleId = getAttr(styleEl, 'styleId');
      if (!styleId) continue;

      const pPr = findFirstChild(styleEl, 'pPr');
      const rPr = findFirstChild(styleEl, 'rPr');
      const info: ParsedStyleInfo = { fonts: collectFontsFromRPr(rPr) };

      const colorEl = findFirstChild(rPr, 'color');
      const colorVal = getAttr(colorEl, 'val');
      if (colorVal) info.color = colorVal;

      const szEl = findFirstChild(rPr, 'sz');
      const szVal = Number.parseInt(getAttr(szEl, 'val'), 10);
      if (Number.isFinite(szVal) && szVal > 0) info.fontSizePt = szVal / 2;

      const jcEl = findFirstChild(pPr, 'jc');
      const jcVal = getAttr(jcEl, 'val');
      if (jcVal) info.jc = jcVal;

      const shdEl = findFirstChild(pPr, 'shd');
      const shdFill = getAttr(shdEl, 'fill');
      if (shdFill) info.shdFill = shdFill;

      const pBdr = findFirstChild(pPr, 'pBdr');
      if (pBdr) {
        const top = findFirstChild(pBdr, 'top');
        if (top && !/^(none|nil)$/i.test(getAttr(top, 'val') || 'single')) {
          info.hasTopBorder = true;
        }
        const bottom = findFirstChild(pBdr, 'bottom');
        if (bottom && !/^(none|nil)$/i.test(getAttr(bottom, 'val') || 'single')) {
          info.hasBottomBorder = true;
          const bColor = getAttr(bottom, 'color');
          if (bColor) info.bottomBorderColor = bColor;
        }
        const left = findFirstChild(pBdr, 'left');
        if (left && !/^(none|nil)$/i.test(getAttr(left, 'val') || 'single')) {
          info.hasLeftBorder = true;
          const lColor = getAttr(left, 'color');
          if (lColor) info.leftBorderColor = lColor;
        }
      }

      byId.set(styleId, info);
    }
  } catch {
    // Ignore malformed styles.xml; fall back to document.xml attributes.
  }

  return { byId, defaultFonts, defaultFontSizePt };
}

function classifyFontFamily(fontNames: string[]): LayoutFontFamily {
  let serifHits = 0;
  let sansHits = 0;
  for (const name of fontNames) {
    if (SANS_FONT_REGEX.test(name)) {
      sansHits += 1;
    } else if (SERIF_FONT_REGEX.test(name)) {
      serifHits += 1;
    }
  }
  if (serifHits > 0 && serifHits >= sansHits) {
    return 'serif';
  }
  return 'sans';
}

export async function extractLayoutFromDocxBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  rawText: string,
): Promise<ResumeLayoutProfile> {
  const textFallback = extractLayoutFromText(rawText, { format: 'docx', fileName });

  try {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(buffer);
    const docXmlFile = zip.file('word/document.xml');
    if (!docXmlFile) {
      return normalizeLayoutProfile({
        ...textFallback,
        sourceFormat: 'docx',
        sourceFileName: fileName,
        preservedDocxAvailable: true,
        detectedNotes: ['已保留原始 .docx 文件，但未找到 word/document.xml，已回退文本结构分析。'],
      });
    }

    const docXml = await docXmlFile.async('string');
    const stylesXmlFile = zip.file('word/styles.xml');
    const parsedStyles = stylesXmlFile
      ? parseStylesXml(await stylesXmlFile.async('string'))
      : { byId: new Map<string, ParsedStyleInfo>(), defaultFonts: [], defaultFontSizePt: undefined };

    const doc = new DOMParser().parseFromString(docXml, 'application/xml');
    const root = doc.documentElement;
    const paragraphs = findDescendants(root, 'p');

    const discoveredOrder: ResumeSectionId[] = [];
    const sectionTitles: Record<ResumeSectionId, string> = { ...textFallback.sectionTitles };
    const headingParagraphs: XmlElement[] = [];

    const accentVotes = new Map<string, number>();
    const dividerVotes: Record<LayoutDividerStyle, number> = {
      band: 0,
      left_bar: 0,
      underline: 0,
      minimal: 0,
    };
    let bandBorderedVotes = 0;

    const addAccentCandidate = (rawColor: string | undefined, weight = 1) => {
      if (!rawColor) return;
      const hex = normalizeHexColor(rawColor);
      if (hex && isAccentHexColor(hex)) {
        accentVotes.set(hex, (accentVotes.get(hex) ?? 0) + weight);
      }
    };

    const allDocFonts: string[] = [];
    const bodyFontSizes: number[] = [];
    let firstNonEmptyParagraph: XmlElement | null = null;
    let seenFirstSection = false;

    for (const p of paragraphs) {
      const text = extractParagraphText(p);
      const pPr = findFirstChild(p, 'pPr');
      const pStyleId = getAttr(findFirstChild(pPr, 'pStyle'), 'val');
      const styleInfo = pStyleId ? parsedStyles.byId.get(pStyleId) : undefined;

      if (styleInfo?.fonts.length) {
        allDocFonts.push(...styleInfo.fonts);
      }

      const runs = findDescendants(p, 'r');
      for (const run of runs) {
        const rPr = findFirstChild(run, 'rPr');
        allDocFonts.push(...collectFontsFromRPr(rPr));
      }

      if (!text) continue;
      if (!firstNonEmptyParagraph) {
        firstNonEmptyParagraph = p;
      }

      const sectionKey = detectSectionKeyFromHeading(text);
      if (sectionKey) {
        seenFirstSection = true;
        headingParagraphs.push(p);
        if (!discoveredOrder.includes(sectionKey)) {
          discoveredOrder.push(sectionKey);
          const cleanTitle = normalizeHeadingTitle(text);
          if (cleanTitle) {
            sectionTitles[sectionKey] = cleanTitle;
          }
        }

        // Inspect heading shading, borders, and text color
        const shdFill = getAttr(findFirstChild(pPr, 'shd'), 'fill') || styleInfo?.shdFill || '';
        const pBdr = findFirstChild(pPr, 'pBdr');
        const topEl = findFirstChild(pBdr, 'top');
        const bottomEl = findFirstChild(pBdr, 'bottom');
        const leftEl = findFirstChild(pBdr, 'left');

        const hasBand = Boolean(shdFill && !/^(auto|ffffff|none|clear)$/i.test(shdFill));
        const hasTopBorder =
          Boolean(topEl && !/^(none|nil)$/i.test(getAttr(topEl, 'val') || 'single')) ||
          Boolean(styleInfo?.hasTopBorder);
        const hasLeftBar =
          Boolean(leftEl && !/^(none|nil)$/i.test(getAttr(leftEl, 'val') || 'single')) ||
          Boolean(styleInfo?.hasLeftBorder);
        const hasUnderline =
          Boolean(bottomEl && !/^(none|nil)$/i.test(getAttr(bottomEl, 'val') || 'single')) ||
          Boolean(styleInfo?.hasBottomBorder);

        if (hasBand) {
          dividerVotes.band += 1;
          if (hasTopBorder || hasUnderline) {
            bandBorderedVotes += 1;
          }
          addAccentCandidate(shdFill, 3);
        } else if (hasLeftBar) {
          dividerVotes.left_bar += 1;
          addAccentCandidate(getAttr(leftEl, 'color') || styleInfo?.leftBorderColor, 3);
        } else if (hasUnderline) {
          dividerVotes.underline += 1;
          addAccentCandidate(getAttr(bottomEl, 'color') || styleInfo?.bottomBorderColor, 3);
        } else {
          dividerVotes.minimal += 1;
        }

        // Also check heading text run color or style color
        let headingRunColorFound = false;
        for (const run of runs) {
          const rPr = findFirstChild(run, 'rPr');
          const c = getAttr(findFirstChild(rPr, 'color'), 'val');
          if (c) {
            addAccentCandidate(c, 3);
            headingRunColorFound = true;
          }
        }
        if (!headingRunColorFound && styleInfo?.color) {
          addAccentCandidate(styleInfo.color, 3);
        }
      } else {
        // Non-heading paragraph: collect body font sizes and secondary accent color hints (e.g. name title)
        for (const run of runs) {
          const rPr = findFirstChild(run, 'rPr');
          const szVal = Number.parseInt(getAttr(findFirstChild(rPr, 'sz'), 'val'), 10);
          if (Number.isFinite(szVal) && szVal > 0) {
            bodyFontSizes.push(szVal / 2);
          }
          if (!seenFirstSection) {
            const c = getAttr(findFirstChild(rPr, 'color'), 'val');
            addAccentCandidate(c, 1);
          }
        }
        if (runs.length > 0 && bodyFontSizes.length === 0 && styleInfo?.fontSizePt) {
          bodyFontSizes.push(styleInfo.fontSizePt);
        }
      }
    }

    // Header style detection
    let headerStyle: LayoutHeaderStyle = 'left';
    if (firstNonEmptyParagraph) {
      const pPr = findFirstChild(firstNonEmptyParagraph, 'pPr');
      const pStyleId = getAttr(findFirstChild(pPr, 'pStyle'), 'val');
      const jc = getAttr(findFirstChild(pPr, 'jc'), 'val') || parsedStyles.byId.get(pStyleId)?.jc || '';
      if (jc.toLowerCase() === 'center') {
        headerStyle = 'center';
      } else {
        const tabs = findDescendants(findFirstChild(pPr, 'tabs'), 'tab');
        const hasRightTab = tabs.some((tab) => getAttr(tab, 'val').toLowerCase() === 'right');
        // Also check if top paragraph lives in a multi-cell header table row
        let parentNode = firstNonEmptyParagraph.parentNode as XmlElement | null;
        let insideMultiCellHeaderRow = false;
        while (parentNode && parentNode.nodeType === 1) {
          if (localNameOf(parentNode) === 'tr') {
            const cells = getChildElements(parentNode).filter((c) => localNameOf(c) === 'tc');
            if (cells.length >= 2) {
              insideMultiCellHeaderRow = true;
            }
            break;
          }
          parentNode = parentNode.parentNode as XmlElement | null;
        }
        headerStyle = hasRightTab || insideMultiCellHeaderRow ? 'split' : 'left';
      }
    }

    // Two-column table detection
    let columnMode: LayoutColumnMode = 'single';
    let sidebarSections: ResumeSectionId[] = ['skills', 'education', 'extra'];
    const tables = findDescendants(root, 'tbl');
    for (const tbl of tables) {
      const rows = getChildElements(tbl).filter((c) => localNameOf(c) === 'tr');
      for (const tr of rows) {
        const cells = getChildElements(tr).filter((c) => localNameOf(c) === 'tc');
        if (cells.length < 2) continue;

        const leftSections: ResumeSectionId[] = [];
        for (const p of findDescendants(cells[0], 'p')) {
          const sec = detectSectionKeyFromHeading(extractParagraphText(p));
          if (sec && !leftSections.includes(sec)) leftSections.push(sec);
        }
        const rightSections: ResumeSectionId[] = [];
        for (const cell of cells.slice(1)) {
          for (const p of findDescendants(cell, 'p')) {
            const sec = detectSectionKeyFromHeading(extractParagraphText(p));
            if (sec && !rightSections.includes(sec)) rightSections.push(sec);
          }
        }

        const leftHasSidebarSection = leftSections.some((s) =>
          ['skills', 'education', 'extra', 'summary'].includes(s),
        );
        const rightHasMainSection = rightSections.some((s) => ['work', 'projects'].includes(s));

        if (leftHasSidebarSection && rightHasMainSection) {
          columnMode = 'two_column';
          sidebarSections = leftSections;
          break;
        }
      }
      if (columnMode === 'two_column') break;
    }

    // Resolve divider style
    let dividerStyle: LayoutDividerStyle = 'minimal';
    if (headingParagraphs.length > 0) {
      let bestDivider: LayoutDividerStyle = 'minimal';
      let bestVotes = 0;
      for (const candidate of ['band', 'left_bar', 'underline', 'minimal'] as LayoutDividerStyle[]) {
        if (dividerVotes[candidate] > bestVotes) {
          bestVotes = dividerVotes[candidate];
          bestDivider = candidate;
        }
      }
      dividerStyle = bestDivider;
    }

    // Resolve accent color
    let accentColor = '#171717';
    let bestAccentScore = 0;
    for (const [hex, score] of accentVotes.entries()) {
      if (score > bestAccentScore) {
        bestAccentScore = score;
        accentColor = hex;
      }
    }

    // Resolve font family (prefer document runs, fall back to styles.xml defaults)
    const combinedFonts = [...allDocFonts, ...parsedStyles.defaultFonts];
    const fontFamily = classifyFontFamily(combinedFonts);

    // Resolve density from median body font size
    const effectiveSizes =
      bodyFontSizes.length > 0
        ? bodyFontSizes
        : parsedStyles.defaultFontSizePt
          ? [parsedStyles.defaultFontSizePt]
          : [];
    const medianPt = median(effectiveSizes);
    const density: LayoutDensity =
      medianPt === null ? 'standard' : medianPt < 9.5 ? 'compact' : medianPt > 11.5 ? 'spacious' : 'standard';

    const finalOrder = discoveredOrder.length > 0 ? discoveredOrder : textFallback.sectionOrder;
    const bandBordered = dividerStyle === 'band' && bandBorderedVotes > 0;
    const headerHasDivider = dividerStyle !== 'band';
    const showTargetSection = discoveredOrder.includes('target') || textFallback.showTargetSection;

    const notes: string[] = [
      '已保留原始 Word (.docx) 文件，支持原地 XML 补丁导出（保留原字体、表格、边距与配图）',
      `版式识别：${columnMode === 'two_column' ? '双栏表格布局' : '单栏布局'} · ${
        headerStyle === 'center' ? '居中页眉' : headerStyle === 'split' ? '左右分栏页眉' : '左对齐页眉'
      } · ${fontFamily === 'serif' ? '衬线/宋体风格' : '无衬线现代风格'}`,
    ];
    if (dividerStyle === 'band') {
      notes.push(bandBordered ? '标题样式：实心色块背景（含上下黑边）' : '标题样式：实心色块背景');
    }
    if (accentColor !== '#171717') {
      notes.push(`已提取原简历主题色：${accentColor}`);
    }
    if (discoveredOrder.length > 0) {
      notes.push(`模块顺序：${discoveredOrder.map((id) => sectionTitles[id]).join(' → ')}`);
    }

    return normalizeLayoutProfile({
      ...textFallback,
      sourceFormat: 'docx',
      sourceFileName: fileName,
      sectionOrder: finalOrder,
      sectionTitles,
      columnMode,
      sidebarSections,
      headerStyle,
      headerHasDivider,
      dividerStyle,
      bandBordered,
      accentColor,
      fontFamily,
      density,
      showTargetSection,
      skillsDisplayStyle: textFallback.skillsDisplayStyle,
      entryRowStyle: textFallback.entryRowStyle,
      projectStyle: textFallback.projectStyle,
      preservedDocxAvailable: true,
      preservedPdfAvailable: false,
      detectedNotes: notes,
    });
  } catch {
    return normalizeLayoutProfile({
      ...textFallback,
      sourceFormat: 'docx',
      sourceFileName: fileName,
      preservedDocxAvailable: true,
      preservedPdfAvailable: false,
      detectedNotes: [
        '已保留原始 Word (.docx) 文件，但解析内部样式 XML 时出现异常，已回退至文本结构识别。',
      ],
    });
  }
}

// --- PDF layout extraction ---

interface PositionedPdfItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontName: string;
}

function rgbArrayToHex(args: unknown): string | null {
  if (typeof args === 'string') {
    return normalizeHexColor(args);
  }
  if (Array.isArray(args) || args instanceof Uint8ClampedArray || args instanceof Uint8Array) {
    if (args.length === 1 && typeof args[0] === 'string') {
      return normalizeHexColor(args[0]);
    }
    if (args.length >= 3) {
      const nums = [Number(args[0]), Number(args[1]), Number(args[2])];
      if (nums.every((n) => Number.isFinite(n))) {
        const isUnitRange = nums.every((n) => n >= 0 && n <= 1);
        const scaled = isUnitRange
          ? nums.map((n) => Math.round(n * 255))
          : nums.map((n) => Math.max(0, Math.min(255, Math.round(n))));
        return `#${scaled.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      }
    }
  }
  return null;
}

function grayArgToHex(args: unknown): string | null {
  if (Array.isArray(args) || args instanceof Float32Array || args instanceof Uint8Array) {
    if (args.length >= 1) {
      const n = Number(args[0]);
      if (Number.isFinite(n)) {
        const v = n >= 0 && n <= 1 ? Math.round(n * 255) : Math.max(0, Math.min(255, Math.round(n)));
        const h = v.toString(16).padStart(2, '0');
        return `#${h}${h}${h}`;
      }
    }
  }
  return null;
}

function isArrayLikeNumbers(val: unknown): val is ArrayLike<number> {
  return (
    Array.isArray(val) ||
    val instanceof Float32Array ||
    val instanceof Float64Array ||
    val instanceof Int32Array
  );
}

function extractBoundsFromConstructPath(args: unknown): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  if (!Array.isArray(args)) return null;
  const minMax = args[2];
  if (isArrayLikeNumbers(minMax) && minMax.length >= 4) {
    const minX = Number(minMax[0]);
    const minY = Number(minMax[1]);
    const maxX = Number(minMax[2]);
    const maxY = Number(minMax[3]);
    if ([minX, minY, maxX, maxY].every(Number.isFinite)) {
      return {
        minX: Math.min(minX, maxX),
        minY: Math.min(minY, maxY),
        maxX: Math.max(minX, maxX),
        maxY: Math.max(minY, maxY),
      };
    }
  }

  // Fallback: inspect coords array if minMax is omitted
  const coords = args[1];
  const rawCoords =
    Array.isArray(coords) && coords.length > 0 && isArrayLikeNumbers(coords[0]) ? coords[0] : coords;
  if (isArrayLikeNumbers(rawCoords) && rawCoords.length >= 4) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i + 1 < rawCoords.length; i += 2) {
      const x = Number(rawCoords[i]);
      const y = Number(rawCoords[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      return { minX, minY, maxX, maxY };
    }
  }

  return null;
}

function pickMostFrequentHex(counts: Map<string, number>): { hex: string | null; total: number } {
  let bestHex: string | null = null;
  let bestCount = 0;
  let total = 0;
  for (const [hex, count] of counts.entries()) {
    total += count;
    if (count > bestCount) {
      bestCount = count;
      bestHex = hex;
    }
  }
  return { hex: bestHex, total };
}

function groupPdfItemsIntoLines(items: PositionedPdfItem[]): string[] {
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });
  const lines: string[] = [];
  let current = '';
  let lastY: number | null = null;
  for (const item of sorted) {
    if (lastY !== null && Math.abs(item.y - lastY) > 4) {
      if (current.trim()) lines.push(current.trim());
      current = item.str;
    } else {
      current += item.str;
    }
    lastY = item.y;
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}

export async function extractLayoutFromPdfDocument(
  pdf: PdfDocumentLike,
  fileName: string,
  rawText: string,
): Promise<ResumeLayoutProfile> {
  const textProfile = extractLayoutFromText(rawText, { format: 'pdf', fileName });

  let columnMode: LayoutColumnMode = 'single';
  let sidebarSections: ResumeSectionId[] = ['skills', 'education', 'extra'];
  let headerStyle: LayoutHeaderStyle = 'split';
  let headerHasDivider = true;
  let fontFamily: LayoutFontFamily = 'sans';
  let density: LayoutDensity = 'standard';
  let accentColor = '#171717';
  let dividerStyle: LayoutDividerStyle = 'underline';
  let bandBordered = false;
  const discoveredOrder: ResumeSectionId[] = [...textProfile.sectionOrder];
  const sectionTitles: Record<ResumeSectionId, string> = { ...textProfile.sectionTitles };

  try {
    if (pdf.numPages >= 1) {
      const page1 = await pdf.getPage(1);
      const viewport = page1.getViewport({ scale: 1 });
      const pageWidth = viewport.width || 595;
      const pageHeight = viewport.height || 842;

      const textContent = await page1.getTextContent();
      const positioned: PositionedPdfItem[] = [];

      for (const rawItem of textContent.items) {
        const item = rawItem as PdfTextItemLike;
        if (typeof item.str !== 'string' || !item.str.trim()) continue;
        const t = Array.isArray(item.transform) ? item.transform : [10, 0, 0, 10, 0, 0];
        const x = Number(t[4]) || 0;
        const y = Number(t[5]) || 0;
        const height =
          typeof item.height === 'number' && item.height > 0
            ? item.height
            : Math.hypot(Number(t[0]) || 0, Number(t[1]) || 0) || Math.abs(Number(t[3]) || 10);
        const width = typeof item.width === 'number' && item.width >= 0 ? item.width : item.str.length * height * 0.5;
        positioned.push({
          str: item.str,
          x,
          y,
          width,
          height,
          fontName: typeof item.fontName === 'string' ? item.fontName : '',
        });
      }

      // 1. Font family from textContent.styles
      const styleFontNames: string[] = [];
      if (textContent.styles) {
        for (const [key, styleObj] of Object.entries(textContent.styles)) {
          if (styleObj?.fontFamily) styleFontNames.push(styleObj.fontFamily);
          if (key) styleFontNames.push(key);
        }
      }
      fontFamily = classifyFontFamily(styleFontNames);

      // 2. Density from median item height
      const heights = positioned.map((p) => p.height).filter((h) => h > 4 && h < 40);
      const medianH = median(heights);
      if (medianH !== null) {
        density = medianH < 9.2 ? 'compact' : medianH > 11.2 ? 'spacious' : 'standard';
      }

      // 3. Header style from top 16% band (PDF y=0 is bottom, so top 16% is y >= 0.84 * pageHeight)
      const headerBandThreshold = pageHeight * 0.84;
      const headerItems = positioned.filter((p) => p.y >= headerBandThreshold);
      if (headerItems.length > 0) {
        const maxHeaderY = Math.max(...headerItems.map((it) => it.y));
        const topNameCandidates = headerItems.filter((it) => it.y >= maxHeaderY - 24);
        let largest = topNameCandidates[0] ?? headerItems[0];
        for (const item of topNameCandidates) {
          if (item.height > largest.height + 0.5) {
            largest = item;
          }
        }
        const centerX = largest.x + largest.width / 2;
        if (Math.abs(centerX - pageWidth / 2) < pageWidth * 0.12) {
          headerStyle = 'center';
        } else {
          const hasRightSideContact = headerItems.some(
            (item) => item !== largest && item.x > pageWidth * 0.55,
          );
          headerStyle = hasRightSideContact ? 'split' : 'left';
        }
      }

      // 4. Two-column detection across vertical gutter 0.26..0.42 * pageWidth
      const bodyItems = positioned.filter((p) => p.y < headerBandThreshold);
      if (bodyItems.length >= 8) {
        const tolerance = pageWidth * 0.015;
        let bestGutter: number | null = null;
        let bestScore = -1;

        for (let ratio = 0.26; ratio <= 0.421; ratio += 0.02) {
          const gutterX = pageWidth * ratio;
          const left = bodyItems.filter((it) => it.x + it.width <= gutterX + tolerance);
          const right = bodyItems.filter((it) => it.x >= gutterX - tolerance);
          const crossing = bodyItems.filter(
            (it) => it.x < gutterX - tolerance && it.x + it.width > gutterX + tolerance,
          );

          if (left.length < 3 || right.length < 4) continue;
          if (crossing.length > Math.max(2, Math.floor(bodyItems.length * 0.08))) continue;

          const leftMinY = Math.min(...left.map((it) => it.y));
          const leftMaxY = Math.max(...left.map((it) => it.y));
          const rightMinY = Math.min(...right.map((it) => it.y));
          const rightMaxY = Math.max(...right.map((it) => it.y));
          const overlapY = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);

          if (overlapY > pageHeight * 0.18) {
            const score = overlapY - crossing.length * 40;
            if (score > bestScore) {
              bestScore = score;
              bestGutter = gutterX;
            }
          }
        }

        if (bestGutter !== null) {
          columnMode = 'two_column';
          const leftItems = bodyItems.filter((it) => it.x + it.width <= bestGutter + tolerance);
          const leftLines = groupPdfItemsIntoLines(leftItems);
          const detectedLeftSections: ResumeSectionId[] = [];
          for (const line of leftLines) {
            const sec = detectSectionKeyFromHeading(line);
            if (sec && !detectedLeftSections.includes(sec)) {
              detectedLeftSections.push(sec);
            }
          }
          if (detectedLeftSections.length > 0) {
            sidebarSections = detectedLeftSections;
          }
        }
      }

      // 5. Accent color & divider style from page.getOperatorList() (safely wrapped)
      if (typeof page1.getOperatorList === 'function') {
        try {
          let saveOp = 10;
          let restoreOp = 11;
          let rectangleOp = 19;
          let strokeOp = 20;
          let closeStrokeOp = 21;
          let fillOp = 22;
          let eoFillOp = 23;
          let fillStrokeOp = 24;
          let eoFillStrokeOp = 25;
          let closeFillStrokeOp = 26;
          let closeEoFillStrokeOp = 27;
          let endPathOp = 28;
          let clipOp = 29;
          let eoClipOp = 30;
          let strokeGrayOp = 56;
          let fillGrayOp = 57;
          let strokeRgbOp = 58;
          let fillRgbOp = 59;
          let constructPathOp = 91;

          if (typeof DOMMatrix !== 'undefined') {
            try {
              const pdfjs = await import('pdfjs-dist');
              if (pdfjs?.OPS) {
                saveOp = pdfjs.OPS.save;
                restoreOp = pdfjs.OPS.restore;
                rectangleOp = pdfjs.OPS.rectangle;
                strokeOp = pdfjs.OPS.stroke;
                closeStrokeOp = pdfjs.OPS.closeStroke;
                fillOp = pdfjs.OPS.fill;
                eoFillOp = pdfjs.OPS.eoFill;
                fillStrokeOp = pdfjs.OPS.fillStroke;
                eoFillStrokeOp = pdfjs.OPS.eoFillStroke;
                closeFillStrokeOp = pdfjs.OPS.closeFillStroke;
                closeEoFillStrokeOp = pdfjs.OPS.closeEOFillStroke;
                endPathOp = pdfjs.OPS.endPath;
                clipOp = pdfjs.OPS.clip;
                eoClipOp = pdfjs.OPS.eoClip;
                strokeGrayOp = pdfjs.OPS.setStrokeGray;
                fillGrayOp = pdfjs.OPS.setFillGray;
                strokeRgbOp = pdfjs.OPS.setStrokeRGBColor;
                fillRgbOp = pdfjs.OPS.setFillRGBColor;
                constructPathOp = pdfjs.OPS.constructPath;
              }
            } catch {
              // Keep standard OPS constants if dynamic import fails.
            }
          }

          const fillPaintOps = new Set([
            fillOp,
            eoFillOp,
            fillStrokeOp,
            eoFillStrokeOp,
            closeFillStrokeOp,
            closeEoFillStrokeOp,
          ]);
          const strokePaintOps = new Set([
            strokeOp,
            closeStrokeOp,
            fillStrokeOp,
            eoFillStrokeOp,
            closeFillStrokeOp,
            closeEoFillStrokeOp,
          ]);
          const clipOrNoopOps = new Set([clipOp, eoClipOp, endPathOp]);

          const opList = await page1.getOperatorList();
          const fillCounts = new Map<string, number>();
          const strokeCounts = new Map<string, number>();
          const bandFillCounts = new Map<string, number>();
          const leftBarCounts = new Map<string, number>();
          const underlineCounts = new Map<string, number>();
          let wideBandCount = 0;
          let darkHorizontalLineCount = 0;

          let currentFill = '#000000';
          let currentStroke = '#000000';
          const stateStack: Array<{ fill: string; stroke: string }> = [];

          const classifyDrawnRect = (
            width: number,
            height: number,
            isFill: boolean,
            isStroke: boolean,
          ) => {
            if (width >= pageWidth * 0.92 && height >= pageHeight * 0.92) return;

            // Wide colored filled section band (e.g. Word shaded heading bar)
            if (
              isFill &&
              isAccentHexColor(currentFill) &&
              width >= pageWidth * 0.45 &&
              height >= 10 &&
              height <= 42
            ) {
              wideBandCount += 1;
              bandFillCounts.set(currentFill, (bandFillCounts.get(currentFill) ?? 0) + 1);
              return;
            }

            // Wide dark horizontal line (band border or rule)
            if (
              width >= pageWidth * 0.45 &&
              height <= 2.5 &&
              ((isStroke && isDarkNeutralColor(currentStroke)) ||
                (isFill && isDarkNeutralColor(currentFill)))
            ) {
              darkHorizontalLineCount += 1;
              return;
            }

            // Narrow vertical accent bar (left_bar heading style)
            if (
              isFill &&
              isAccentHexColor(currentFill) &&
              width >= 1 &&
              width <= 8 &&
              height >= 10 &&
              height <= 42
            ) {
              leftBarCounts.set(currentFill, (leftBarCounts.get(currentFill) ?? 0) + 1);
              return;
            }

            // Wide colored horizontal underline
            if (width >= pageWidth * 0.35 && height <= 3) {
              if (isStroke && isAccentHexColor(currentStroke)) {
                underlineCounts.set(currentStroke, (underlineCounts.get(currentStroke) ?? 0) + 1);
              } else if (isFill && isAccentHexColor(currentFill)) {
                underlineCounts.set(currentFill, (underlineCounts.get(currentFill) ?? 0) + 1);
              }
            }
          };

          for (let i = 0; i < opList.fnArray.length; i += 1) {
            const fn = opList.fnArray[i];
            const args = opList.argsArray[i];

            if (fn === saveOp) {
              stateStack.push({ fill: currentFill, stroke: currentStroke });
              continue;
            }
            if (fn === restoreOp) {
              const prev = stateStack.pop();
              if (prev) {
                currentFill = prev.fill;
                currentStroke = prev.stroke;
              }
              continue;
            }

            if (fn === fillRgbOp) {
              const hex = rgbArrayToHex(args);
              if (hex) {
                currentFill = hex;
                if (isAccentHexColor(hex)) {
                  fillCounts.set(hex, (fillCounts.get(hex) ?? 0) + 1);
                }
              }
              continue;
            }
            if (fn === strokeRgbOp) {
              const hex = rgbArrayToHex(args);
              if (hex) {
                currentStroke = hex;
                if (isAccentHexColor(hex)) {
                  strokeCounts.set(hex, (strokeCounts.get(hex) ?? 0) + 1);
                }
              }
              continue;
            }
            if (fn === fillGrayOp) {
              const hex = grayArgToHex(args);
              if (hex) currentFill = hex;
              continue;
            }
            if (fn === strokeGrayOp) {
              const hex = grayArgToHex(args);
              if (hex) currentStroke = hex;
              continue;
            }

            if (fn === constructPathOp) {
              const nextFn = opList.fnArray[i + 1];
              const firstArg = Array.isArray(args) ? args[0] : undefined;
              // pdfjs-dist v5 encodes paintOp directly in args[0]; legacy pdfjs puts an ops array in args[0] and paints in nextFn
              const paintOp = typeof firstArg === 'number' ? firstArg : nextFn;
              if (
                paintOp === undefined ||
                clipOrNoopOps.has(paintOp) ||
                (typeof firstArg !== 'number' && clipOrNoopOps.has(nextFn))
              ) {
                continue;
              }
              const bounds = extractBoundsFromConstructPath(args);
              if (!bounds) continue;
              const width = bounds.maxX - bounds.minX;
              const height = bounds.maxY - bounds.minY;
              classifyDrawnRect(
                width,
                height,
                fillPaintOps.has(paintOp),
                strokePaintOps.has(paintOp),
              );
              continue;
            }

            if (fn === rectangleOp && Array.isArray(args) && args.length >= 4) {
              const nextFn = opList.fnArray[i + 1];
              if (clipOrNoopOps.has(nextFn)) continue;
              const width = Math.abs(Number(args[2]) || 0);
              const height = Math.abs(Number(args[3]) || 0);
              classifyDrawnRect(
                width,
                height,
                fillPaintOps.has(nextFn),
                strokePaintOps.has(nextFn),
              );
            }
          }

          if (wideBandCount >= 2) {
            const topBand = pickMostFrequentHex(bandFillCounts);
            dividerStyle = 'band';
            accentColor = topBand.hex ?? '#171717';
            bandBordered = darkHorizontalLineCount >= 2;
            headerHasDivider = false;
          } else {
            const topLeftBar = pickMostFrequentHex(leftBarCounts);
            const topUnderline = pickMostFrequentHex(underlineCounts);
            if (topLeftBar.total >= 2 && topLeftBar.hex) {
              dividerStyle = 'left_bar';
              accentColor = topLeftBar.hex;
              bandBordered = false;
              headerHasDivider = true;
            } else if (topUnderline.total >= 2 && topUnderline.hex) {
              dividerStyle = 'underline';
              accentColor = topUnderline.hex;
              bandBordered = false;
              headerHasDivider = true;
            } else {
              const combinedCounts = new Map<string, number>();
              for (const [hex, count] of fillCounts.entries()) {
                combinedCounts.set(hex, (combinedCounts.get(hex) ?? 0) + count);
              }
              for (const [hex, count] of strokeCounts.entries()) {
                combinedCounts.set(hex, (combinedCounts.get(hex) ?? 0) + count);
              }

              const dominant = pickMostFrequentHex(combinedCounts);
              const bestHex = dominant.hex ?? '#171717';
              accentColor = bestHex;

              const totalAccentFill = fillCounts.get(bestHex) ?? 0;
              const totalAccentStroke = strokeCounts.get(bestHex) ?? 0;
              if (bestHex !== '#171717') {
                dividerStyle = totalAccentStroke >= totalAccentFill ? 'underline' : 'left_bar';
              } else {
                dividerStyle = 'minimal';
              }
              bandBordered = false;
              headerHasDivider = true;
            }
          }
        } catch {
          // Malformed operator list: safely keep fallback accentColor/dividerStyle.
        }
      }

      // 6. Scan remaining pages for any sections missing from textProfile
      if (pdf.numPages > 1) {
        const extraFound: ResumeSectionId[] = [];
        for (let p = 2; p <= pdf.numPages; p += 1) {
          try {
            const page = await pdf.getPage(p);
            const tc = await page.getTextContent();
            const items: PositionedPdfItem[] = [];
            for (const rawItem of tc.items) {
              const item = rawItem as PdfTextItemLike;
              if (typeof item.str !== 'string' || !item.str.trim()) continue;
              const t = Array.isArray(item.transform) ? item.transform : [10, 0, 0, 10, 0, 0];
              items.push({
                str: item.str,
                x: Number(t[4]) || 0,
                y: Number(t[5]) || 0,
                width: Number(item.width) || 0,
                height: Number(item.height) || 10,
                fontName: typeof item.fontName === 'string' ? item.fontName : '',
              });
            }
            for (const line of groupPdfItemsIntoLines(items)) {
              const sec = detectSectionKeyFromHeading(line);
              if (sec && !extraFound.includes(sec)) {
                extraFound.push(sec);
                if (!sectionTitles[sec]) {
                  sectionTitles[sec] = normalizeHeadingTitle(line);
                }
              }
            }
          } catch {
            // Skip unreadable subsequent page.
          }
        }
        for (const sec of extraFound) {
          if (!discoveredOrder.includes(sec)) {
            discoveredOrder.push(sec);
          }
        }
      }
    }
  } catch {
    // Keep text-based fallback if PDF inspection throws.
  }

  const showTargetSection = discoveredOrder.includes('target') || textProfile.showTargetSection;

  const notes: string[] = [
    '已保留原始 PDF 文件参考，并提取版面结构用于同款排版打印与导出',
    `版式识别：${columnMode === 'two_column' ? '双栏布局' : '单栏布局'} · ${
      headerStyle === 'center' ? '居中页眉' : headerStyle === 'split' ? '左右分栏页眉' : '左对齐页眉'
    } · ${fontFamily === 'serif' ? '衬线风格' : '无衬线风格'} · ${
      density === 'compact' ? '紧凑排版' : density === 'spacious' ? '舒朗排版' : '标准间距'
    }`,
  ];
  if (dividerStyle === 'band') {
    notes.push(
      bandBordered
        ? `标题栏：实心色块背景（${accentColor}，含上下黑边）`
        : `标题栏：实心色块背景（${accentColor}）`,
    );
  } else if (accentColor !== '#171717') {
    notes.push(`已提取 PDF 主题色：${accentColor}`);
  }
  if (textProfile.detectedNotes.length > 0) {
    notes.push(...textProfile.detectedNotes);
  }

  return normalizeLayoutProfile({
    ...textProfile,
    sourceFormat: 'pdf',
    sourceFileName: fileName,
    sectionOrder: discoveredOrder,
    sectionTitles,
    columnMode,
    sidebarSections,
    headerStyle,
    headerHasDivider,
    dividerStyle,
    bandBordered,
    accentColor,
    fontFamily,
    density,
    showTargetSection,
    skillsDisplayStyle: textProfile.skillsDisplayStyle,
    entryRowStyle: textProfile.entryRowStyle,
    projectStyle: textProfile.projectStyle,
    preservedDocxAvailable: false,
    preservedPdfAvailable: true,
    detectedNotes: notes,
  });
}
