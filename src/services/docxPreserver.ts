import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { projectBody, selectResumeContent } from '../domain/resumeContent';
import type {
  ProjectItem,
  ProjectStructuredDraft,
  ResumeSectionId,
  WorkspaceState,
} from '../domain/types';
import { detectSectionKeyFromHeading } from './layoutExtractor';

export interface DocxPatchReport {
  patchedSections: ResumeSectionId[];
  updatedProjects: string[];
  removedProjects: string[];
  addedProjects: string[];
  warnings: string[];
}

interface TextSegment {
  text: string;
  bold?: boolean;
}

type XmlDoc = ReturnType<DOMParser['parseFromString']>;
type XmlEl = NonNullable<XmlDoc['documentElement']>;
type XmlNode = XmlEl['parentNode'];

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const DATE_RANGE_REGEX =
  /(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?\s*(?:[-–—~～至到]+\s*(?:(?:19|20)\d{2}\s*[./\-年]\s*(?:0?[1-9]|1[0-2])(?:\s*月)?|至今|现在|present|now))|(?:19|20)\d{2}\s*[-–—~～至到]\s*(?:(?:19|20)\d{2}|至今|现在|present|now)/i;

const BULLET_TEXT_PREFIX_REGEX = /^(?:[-•*·▪●○◆▸►]|\(\d+\)|（\d+）)\s*/;

const DETAIL_LABEL_REGEX =
  /^(?:项目背景|背景|业务背景|核心职责|职责|主要工作|架构|核心架构|技术架构|技术方案|方案|核心难点|难点|挑战|优化|量化成果|成果|效果|业绩|收益|技术栈|使用技术|关键词|结果|产出)\s*[：:]/;

function localNameOf(node: { localName?: string | null; nodeName: string }): string {
  if (node.localName) return node.localName;
  const idx = node.nodeName.indexOf(':');
  return idx >= 0 ? node.nodeName.slice(idx + 1) : node.nodeName;
}

function getChildElements(parent: XmlEl | null | undefined): XmlEl[] {
  const result: XmlEl[] = [];
  if (!parent) return result;
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const child = parent.childNodes.item(i) as XmlEl | null;
    if (child && child.nodeType === 1) {
      result.push(child);
    }
  }
  return result;
}

function findFirstChild(parent: XmlEl | null | undefined, name: string): XmlEl | null {
  for (const child of getChildElements(parent)) {
    if (localNameOf(child) === name) return child;
  }
  return null;
}

function findDescendants(root: XmlEl | null | undefined, name: string): XmlEl[] {
  const result: XmlEl[] = [];
  if (!root) return result;
  const walk = (el: XmlEl) => {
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

function getParagraphText(p: XmlEl): string {
  const parts: string[] = [];
  const walk = (el: XmlEl) => {
    for (let i = 0; i < el.childNodes.length; i += 1) {
      const child = el.childNodes.item(i) as XmlEl | null;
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

function hasListNumbering(p: XmlEl | null): boolean {
  if (!p) return false;
  const pPr = findFirstChild(p, 'pPr');
  return Boolean(findFirstChild(pPr, 'numPr'));
}

function isFirstRunBold(p: XmlEl): boolean {
  const runs = findDescendants(p, 'r');
  if (runs.length === 0) return false;
  const rPr = findFirstChild(runs[0], 'rPr');
  if (!rPr) return false;
  const b = findFirstChild(rPr, 'b');
  if (!b) return false;
  const val = b.getAttribute('w:val') || b.getAttribute('val') || '';
  return val !== '0' && val.toLowerCase() !== 'false';
}

function getTemplateRPr(templateP: XmlEl | null): XmlEl | null {
  if (!templateP) return null;
  const runs = findDescendants(templateP, 'r');
  for (const run of runs) {
    const rPr = findFirstChild(run, 'rPr');
    if (rPr) return rPr;
  }
  const pPr = findFirstChild(templateP, 'pPr');
  return findFirstChild(pPr, 'rPr');
}

function setBoldOnRPr(doc: XmlDoc, rPr: XmlEl, bold: boolean): void {
  const existingBold = getChildElements(rPr).filter(
    (child) => localNameOf(child) === 'b' || localNameOf(child) === 'bCs',
  );
  for (const el of existingBold) {
    rPr.removeChild(el);
  }
  if (bold) {
    const bEl = doc.createElementNS(W_NS, 'w:b');
    const bCsEl = doc.createElementNS(W_NS, 'w:bCs');
    rPr.appendChild(bEl);
    rPr.appendChild(bCsEl);
  }
}

function cloneStyledParagraph(
  doc: XmlDoc,
  templateP: XmlEl | null,
  segments: TextSegment[],
): XmlEl {
  const newP = doc.createElementNS(W_NS, 'w:p');

  if (templateP) {
    const pPr = findFirstChild(templateP, 'pPr');
    if (pPr) {
      newP.appendChild(pPr.cloneNode(true));
    }
  }

  const templateRPr = getTemplateRPr(templateP);

  for (const segment of segments) {
    if (!segment.text) continue;
    const run = doc.createElementNS(W_NS, 'w:r');

    if (templateRPr || segment.bold !== undefined) {
      const rPr = templateRPr
        ? (templateRPr.cloneNode(true) as XmlEl)
        : doc.createElementNS(W_NS, 'w:rPr');
      if (segment.bold !== undefined) {
        setBoldOnRPr(doc, rPr, segment.bold);
      }
      run.appendChild(rPr);
    }

    const t = doc.createElementNS(W_NS, 'w:t');
    if (/^\s|\s$|\s{2,}/.test(segment.text)) {
      t.setAttribute('xml:space', 'preserve');
    }
    t.appendChild(doc.createTextNode(segment.text));
    run.appendChild(t);
    newP.appendChild(run);
  }

  return newP;
}

function ensureCellNotEmpty(doc: XmlDoc, parent: XmlNode): void {
  if (!parent || parent.nodeType !== 1) return;
  const parentEl = parent as XmlEl;
  if (localNameOf(parentEl) !== 'tc') return;
  const hasParagraph = getChildElements(parentEl).some((child) => localNameOf(child) === 'p');
  if (!hasParagraph) {
    parentEl.appendChild(doc.createElementNS(W_NS, 'w:p'));
  }
}

function removeParagraphSafely(doc: XmlDoc, p: XmlEl): void {
  const parent = p.parentNode;
  if (!parent) return;
  parent.removeChild(p);
  ensureCellNotEmpty(doc, parent);
}

// --- Project block detection & matching ---

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/^(?:\d+[.、)）]|[一二三四五六七八九十]+、|项目\s*[一二三四五六七八九十\d]+\s*[：:]?)\s*/, '')
    .replace(/[\s\-–—_|:：,，.。()（）【】[\]「」《》/\\·•]+/g, '');
}

function extractMatchTokens(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const tokens: string[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue;
    if (/^[a-z0-9]+$/.test(part)) {
      if (part.length >= 2) tokens.push(part);
    } else if (part.length <= 2) {
      tokens.push(part);
    } else {
      // CJK bigrams for resilient fuzzy matching
      for (let i = 0; i < part.length - 1; i += 1) {
        tokens.push(part.slice(i, i + 2));
      }
    }
  }
  return Array.from(new Set(tokens));
}

function scoreProjectHeaderMatch(paragraphText: string, project: ProjectItem): number {
  const normP = normalizeForMatch(paragraphText);
  const normName = normalizeForMatch(project.name);
  if (!normP || !normName) return 0;

  if (normP === normName) return 1.0;
  if (normName.length >= 2 && normP.includes(normName)) {
    return 0.92;
  }
  if (normP.length >= 4 && normName.includes(normP)) {
    return 0.82;
  }

  const nameTokens = extractMatchTokens(project.name);
  if (nameTokens.length === 0) return 0;
  const pTokens = new Set(extractMatchTokens(paragraphText));
  let hits = 0;
  for (const token of nameTokens) {
    if (pTokens.has(token)) hits += 1;
  }
  const ratio = hits / nameTokens.length;
  if (ratio >= 0.6 && paragraphText.length <= 120) {
    return ratio * 0.85;
  }

  // Fallback: compare against first line of project.originalText
  const firstOrigLine = project.originalText
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  if (firstOrigLine) {
    const normOrig = normalizeForMatch(firstOrigLine);
    if (normOrig.length >= 4 && (normP === normOrig || normP.includes(normOrig) || normOrig.includes(normP))) {
      return 0.8;
    }
  }

  return 0;
}

function findBestProjectMatch(
  paragraphText: string,
  projects: ProjectItem[],
  usedIds: Set<string>,
): { project: ProjectItem; score: number } | null {
  let best: { project: ProjectItem; score: number } | null = null;
  for (const project of projects) {
    if (usedIds.has(project.id)) continue;
    const score = scoreProjectHeaderMatch(paragraphText, project);
    if (score >= 0.58 && (!best || score > best.score)) {
      best = { project, score };
    }
  }
  return best;
}

function looksLikeHeuristicProjectHeader(p: XmlEl, text: string): boolean {
  if (!text || text.length > 96) return false;
  if (BULLET_TEXT_PREFIX_REGEX.test(text)) return false;
  if (DETAIL_LABEL_REGEX.test(text)) return false;
  if (hasListNumbering(p)) return false;

  if (/^(?:\d+[.、)）]|[一二三四五六七八九十]+、|项目\s*[一二三四五六七八九十\d]+[：:]?)\s*\S+/.test(text)) {
    return true;
  }
  if (DATE_RANGE_REGEX.test(text)) return true;
  if (/[|｜]/.test(text) && text.length <= 72 && !/[。；;]/.test(text)) return true;
  if (isFirstRunBold(p) && text.length <= 64 && !/[。；;]$/.test(text)) return true;
  return false;
}

function detectLeadingTextBullet(templateP: XmlEl | null): string {
  if (!templateP || hasListNumbering(templateP)) return '';
  const text = getParagraphText(templateP);
  const match = /^([-•*·▪])\s+/.exec(text);
  return match ? `${match[1]} ` : '';
}

function buildDraftParagraphs(
  doc: XmlDoc,
  bodyTemplateP: XmlEl | null,
  draft: ProjectStructuredDraft,
  fallbackBulletSymbol: string,
): XmlEl[] {
  const result: XmlEl[] = [];
  const usesWordList = hasListNumbering(bodyTemplateP);
  const textBullet = usesWordList
    ? ''
    : detectLeadingTextBullet(bodyTemplateP) || `${fallbackBulletSymbol || '•'} `;

  if (draft.writingStyle === 'visiky') {
    if (draft.background.trim()) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          { text: `${textBullet}项目描述：`, bold: true },
          { text: draft.background.trim(), bold: false },
        ]),
      );
    }

    const leadIn = draft.architecture.trim();
    const workItems = [...draft.challenges, ...draft.outcomes]
      .map((item) => item.trim().replace(/^(?:\d+\s*[.、)）]|[(（]\d+[)）])\s*/, '').trim())
      .filter(Boolean);

    if (leadIn) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          { text: `${textBullet}主要工作：`, bold: true },
          { text: leadIn, bold: false },
        ]),
      );
      for (let i = 0; i < workItems.length; i += 1) {
        result.push(
          cloneStyledParagraph(doc, bodyTemplateP, [
            { text: `${i + 1}. ${workItems[i]}`, bold: false },
          ]),
        );
      }
    } else if (workItems.length === 1) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          { text: `${textBullet}主要工作：`, bold: true },
          { text: workItems[0], bold: false },
        ]),
      );
    } else if (workItems.length > 1) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          { text: `${textBullet}主要工作：`, bold: true },
        ]),
      );
      for (let i = 0; i < workItems.length; i += 1) {
        result.push(
          cloneStyledParagraph(doc, bodyTemplateP, [
            { text: `${i + 1}. ${workItems[i]}`, bold: false },
          ]),
        );
      }
    }

    return result;
  }

  if (draft.writingStyle === 'modular') {
    if (draft.background.trim()) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          { text: `${textBullet}项目概述：`, bold: true },
          { text: draft.background.trim(), bold: false },
        ]),
      );
    }

    const rawItems = [
      ...(draft.architecture.trim() ? [draft.architecture.trim()] : []),
      ...draft.challenges,
      ...draft.outcomes,
    ]
      .map((line) => line.trim())
      .filter(Boolean);

    for (const rawItem of rawItems) {
      const cleaned = rawItem
        .replace(/^(?:[-•*▪]\s*|\d+\s*[.、)）]\s*)/, '')
        .replace(
          /^\*\*([^*]+?)\*\*\s*[:：]?\s*/,
          (_, g1: string) => `${g1.replace(/[：:]\s*$/, '').trim()}：`,
        )
        .trim();
      const match = /^([^：:\n]{2,22})[：:]\s*(.+)$/s.exec(cleaned);
      if (match) {
        result.push(
          cloneStyledParagraph(doc, bodyTemplateP, [
            {
              text: `${textBullet}${match[1].replace(/\*\*/g, '').replace(/[：:]\s*$/, '').trim()}：`,
              bold: true,
            },
            { text: match[2].trim(), bold: false },
          ]),
        );
      } else {
        result.push(
          cloneStyledParagraph(doc, bodyTemplateP, [{ text: `${textBullet}${cleaned}`, bold: false }]),
        );
      }
    }

    return result;
  }

  if (draft.background.trim()) {
    result.push(
      cloneStyledParagraph(doc, bodyTemplateP, [
        { text: `${textBullet}项目背景：`, bold: true },
        { text: draft.background.trim(), bold: false },
      ]),
    );
  }

  if (draft.architecture.trim()) {
    result.push(
      cloneStyledParagraph(doc, bodyTemplateP, [
        { text: `${textBullet}核心架构与方案：`, bold: true },
        { text: draft.architecture.trim(), bold: false },
      ]),
    );
  }

  const challenges = draft.challenges.map((c) => c.trim()).filter(Boolean);
  if (challenges.length === 1) {
    result.push(
      cloneStyledParagraph(doc, bodyTemplateP, [
        { text: `${textBullet}核心难点与工程权衡：`, bold: true },
        { text: challenges[0], bold: false },
      ]),
    );
  } else if (challenges.length > 1) {
    for (let i = 0; i < challenges.length; i += 1) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          {
            text: i === 0 ? `${textBullet}核心难点与工程权衡：` : `${textBullet}难点 ${i + 1}：`,
            bold: true,
          },
          { text: challenges[i], bold: false },
        ]),
      );
    }
  }

  const outcomes = draft.outcomes.map((o) => o.trim()).filter(Boolean);
  if (outcomes.length === 1) {
    result.push(
      cloneStyledParagraph(doc, bodyTemplateP, [
        { text: `${textBullet}量化成果：`, bold: true },
        { text: outcomes[0], bold: false },
      ]),
    );
  } else if (outcomes.length > 1) {
    for (let i = 0; i < outcomes.length; i += 1) {
      result.push(
        cloneStyledParagraph(doc, bodyTemplateP, [
          {
            text: i === 0 ? `${textBullet}量化成果：` : `${textBullet}成果 ${i + 1}：`,
            bold: true,
          },
          { text: outcomes[i], bold: false },
        ]),
      );
    }
  }

  const techStack = draft.techStack.map((t) => t.trim()).filter(Boolean);
  if (techStack.length > 0) {
    result.push(
      cloneStyledParagraph(doc, bodyTemplateP, [
        { text: `${textBullet}技术栈：`, bold: true },
        { text: techStack.join(' / '), bold: false },
      ]),
    );
  }

  return result;
}

function formatProjectHeaderLine(project: ProjectItem): string {
  const meta = [project.companyOrContext, project.role, project.period]
    .map((s) => s.trim())
    .filter(Boolean);
  return meta.length > 0 ? `${project.name} | ${meta.join(' | ')}` : project.name;
}

function detectSkillSeparator(originalText: string): string {
  if (originalText.includes(' · ')) return ' · ';
  if (originalText.includes(' / ')) return ' / ';
  if (originalText.includes(' | ')) return ' | ';
  if (originalText.includes('、')) return '、';
  if (originalText.includes('，')) return '，';
  if (originalText.includes(', ')) return ', ';
  return ' · ';
}

function trimTrailingBlankParagraphs(paragraphs: XmlEl[]): XmlEl[] {
  let end = paragraphs.length;
  while (end > 0 && !getParagraphText(paragraphs[end - 1])) {
    end -= 1;
  }
  return paragraphs.slice(0, end);
}

interface SectionGroup {
  key: ResumeSectionId;
  headingP: XmlEl;
  bodyPs: XmlEl[];
}

export async function exportPreservedDocx(
  originalBuffer: ArrayBuffer,
  state: WorkspaceState,
): Promise<{ blob: Blob; uint8Array: Uint8Array; report: DocxPatchReport }> {
  const zip = await JSZip.loadAsync(originalBuffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('原始 .docx 文件缺少 word/document.xml，无法执行原地保真导出。');
  }

  const originalXml = await docFile.async('string');
  const xmlDeclMatch = /^<\?xml[^?]*\?>\s*/.exec(originalXml);
  const doc = new DOMParser().parseFromString(originalXml, 'application/xml');
  const root = doc.documentElement;

  const report: DocxPatchReport = {
    patchedSections: [],
    updatedProjects: [],
    removedProjects: [],
    addedProjects: [],
    warnings: [],
  };

  // Snapshot all <w:p> in document order before mutating the DOM.
  const allParagraphs = findDescendants(root, 'p');
  const sections = new Map<ResumeSectionId, SectionGroup>();
  let currentSection: SectionGroup | null = null;

  for (const p of allParagraphs) {
    const text = getParagraphText(p);
    const detected = text ? detectSectionKeyFromHeading(text) : null;
    if (detected) {
      if (!sections.has(detected)) {
        currentSection = { key: detected, headingP: p, bodyPs: [] };
        sections.set(detected, currentSection);
      } else {
        currentSection = sections.get(detected) ?? null;
      }
      continue;
    }
    if (currentSection) {
      currentSection.bodyPs.push(p);
    }
  }

  // 1. Patch Summary section
  const { summary: updatedSummary, skills: updatedSkills, keptProjects } = selectResumeContent(state);
  const summarySection = sections.get('summary');
  if (updatedSummary && summarySection) {
    const bodyPs = trimTrailingBlankParagraphs(summarySection.bodyPs);
    const nonEmptyBodyPs = bodyPs.filter((p) => Boolean(getParagraphText(p)));
    const templateP = nonEmptyBodyPs[0] ?? bodyPs[0] ?? null;
    const summaryLines = updatedSummary
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const newPs = summaryLines.map((line) => cloneStyledParagraph(doc, templateP, [{ text: line }]));

    if (bodyPs.length > 0 && bodyPs[0].parentNode) {
      const parent = bodyPs[0].parentNode;
      for (const np of newPs) {
        parent.insertBefore(np, bodyPs[0]);
      }
      for (const oldP of bodyPs) {
        removeParagraphSafely(doc, oldP);
      }
    } else if (summarySection.headingP.parentNode) {
      const parent = summarySection.headingP.parentNode;
      const nextSib = summarySection.headingP.nextSibling;
      for (const np of newPs) {
        parent.insertBefore(np, nextSib);
      }
    }

    report.patchedSections.push('summary');
  }

  // 2. Patch Skills section
  const skillsSection = sections.get('skills');
  if (updatedSkills.length > 0 && skillsSection) {
    const bodyPs = trimTrailingBlankParagraphs(skillsSection.bodyPs);
    const nonEmptyBodyPs = bodyPs.filter((p) => Boolean(getParagraphText(p)));
    const templateP = nonEmptyBodyPs[0] ?? bodyPs[0] ?? null;

    let newPs: XmlEl[];
    if (nonEmptyBodyPs.length <= 1) {
      const sep = templateP ? detectSkillSeparator(getParagraphText(templateP)) : ' · ';
      const prefix = detectLeadingTextBullet(templateP);
      newPs = [
        cloneStyledParagraph(doc, templateP, [{ text: `${prefix}${updatedSkills.join(sep)}` }]),
      ];
    } else {
      const prefix = detectLeadingTextBullet(templateP);
      newPs = updatedSkills.map((skill) =>
        cloneStyledParagraph(doc, templateP, [{ text: `${prefix}${skill}` }]),
      );
    }

    if (bodyPs.length > 0 && bodyPs[0].parentNode) {
      const parent = bodyPs[0].parentNode;
      for (const np of newPs) {
        parent.insertBefore(np, bodyPs[0]);
      }
      for (const oldP of bodyPs) {
        removeParagraphSafely(doc, oldP);
      }
    } else if (skillsSection.headingP.parentNode) {
      const parent = skillsSection.headingP.parentNode;
      const nextSib = skillsSection.headingP.nextSibling;
      for (const np of newPs) {
        parent.insertBefore(np, nextSib);
      }
    }

    report.patchedSections.push('skills');
  }

  // 3. Patch Projects section
  const originalProjects = state.projects.filter((project) => project.source === 'original');
  const excluded = new Set(originalProjects.filter((project) => project.decision !== 'keep'));
  const projectsSection = sections.get('projects');
  if (!projectsSection) {
    if (state.projects.length > 0) {
      report.warnings.push(
        '原 Word 文档中未识别到「项目经历」标题段落，已保留原项目区未改动，避免破坏原排版。',
      );
    }
  } else {
    const bodyPs = trimTrailingBlankParagraphs(projectsSection.bodyPs);
    const anchorTarget = bodyPs.length > 0 ? bodyPs[bodyPs.length - 1] : projectsSection.headingP;
    const anchorParent = anchorTarget.parentNode;
    const insertionAnchor = doc.createComment('__cv_agent_projects_end__');
    if (anchorParent) {
      anchorParent.insertBefore(insertionAnchor, anchorTarget.nextSibling);
    }

    // Partition bodyPs into project blocks
    const usedProjectIds = new Set<string>();
    const headerIndices: Array<{ index: number; matchedProject: ProjectItem | null }> = [];

    for (let i = 0; i < bodyPs.length; i += 1) {
      const p = bodyPs[i];
      const text = getParagraphText(p);
      if (!text) continue;

      const isBulletOrLabel =
        BULLET_TEXT_PREFIX_REGEX.test(text) || DETAIL_LABEL_REGEX.test(text) || hasListNumbering(p);

      if (!isBulletOrLabel) {
        const directMatch = findBestProjectMatch(text, originalProjects, usedProjectIds);
        if (directMatch) {
          usedProjectIds.add(directMatch.project.id);
          headerIndices.push({ index: i, matchedProject: directMatch.project });
          continue;
        }
      }

      if (looksLikeHeuristicProjectHeader(p, text)) {
        headerIndices.push({ index: i, matchedProject: null });
      }
    }

    interface ProjectBlock {
      headerP: XmlEl;
      allPs: XmlEl[];
      matchedProject: ProjectItem | null;
    }

    const blocks: ProjectBlock[] = [];
    for (let b = 0; b < headerIndices.length; b += 1) {
      const start = headerIndices[b].index;
      const end = b + 1 < headerIndices.length ? headerIndices[b + 1].index : bodyPs.length;
      const slice = bodyPs.slice(start, end);
      let matchedProject = headerIndices[b].matchedProject;
      if (!matchedProject) {
        const headerText = getParagraphText(slice[0]);
        const secondary = findBestProjectMatch(headerText, originalProjects, usedProjectIds);
        if (secondary) {
          matchedProject = secondary.project;
          usedProjectIds.add(secondary.project.id);
        }
      }
      blocks.push({
        headerP: slice[0],
        allPs: slice,
        matchedProject,
      });
    }

    // Capture title & body template paragraphs from existing blocks before any removal
    const firstMatchedBlock = blocks.find((b) => b.matchedProject !== null) ?? blocks[0] ?? null;
    const titleTemplateP = firstMatchedBlock?.headerP ?? projectsSection.headingP;
    const bodyTemplateP =
      firstMatchedBlock?.allPs.slice(1).find((p) => Boolean(getParagraphText(p))) ??
      blocks.flatMap((b) => b.allPs.slice(1)).find((p) => Boolean(getParagraphText(p))) ??
      bodyPs.find((p) => p !== titleTemplateP && Boolean(getParagraphText(p))) ??
      titleTemplateP;

    const bulletSymbol = state.layoutProfile?.bulletSymbol || '•';
    const matchedProjectIds = new Set<string>();

    for (const block of blocks) {
      const project = block.matchedProject;
      if (!project) continue;
      matchedProjectIds.add(project.id);

      if (project.decision !== 'keep') {
        excluded.delete(project);
        for (const p of block.allPs) {
          removeParagraphSafely(doc, p);
        }
        report.removedProjects.push(project.name);
        continue;
      }

      if (project.optimizedDraft) {
        const blockBodyTemplate =
          block.allPs.slice(1).find((p) => Boolean(getParagraphText(p))) ?? bodyTemplateP;

        // Keep original header paragraph; update its text in-place only if the project was renamed
        let activeHeaderP = block.headerP;
        const currentHeaderText = getParagraphText(block.headerP);
        if (
          normalizeForMatch(project.name) &&
          !normalizeForMatch(currentHeaderText).includes(normalizeForMatch(project.name)) &&
          block.headerP.parentNode
        ) {
          const renamedHeaderP = cloneStyledParagraph(doc, block.headerP, [
            { text: formatProjectHeaderLine(project) },
          ]);
          block.headerP.parentNode.insertBefore(renamedHeaderP, block.headerP);
          removeParagraphSafely(doc, block.headerP);
          activeHeaderP = renamedHeaderP;
        }

        const draftPs = buildDraftParagraphs(
          doc,
          blockBodyTemplate,
          project.optimizedDraft,
          bulletSymbol,
        );

        const headerParent = activeHeaderP.parentNode;
        if (headerParent) {
          const nextSib = activeHeaderP.nextSibling;
          for (const dp of draftPs) {
            headerParent.insertBefore(dp, nextSib);
          }
        }

        for (const oldBodyP of block.allPs.slice(1)) {
          removeParagraphSafely(doc, oldBodyP);
        }

        report.updatedProjects.push(project.name);
      }
    }

    // Insert newly added (or unmatched) kept projects right before insertionAnchor
    const addedKeptProjects = keptProjects.filter((project) => !matchedProjectIds.has(project.id));

    if (addedKeptProjects.length > 0 && insertionAnchor.parentNode) {
      const insertParent = insertionAnchor.parentNode;
      for (const project of addedKeptProjects) {
        const newHeaderP = cloneStyledParagraph(doc, titleTemplateP, [
          { text: formatProjectHeaderLine(project) },
        ]);
        insertParent.insertBefore(newHeaderP, insertionAnchor);

        if (project.optimizedDraft) {
          const draftPs = buildDraftParagraphs(
            doc,
            bodyTemplateP,
            project.optimizedDraft,
            bulletSymbol,
          );
          for (const dp of draftPs) {
            insertParent.insertBefore(dp, insertionAnchor);
          }
        } else {
          const lines = projectBody(project)
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          for (const line of lines) {
            const p = cloneStyledParagraph(doc, bodyTemplateP, [{ text: line }]);
            insertParent.insertBefore(p, insertionAnchor);
          }
        }

        report.addedProjects.push(project.name);
      }
    }

    if (insertionAnchor.parentNode) {
      const parent = insertionAnchor.parentNode;
      parent.removeChild(insertionAnchor);
      ensureCellNotEmpty(doc, parent);
    }

    if (
      report.updatedProjects.length > 0 ||
      report.removedProjects.length > 0 ||
      report.addedProjects.length > 0
    ) {
      report.patchedSections.push('projects');
    }
  }

  if (excluded.size) {
    const names = [...excluded].map((project) => project.name).join('、');
    throw new Error(`原 Word 中无法定位需排除的项目「${names}」。请核对原项目名称，或改用 PDF / Markdown 导出。`);
  }

  let serializedXml = new XMLSerializer().serializeToString(doc);
  if (xmlDeclMatch && !serializedXml.startsWith('<?xml')) {
    serializedXml = `${xmlDeclMatch[0]}${serializedXml}`;
  }

  zip.file('word/document.xml', serializedXml);

  const uint8Array = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  const blob = new Blob([new Uint8Array(uint8Array)], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  return { blob, uint8Array, report };
}

export function downloadBlobFile(filename: string, blob: Blob): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('当前运行环境不支持浏览器文件下载。');
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
