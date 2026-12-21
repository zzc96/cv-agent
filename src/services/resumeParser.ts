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
  type PdfPageLike,
  type PdfTextItemLike,
} from './layoutExtractor';
import { cleanProjectHeader } from '../domain/resumeContent';
import type { StoredSourceFile } from './sourceFileStore';

type SectionKey =
  | 'header'
  | 'target'
  | 'summary'
  | 'skills'
  | 'education'
  | 'work'
  | 'projects'
  | 'extra';

const DATE_RANGE_REGEX =
  /(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?\s*(?:[-–—~～至到]+\s*(?:(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?|至今|现在|present|now))|(?:19|20)\d{2}\s*[-–—~～至到]\s*(?:(?:19|20)\d{2}|至今|现在|present|now)/i;

const BULLET_PREFIX_REGEX = /^(?:[-•*·▪●○◆▸►\uf06c\uf0b7\uf0a7\uf075\uf0d8]|\(\d+\)|（\d+）)\s*/;

const DETAIL_LABEL_REGEX =
  /^(?:项目描述|项目背景|背景|业务背景|技术内容|核心职责|职责|主要工作|架构|技术架构|技术方案|方案|项目难点|核心难点|难点|挑战|优化|项目效果|量化成果|成果|效果|业绩|收益|技术栈|使用技术|关键词|结果|产出|数据来源|特征工程|建模|上线)\s*[：:]/;

const SENTENCE_SKILL_PREFIX_REGEX = /^(?:熟练|熟悉|精通|了解|掌握|具备|能够|深入|擅长|拥有)/;

export function cleanPdfLineBullets(text: string): string {
  // Normalize Kangxi radicals (e.g. ⾼ -> 高, ⼯ -> 工, ⾄ -> 至) without altering fullwidth punctuation.
  const normalizedRadicals = text.replace(/[\u2F00-\u2FDF]/g, (ch) => ch.normalize('NFKC'));
  let line = normalizedRadicals;

  if (/^\s*[\uf06c\uf0b7]\s*/.test(line)) {
    line = `- ${line.replace(/^\s*[\uf06c\uf0b7]\s*/, '')}`;
  } else if (/^\s*\uf0a7\s*/.test(line)) {
    line = `  ▪ ${line.replace(/^\s*\uf0a7\s*/, '')}`;
  } else if (/^\s*[\uf075\uf0d8]\s*/.test(line)) {
    line = `    ◆ ${line.replace(/^\s*[\uf075\uf0d8]\s*/, '')}`;
  }

  return line
    .replace(/[\uf06c\uf0b7]/g, '●')
    .replace(/\uf0a7/g, '▪')
    .replace(/[\uf075\uf0d8]/g, '◆')
    .trimEnd();
}

interface PdfWhiteoutBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface PdfStreamTextItem {
  streamIndex: number;
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isWhitespace: boolean;
}

function pdfColorArgsToHex(args: unknown): string | null {
  if (typeof args === 'string') {
    const cleaned = args.trim().replace(/^#/, '');
    return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned.toLowerCase()}` : null;
  }
  if (Array.isArray(args) || args instanceof Uint8ClampedArray || args instanceof Uint8Array) {
    if (args.length === 1 && typeof args[0] === 'string') {
      return pdfColorArgsToHex(args[0]);
    }
    if (args.length >= 3) {
      const nums = [Number(args[0]), Number(args[1]), Number(args[2])];
      if (nums.every(Number.isFinite)) {
        const isUnit = nums.every((n) => n >= 0 && n <= 1);
        const scaled = isUnit
          ? nums.map((n) => Math.round(n * 255))
          : nums.map((n) => Math.max(0, Math.min(255, Math.round(n))));
        return `#${scaled.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      }
    }
  }
  return null;
}

function pdfGrayArgsToHex(args: unknown): string | null {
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

function isNumericArrayLike(val: unknown): val is ArrayLike<number> {
  return (
    Array.isArray(val) ||
    val instanceof Float32Array ||
    val instanceof Float64Array ||
    val instanceof Int32Array
  );
}

async function extractWhiteoutBoxesFromPage(
  page: PdfPageLike,
  pageWidth: number,
  pageHeight: number,
): Promise<PdfWhiteoutBox[]> {
  if (typeof page.getOperatorList !== 'function') return [];
  const boxes: PdfWhiteoutBox[] = [];
  try {
    const SAVE_OP = 10;
    const RESTORE_OP = 11;
    const RECT_OP = 19;
    const FILL_OPS = new Set([22, 23, 24, 25, 26, 27]);
    const CLIP_OPS = new Set([28, 29, 30]);
    const FILL_GRAY_OP = 57;
    const FILL_RGB_OP = 59;
    const CONSTRUCT_PATH_OP = 91;

    const opList = await page.getOperatorList();
    let currentFill = '#000000';
    const stack: string[] = [];

    const maybeRecordBox = (minX: number, minY: number, maxX: number, maxY: number) => {
      if (currentFill !== '#ffffff') return;
      const width = maxX - minX;
      const height = maxY - minY;
      if (width >= pageWidth * 0.92 && height >= pageHeight * 0.92) return;
      if (width >= 24 && height >= 8 && height <= 60) {
        boxes.push({ minX, minY, maxX, maxY });
      }
    };

    for (let i = 0; i < opList.fnArray.length; i += 1) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];
      if (fn === SAVE_OP) {
        stack.push(currentFill);
        continue;
      }
      if (fn === RESTORE_OP) {
        const prev = stack.pop();
        if (prev) currentFill = prev;
        continue;
      }
      if (fn === FILL_RGB_OP) {
        const hex = pdfColorArgsToHex(args);
        if (hex) currentFill = hex;
        continue;
      }
      if (fn === FILL_GRAY_OP) {
        const hex = pdfGrayArgsToHex(args);
        if (hex) currentFill = hex;
        continue;
      }
      if (fn === CONSTRUCT_PATH_OP && Array.isArray(args)) {
        const nextFn = opList.fnArray[i + 1];
        const firstArg = args[0];
        const paintOp = typeof firstArg === 'number' ? firstArg : nextFn;
        if (
          paintOp === undefined ||
          CLIP_OPS.has(paintOp) ||
          !FILL_OPS.has(paintOp)
        ) {
          continue;
        }
        const minMax = args[2];
        if (isNumericArrayLike(minMax) && minMax.length >= 4) {
          const x1 = Number(minMax[0]);
          const y1 = Number(minMax[1]);
          const x2 = Number(minMax[2]);
          const y2 = Number(minMax[3]);
          if ([x1, y1, x2, y2].every(Number.isFinite)) {
            maybeRecordBox(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
          }
        }
        continue;
      }
      if (fn === RECT_OP && Array.isArray(args) && args.length >= 4) {
        const nextFn = opList.fnArray[i + 1];
        if (!FILL_OPS.has(nextFn) || CLIP_OPS.has(nextFn)) continue;
        const x = Number(args[0]);
        const y = Number(args[1]);
        const w = Number(args[2]);
        const h = Number(args[3]);
        if ([x, y, w, h].every(Number.isFinite)) {
          maybeRecordBox(Math.min(x, x + w), Math.min(y, y + h), Math.max(x, x + w), Math.max(y, y + h));
        }
      }
    }
  } catch {
    // Ignore malformed operator lists.
  }
  return boxes;
}

function isItemInsideWhiteoutBox(item: PdfStreamTextItem, box: PdfWhiteoutBox): boolean {
  const cx = item.x + item.width / 2;
  const cy = item.y + item.height * 0.35;
  return (
    cx >= box.minX - 2 &&
    cx <= box.maxX + 2 &&
    cy >= box.minY &&
    cy <= box.maxY
  );
}

function computeHorizontalCoverageRatio(
  targetStart: number,
  targetEnd: number,
  intervals: Array<[number, number]>,
): number {
  const targetWidth = targetEnd - targetStart;
  if (targetWidth <= 0 || intervals.length === 0) return 0;

  const clipped: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    const start = Math.max(targetStart, s);
    const end = Math.min(targetEnd, e);
    if (end > start) {
      clipped.push([start, end]);
    }
  }
  if (clipped.length === 0) return 0;

  clipped.sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let curStart = clipped[0][0];
  let curEnd = clipped[0][1];
  for (let i = 1; i < clipped.length; i += 1) {
    const [s, e] = clipped[i];
    if (s <= curEnd) {
      curEnd = Math.max(curEnd, e);
    } else {
      covered += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  covered += curEnd - curStart;
  return covered / targetWidth;
}

export async function extractPdfPageLines(page: PdfPageLike): Promise<string[]> {
  const viewport = page.getViewport({ scale: 1 });
  const pageWidth = viewport.width || 595;
  const pageHeight = viewport.height || 842;

  const [textContent, whiteoutBoxes] = await Promise.all([
    page.getTextContent(),
    extractWhiteoutBoxesFromPage(page, pageWidth, pageHeight),
  ]);

  const rawItems: PdfStreamTextItem[] = [];
  const paragraphMarkerYs: number[] = [];

  for (let i = 0; i < textContent.items.length; i += 1) {
    const item = textContent.items[i] as PdfTextItemLike;
    if (typeof item.str !== 'string') continue;
    const t = Array.isArray(item.transform) ? item.transform : [10, 0, 0, 10, 0, 0];
    const x = Number(t[4]) || 0;
    const y = Number(t[5]) || 0;

    if (item.str.length === 0) {
      paragraphMarkerYs.push(y);
      continue;
    }

    const height =
      typeof item.height === 'number' && item.height > 0
        ? item.height
        : Math.hypot(Number(t[0]) || 0, Number(t[1]) || 0) || Math.abs(Number(t[3]) || 10);
    const width =
      typeof item.width === 'number' && item.width >= 0
        ? item.width
        : item.str.length * height * 0.5;

    rawItems.push({
      streamIndex: i,
      str: item.str,
      x,
      y,
      width,
      height,
      isWhitespace: item.str.trim().length === 0,
    });
  }

  // Filter out earlier text runs covered by later stamped text (e.g. PDF whiteout edits).
  const nonWsItems = rawItems.filter((it) => !it.isWhitespace);
  const droppedStreamIndices = new Set<number>();

  // 1. Whiteout-box pass: if a whiteout box contains multiple distinct stream runs
  // (separated by other items or a left-edge reset / baseline shift), drop earlier runs and keep only the latest run.
  for (const box of whiteoutBoxes) {
    const inBox = nonWsItems.filter((it) => isItemInsideWhiteoutBox(it, box));
    if (inBox.length < 2) continue;

    const runs: PdfStreamTextItem[][] = [[inBox[0]]];
    for (let k = 1; k < inBox.length; k += 1) {
      const prev = inBox[k - 1];
      const curr = inBox[k];
      const streamGap = curr.streamIndex - prev.streamIndex > 4;
      const wrappedBackLeft = curr.x + 2 < prev.x;
      if (streamGap || wrappedBackLeft) {
        runs.push([curr]);
      } else {
        runs[runs.length - 1].push(curr);
      }
    }

    if (runs.length >= 2) {
      for (let r = 0; r < runs.length - 1; r += 1) {
        for (const oldItem of runs[r]) {
          droppedStreamIndices.add(oldItem.streamIndex);
        }
      }
    }
  }

  // 2. Direct coordinate-overlap pass: drop any earlier run whose horizontal span is >50% covered
  // by later runs at virtually the same visual Y (|dy| <= 4.5), even when no whiteout box is present.
  for (let i = 0; i < nonWsItems.length; i += 1) {
    const earlier = nonWsItems[i];
    if (droppedStreamIndices.has(earlier.streamIndex)) continue;
    const overlappingIntervals: Array<[number, number]> = [];
    let droppedZeroWidth = false;

    for (let j = i + 1; j < nonWsItems.length; j += 1) {
      const later = nonWsItems[j];
      if (droppedStreamIndices.has(later.streamIndex)) continue;
      if (Math.abs(later.y - earlier.y) <= 4.5) {
        const laterEnd = later.x + later.width;
        const earlierEnd = earlier.x + earlier.width;
        if (laterEnd > earlier.x && later.x < earlierEnd) {
          overlappingIntervals.push([later.x, laterEnd]);
        } else if (earlier.width === 0 && Math.abs(later.x - earlier.x) <= 3) {
          droppedZeroWidth = true;
          break;
        }
      }
    }

    if (
      droppedZeroWidth ||
      computeHorizontalCoverageRatio(
        earlier.x,
        earlier.x + earlier.width,
        overlappingIntervals,
      ) > 0.5
    ) {
      droppedStreamIndices.add(earlier.streamIndex);
    }
  }

  // Also drop pure-whitespace runs that sit inside a whiteout box with surviving later text or next to dropped items.
  const surviving = rawItems.filter((it) => {
    if (droppedStreamIndices.has(it.streamIndex)) return false;
    if (it.isWhitespace) {
      if (droppedStreamIndices.has(it.streamIndex - 1) || droppedStreamIndices.has(it.streamIndex + 1)) {
        return false;
      }
    }
    return true;
  });

  // Sort in visual reading order (Y descending into 4.5pt row buckets, then X ascending).
  const sortedByY = [...surviving].sort((a, b) => b.y - a.y || a.x - b.x);
  interface VisualRow {
    y: number;
    items: PdfStreamTextItem[];
  }
  const rows: VisualRow[] = [];
  for (const item of sortedByY) {
    let targetRow: VisualRow | null = null;
    for (let r = rows.length - 1; r >= 0; r -= 1) {
      if (Math.abs(rows[r].y - item.y) <= 4.5) {
        targetRow = rows[r];
        break;
      }
      if (rows[r].y - item.y > 4.5) break;
    }
    if (!targetRow) {
      targetRow = { y: item.y, items: [] };
      rows.push(targetRow);
    }
    targetRow.items.push(item);
  }

  interface AssembledRow {
    y: number;
    firstX: number;
    text: string;
    hasParagraphMarker: boolean;
  }

  const assembledRows: AssembledRow[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x || a.streamIndex - b.streamIndex);
    const nonWs = row.items.filter((it) => !it.isWhitespace);
    if (nonWs.length === 0) continue;

    const avgHeight =
      nonWs.reduce((sum, it) => sum + it.height, 0) / nonWs.length || 10;

    let line = '';
    let prevEndX: number | null = null;
    for (const item of row.items) {
      if (item.isWhitespace) {
        if (line && !line.endsWith(' ')) {
          line += ' ';
        }
        continue;
      }

      if (prevEndX !== null) {
        const gap = item.x - prevEndX;
        if (gap > Math.max(12, avgHeight * 1.15)) {
          line = `${line.trimEnd()}  `;
        } else if (
          gap > Math.max(2, avgHeight * 0.22) &&
          !line.endsWith(' ') &&
          !item.str.startsWith(' ')
        ) {
          line += ' ';
        } else if (
          !line.endsWith(' ') &&
          !item.str.startsWith(' ') &&
          gap > 1.2 &&
          /[A-Za-z0-9]$/.test(line) &&
          /^[A-Za-z0-9]/.test(item.str)
        ) {
          line += ' ';
        }
      }

      line += item.str;
      prevEndX = item.x + item.width;
    }

    const cleaned = cleanPdfLineBullets(line);
    if (!cleaned.trim()) continue;

    const hasParagraphMarker = paragraphMarkerYs.some((my) => Math.abs(my - row.y) <= 4.5);
    assembledRows.push({
      y: row.y,
      firstX: nonWs[0].x,
      text: cleaned,
      hasParagraphMarker,
    });
  }

  if (assembledRows.length === 0) return [];

  // Compute median line spacing for paragraph/project gap detection.
  const ySteps: number[] = [];
  for (let i = 1; i < assembledRows.length; i += 1) {
    const dy = assembledRows[i - 1].y - assembledRows[i].y;
    if (dy > 4 && dy < 40) ySteps.push(dy);
  }
  ySteps.sort((a, b) => a - b);
  const medianStep =
    ySteps.length > 0 ? ySteps[Math.floor(ySteps.length / 2)] : 15;

  const hasWordParagraphMarkers = paragraphMarkerYs.length >= 3;
  // Determine base body left margin from non-bulleted lines below the top header band.
  const leftMarginCandidates = assembledRows
    .filter(
      (r) =>
        r.y < pageHeight * 0.92 &&
        r.firstX < pageWidth * 0.25 &&
        !BULLET_PREFIX_REGEX.test(r.text.trim()),
    )
    .map((r) => r.firstX);
  const bodyBaseX =
    leftMarginCandidates.length > 0 ? Math.min(...leftMarginCandidates) : 72;

  const outputLines: string[] = [];
  let prevRow: AssembledRow | null = null;
  let lastLineWasBullet = false;

  for (let idx = 0; idx < assembledRows.length; idx += 1) {
    const row = assembledRows[idx];
    const trimmed = row.text.trim();
    const gapFromPrev = prevRow ? prevRow.y - row.y : 0;

    // Insert blank line on clear vertical section/project gap.
    if (prevRow && gapFromPrev > Math.max(24, medianStep * 1.55)) {
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      lastLineWasBullet = false;
    }

    const isHeading = detectSectionKeyFromHeading(trimmed) !== null;
    const alreadyBulleted = BULLET_PREFIX_REGEX.test(trimmed);

    // Join wrapped continuation lines of Word-exported bullet paragraphs cleanly.
    if (
      hasWordParagraphMarkers &&
      lastLineWasBullet &&
      !row.hasParagraphMarker &&
      !alreadyBulleted &&
      !isHeading &&
      gapFromPrev > 0 &&
      gapFromPrev <= Math.max(19, medianStep * 1.3) &&
      outputLines.length > 0 &&
      outputLines[outputLines.length - 1] !== ''
    ) {
      const prevText = outputLines[outputLines.length - 1];
      const needsSpace =
        /[A-Za-z0-9]$/.test(prevText) && /^[A-Za-z0-9]/.test(trimmed);
      outputLines[outputLines.length - 1] = `${prevText}${needsSpace ? ' ' : ''}${trimmed}`;
      prevRow = row;
      continue;
    }

    let formattedLine = row.text;
    let isBulletLine = alreadyBulleted;

    // Reconstruct indented Word bullet hierarchy when glyphs had empty ToUnicode entries.
    if (
      hasWordParagraphMarkers &&
      !alreadyBulleted &&
      !isHeading &&
      (row.hasParagraphMarker || (idx === 0 && DETAIL_LABEL_REGEX.test(trimmed)))
    ) {
      const indent = row.firstX - bodyBaseX;
      if (indent >= 52) {
        formattedLine = `    ◆ ${trimmed}`;
        isBulletLine = true;
      } else if (indent >= 32) {
        formattedLine = `  ▪ ${trimmed}`;
        isBulletLine = true;
      } else if (indent >= 12) {
        formattedLine = `- ${trimmed}`;
        isBulletLine = true;
      }
    }

    outputLines.push(formattedLine);
    lastLineWasBullet = isBulletLine;
    prevRow = row;
  }

  return outputLines;
}

export interface ExtractedResume {
  rawText: string;
  layoutProfile: ResumeLayoutProfile;
  source?: Omit<StoredSourceFile, 'savedAt'>;
}

export async function extractResumeFromFile(file: File): Promise<ExtractedResume> {
  const lowerName = file.name.toLowerCase();

  if (
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.markdown') ||
    lowerName.endsWith('.txt') ||
    file.type.startsWith('text/')
  ) {
    const rawText = (await file.text()).trim();
    const format = lowerName.endsWith('.md') || lowerName.endsWith('.markdown') ? 'markdown' : 'text';
    const layoutProfile = extractLayoutFromText(rawText, { format, fileName: file.name });
    return { rawText, layoutProfile };
  }

  if (lowerName.endsWith('.docx')) {
    const [mammoth, arrayBuffer] = await Promise.all([import('mammoth'), file.arrayBuffer()]);
    const source: ExtractedResume['source'] = {
      name: file.name,
      mimeType:
        file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      format: 'docx',
      buffer: arrayBuffer,
    };
    const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer.slice(0) });
    const rawText = result.value.trim();
    const layoutProfile = await extractLayoutFromDocxBuffer(arrayBuffer, file.name, rawText);
    return { rawText, layoutProfile, source };
  }

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const [pdfjs, workerModule, arrayBuffer] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      file.arrayBuffer(),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

    const source: ExtractedResume['source'] = {
      name: file.name,
      mimeType: file.type || 'application/pdf',
      format: 'pdf',
      buffer: arrayBuffer,
    };

    const data = new Uint8Array(arrayBuffer.slice(0));
    const loadingTask = pdfjs.getDocument({ data });
    try {
      const pdf = await loadingTask.promise;
      const pageTexts: string[] = [];
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const lines = await extractPdfPageLines(page);
        pageTexts.push(lines.join('\n'));
      }
      const rawText = pageTexts.join('\n\n').trim();
      const layoutProfile = await extractLayoutFromPdfDocument(pdf, file.name, rawText);
      return { rawText, layoutProfile, source };
    } finally {
      await loadingTask.destroy();
    }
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

function splitDateRangeParts(line: string): {
  period: string;
  before: string;
  after: string;
  rest: string;
} {
  const match = DATE_RANGE_REGEX.exec(line);
  if (!match) {
    const trimmed = line.trim();
    return { period: '', before: trimmed, after: '', rest: trimmed };
  }
  const period = match[0].trim();
  const before = line
    .slice(0, match.index)
    .replace(/[|｜/—–]+\s*$/, '')
    .trim();
  const after = line
    .slice(match.index + match[0].length)
    .replace(/^\s*[|｜/—–]+/, '')
    .trim();
  const rest = [before, after]
    .filter(Boolean)
    .join('  ')
    .replace(/[|｜/—–]+\s*$/, '')
    .replace(/^\s*[|｜/—–]+/, '')
    .trim();
  return { period, before, after, rest };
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
    const trimmed = cleanPdfLineBullets(rawLine).trim();
    if (!trimmed) continue;

    const isBulleted = BULLET_PREFIX_REGEX.test(trimmed);
    const afterBullet = trimmed.replace(BULLET_PREFIX_REGEX, '').trim();
    if (!afterBullet) continue;

    const hasCategoryPrefix = /^[^：:]{1,12}[：:]\s*/.test(afterBullet);
    const isAsciiKeywordList = /^[A-Za-z0-9#+.\-_/\s、，,;；|｜]+$/.test(afterBullet);
    const isSentenceSkill =
      !hasCategoryPrefix &&
      !isAsciiKeywordList &&
      (SENTENCE_SKILL_PREFIX_REGEX.test(afterBullet) ||
        /[。；]$/.test(afterBullet) ||
        (isBulleted && afterBullet.length > 18) ||
        afterBullet.length > 24);

    if (isSentenceSkill) {
      const norm = afterBullet.toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        skills.push(afterBullet);
      }
      continue;
    }

    const cleaned = afterBullet.replace(/^[^：:]{1,12}[：:]\s*/, '');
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

function splitCompactColumns(segment: string): string[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];
  const wide = trimmed
    .split(/[|｜·/—–\t]+|\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (wide.length > 1) return wide;
  // Single-space fallback for compact rows without pipes or double spaces
  return trimmed
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseEducationLines(lines: string[]): EducationEntry[] {
  const entries: EducationEntry[] = [];
  const degreeRegex = /^(博士|硕士|研究生|本科|学士|大专|Ph\.?D|Master|Bachelor|M\.S\.|B\.S\.)$/i;
  const inlineDegreeRegex = /(博士|硕士|研究生|本科|学士|Ph\.?D|Master|Bachelor|M\.S\.|B\.S\.)/i;
  let current: EducationEntry | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isBullet = BULLET_PREFIX_REGEX.test(line);
    const { period, before, after, rest } = splitDateRangeParts(line);

    if (!isBullet && (period || /大学|学院|University|Institute/i.test(line))) {
      if (current) entries.push(current);

      const beforeCols = splitCompactColumns(before);
      const afterCols = splitCompactColumns(after);
      const allCols = [...beforeCols, ...afterCols];

      let degree = '';
      const remaining: string[] = [];
      for (const col of allCols) {
        if (!degree && degreeRegex.test(col)) {
          degree = col;
        } else {
          remaining.push(col);
        }
      }
      if (!degree) {
        const inlineMatch = inlineDegreeRegex.exec(rest);
        if (inlineMatch) {
          degree = inlineMatch[1];
        }
      }

      const schoolIdx = remaining.findIndex((c) => /大学|学院|University|Institute|学校/i.test(c));
      const school =
        schoolIdx >= 0 ? remaining.splice(schoolIdx, 1)[0] : (remaining.shift() ?? rest);
      const major = remaining.shift() ?? '';
      const highlights = remaining.join('；');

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

function splitWorkSegment(segment: string): string[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];
  const wide = trimmed
    .split(/[|｜·—–\t]+|\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (wide.length > 1) return wide;

  // Single-space fallback: keep first token as company and join remainder as role (preserving e.g. "AI 工程师").
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return [words[0], words.slice(1).join(' ')];
  }
  return wide;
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
    const { period, before, after, rest } = splitDateRangeParts(cleanLine);

    const looksLikeHeader =
      isMarkdownHeader ||
      (!isBullet &&
        !DETAIL_LABEL_REGEX.test(cleanLine) &&
        (Boolean(period) || (/[|｜]/.test(cleanLine) && cleanLine.length <= 60)));

    if (looksLikeHeader) {
      if (current) entries.push(current);
      const beforeParts = splitWorkSegment(before);
      const afterParts = after
        .split(/[|｜·—–\t]+|\s{2,}/)
        .map((s) => s.trim())
        .filter(Boolean);

      let company = '';
      let role = '';
      let summaryParts: string[] = [];

      if (beforeParts.length >= 2) {
        company = beforeParts[0];
        role = beforeParts[1];
        summaryParts = [...beforeParts.slice(2), ...afterParts];
      } else if (beforeParts.length === 1) {
        company = beforeParts[0];
        if (afterParts.length >= 2) {
          role = afterParts[0];
          summaryParts = afterParts.slice(1);
        } else {
          role = afterParts[0] || '';
        }
      } else {
        company = afterParts[0] || rest || cleanLine;
        role = afterParts[1] || '';
        summaryParts = afterParts.slice(2);
      }

      current = {
        id: `work_${entries.length + 1}`,
        company,
        role,
        period,
        summary: summaryParts.join(' | '),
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
  const cleaned = cleanProjectHeader(rawHeader);
  const { period, rest } = splitDateRangeParts(cleaned);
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
    const cleanedLine = cleanPdfLineBullets(rawLine);
    const trimmed = cleanedLine.trim();
    if (!trimmed) {
      prevWasBlank = true;
      continue;
    }

    if (isProjectHeaderLine(trimmed, prevWasBlank, current?.body.length ?? 0)) {
      if (current) blocks.push(current);
      current = { header: trimmed, body: [] };
    } else if (current) {
      // Preserve leading indentation for nested bullets (e.g. "  ▪ ", "    ◆ ").
      const preserved = /^\s+(?:[-•*·▪●○◆▸►])/.test(cleanedLine) ? cleanedLine.trimEnd() : trimmed;
      current.body.push(preserved);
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
    target: [],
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
  const targetText = buckets.target
    .map((l) => cleanPdfLineBullets(l).trim().replace(BULLET_PREFIX_REGEX, '').trim())
    .filter(Boolean)
    .join(' / ');
  if (targetText) {
    profile.targetTitle = targetText;
  }

  const summaryText = buckets.summary
    .map((l) => cleanPdfLineBullets(l).trim())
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
    .map((l) => cleanPdfLineBullets(l).trim())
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
