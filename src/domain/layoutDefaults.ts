import type { ResumeLayoutProfile, ResumeSectionId } from './types';

export const DEFAULT_SECTION_ORDER: ResumeSectionId[] = [
  'target',
  'summary',
  'skills',
  'work',
  'projects',
  'education',
  'extra',
];

export const DEFAULT_SECTION_TITLES: Record<ResumeSectionId, string> = {
  target: '求职意向',
  summary: '个人总结',
  skills: '专业技能',
  work: '工作经历',
  projects: '核心项目经历',
  education: '教育背景',
  extra: '补充信息',
};

export const DEFAULT_LAYOUT_PROFILE: ResumeLayoutProfile = {
  sourceFormat: 'unknown',
  sourceFileName: '',
  sectionOrder: [...DEFAULT_SECTION_ORDER],
  sectionTitles: { ...DEFAULT_SECTION_TITLES },
  columnMode: 'single',
  sidebarSections: ['skills', 'education', 'extra'],
  headerStyle: 'split',
  headerHasDivider: true,
  dividerStyle: 'underline',
  bandBordered: false,
  accentColor: '#171717',
  fontFamily: 'sans',
  density: 'standard',
  skillsDisplayStyle: 'inline',
  entryRowStyle: 'stacked',
  projectStyle: 'labeled',
  showTargetSection: false,
  bulletSymbol: '-',
  markdownHeadingPrefix: '## ',
  preservedDocxAvailable: false,
  preservedPdfAvailable: false,
  detectedNotes: [],
};

export function createDefaultLayoutProfile(): ResumeLayoutProfile {
  return {
    ...DEFAULT_LAYOUT_PROFILE,
    sectionOrder: [...DEFAULT_SECTION_ORDER],
    sectionTitles: { ...DEFAULT_SECTION_TITLES },
    sidebarSections: [...DEFAULT_LAYOUT_PROFILE.sidebarSections],
    detectedNotes: [],
  };
}

export function normalizeLayoutProfile(
  partial?: Partial<ResumeLayoutProfile> | null,
): ResumeLayoutProfile {
  const base = createDefaultLayoutProfile();
  if (!partial || typeof partial !== 'object') return base;

  const validSections = new Set<ResumeSectionId>(DEFAULT_SECTION_ORDER);
  const rawOrder = Array.isArray(partial.sectionOrder) ? partial.sectionOrder : [];
  const mergedOrder: ResumeSectionId[] = [];
  for (const id of rawOrder) {
    if (validSections.has(id) && !mergedOrder.includes(id)) {
      mergedOrder.push(id);
    }
  }
  for (const id of DEFAULT_SECTION_ORDER) {
    if (!mergedOrder.includes(id)) {
      mergedOrder.push(id);
    }
  }

  const rawSidebar = Array.isArray(partial.sidebarSections)
    ? partial.sidebarSections.filter((id): id is ResumeSectionId => validSections.has(id))
    : base.sidebarSections;

  return {
    ...base,
    ...partial,
    sectionOrder: mergedOrder,
    sectionTitles: {
      ...base.sectionTitles,
      ...(partial.sectionTitles ?? {}),
    },
    sidebarSections: rawSidebar.length > 0 ? rawSidebar : base.sidebarSections,
    detectedNotes: Array.isArray(partial.detectedNotes) ? partial.detectedNotes : [],
  };
}
