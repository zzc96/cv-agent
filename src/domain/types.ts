export type TargetTrackId = 'ml_dm' | 'nlp' | 'agent' | 'llm_app';

export type ProviderPresetId =
  | 'deepseek'
  | 'qwen'
  | 'siliconflow'
  | 'kimi'
  | 'zhipu'
  | 'openrouter'
  | 'openai'
  | 'magpie'
  | 'ollama'
  | 'custom';

export interface LlmSettings {
  providerPreset: ProviderPresetId;
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  companionUrl: string;
  useCompanionProxy: boolean;
  magpieWebUrl: string;
  githubToken?: string;
}

export interface ResumeProfile {
  name: string;
  contact: string;
  targetTitle: string;
  yearsOfExperience: string;
  summary: string;
}

export interface EducationEntry {
  id: string;
  school: string;
  degree: string;
  major: string;
  period: string;
  highlights: string;
}

export interface WorkEntry {
  id: string;
  company: string;
  role: string;
  period: string;
  summary: string;
}

export interface ResumeDoc {
  profile: ResumeProfile;
  education: EducationEntry[];
  skills: string[];
  workExperiences: WorkEntry[];
  extraNotes: string;
  rawText: string;
}

export type JdSource = 'manual' | 'bookmarklet' | 'url_fetch' | 'companion_browser';

export type JdPlatform = 'boss' | 'zhilian' | '51job' | 'lagou' | 'liepin' | 'other';

export interface JobDescription {
  id: string;
  title: string;
  company: string;
  salary: string;
  location: string;
  platform: JdPlatform;
  source: JdSource;
  sourceUrl: string;
  rawText: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  domainKeywords: string[];
  responsibilities: string[];
  suggestedTrack: TargetTrackId | null;
  createdAt: string;
}

export type ProjectSource = 'original' | 'added_by_name';

export type ProjectDecision = 'pending' | 'keep' | 'drop';

export type AuditRecommendation = 'keep' | 'rewrite' | 'drop_candidate';

export interface ProjectAudit {
  recommendation: AuditRecommendation;
  fitScore: number;
  rationale: string;
  riskIfKept: string;
  suggestedAngle: string;
}

export type ProjectWritingStyle = 'structured' | 'visiky' | 'modular';

export interface ProjectStructuredDraft {
  writingStyle?: ProjectWritingStyle;
  background: string;
  architecture: string;
  challenges: string[];
  outcomes: string[];
  techStack: string[];
  metricsToVerify: string[];
}

export interface BlueprintEvolutionStage {
  stage: string;
  triggerBottleneck: string;
  solutionDesign: string;
  tradeoffAndGuardrail: string;
}

export interface BlueprintDataGrounding {
  rawDataSources: string[];
  labelOrEvalStrategy: string;
  coldStartPath: string;
}

export interface BlueprintReproSpec {
  inputOutputContract: string;
  keySteps: string[];
  verificationProtocol: string;
}

export interface BlueprintSanityCheck {
  assumption: string;
  realityRisk: string;
  mitigation: string;
}

export type ProjectEvidenceMode = 'metrics' | 'growth_comparison';

export interface ProjectBlueprint {
  storyArc: string;
  problemAndConstraints: string;
  dataGrounding: BlueprintDataGrounding;
  evolutionStages: BlueprintEvolutionStage[];
  reproducibility: BlueprintReproSpec;
  sanityChecks: BlueprintSanityCheck[];
  reproducibleGuideMarkdown?: string;
  evidenceMode?: ProjectEvidenceMode;
  generatedAt?: string;
}

export type RealismSeverity = 'warn' | 'error';

export type RealismRuleId =
  | 'buzzword_stacking'
  | 'unverified_extreme_metric'
  | 'vague_verb'
  | 'missing_tradeoff'
  | 'missing_grounding'
  | 'shallow_abstraction'
  | 'implausible_premise';

export interface RealismFinding {
  ruleId: RealismRuleId;
  severity: RealismSeverity;
  message: string;
  excerpt: string;
  suggestion: string;
}

export type InterviewCategory =
  | 'architecture_tradeoff'
  | 'engineering_production'
  | 'evaluation_badcase'
  | 'algorithm_internals';

export interface InterviewQA {
  id: string;
  category: InterviewCategory;
  question: string;
  interviewerIntent: string;
  answerFramework: string;
  spokenAnswer: string;
  followUpQuestions: string[];
  redFlags: string[];
}

export interface ProjectSpokenPitch {
  fullScript: string;
  sections: {
    background: string;
    coreProblem: string;
    solution: string;
    engineeringGuarantee: string;
    resultsAndLimitation: string;
  };
  timeCompressionTip: string;
  selfCheckItems: string[];
  moduleProbes: Array<{
    module: string;
    question: string;
    briefAnswer: string;
  }>;
  generatedAt: string;
}

export interface GithubProjectAnalysisSummary {
  repoUrl: string;
  branch: string;
  fetchMode: 'github_api' | 'github_api_auth' | 'companion_api' | 'companion_zip';
  totalRepoFiles: number;
  docFiles: string[];
  sourceFiles: string[];
  verifiedTechStack: string[];
  coreModules: Array<{
    module: string;
    files: string[];
    summary: string;
  }>;
  notImplementedBoundaries: string[];
  analyzedAt: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  companyOrContext: string;
  period: string;
  role: string;
  source: ProjectSource;
  repoUrl?: string;
  githubAnalysis?: GithubProjectAnalysisSummary | null;
  userHint: string;
  originalText: string;
  decision: ProjectDecision;
  audit: ProjectAudit | null;
  blueprint?: ProjectBlueprint | null;
  optimizedDraft: ProjectStructuredDraft | null;
  realismFindings: RealismFinding[];
  interviewQAs: InterviewQA[];
  spokenPitch?: ProjectSpokenPitch | null;
  interviewQAsStale?: boolean;
  decisionConfirmed?: boolean;
}

export type CoachMode = 'explain' | 'mock_interview';

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export type WorkspaceStep = 'intake' | 'jd' | 'projects' | 'export' | 'interview';

export interface TailoredSummaryDiff {
  originalSummary: string;
  updatedSummary: string;
  originalSkills: string[];
  updatedSkills: string[];
  changeNotes: string[];
}

export type ResumeSourceFormat = 'docx' | 'pdf' | 'markdown' | 'text' | 'unknown';

export type ResumeSectionId =
  | 'target'
  | 'summary'
  | 'skills'
  | 'work'
  | 'projects'
  | 'education'
  | 'extra';

export type LayoutHeaderStyle = 'split' | 'center' | 'left';
export type LayoutColumnMode = 'single' | 'two_column';
export type LayoutDividerStyle = 'underline' | 'left_bar' | 'band' | 'minimal';
export type LayoutFontFamily = 'sans' | 'serif';
export type LayoutDensity = 'compact' | 'standard' | 'spacious';
export type LayoutSkillsStyle = 'inline' | 'list';
export type LayoutEntryRowStyle = 'stacked' | 'table_row';
export type LayoutProjectStyle = 'labeled' | 'bullets';

export interface ResumeLayoutProfile {
  sourceFormat: ResumeSourceFormat;
  sourceFileName: string;
  sourceId?: string;
  sectionOrder: ResumeSectionId[];
  sectionTitles: Record<ResumeSectionId, string>;
  columnMode: LayoutColumnMode;
  sidebarSections: ResumeSectionId[];
  headerStyle: LayoutHeaderStyle;
  headerHasDivider: boolean;
  dividerStyle: LayoutDividerStyle;
  bandBordered: boolean;
  accentColor: string;
  fontFamily: LayoutFontFamily;
  density: LayoutDensity;
  skillsDisplayStyle: LayoutSkillsStyle;
  entryRowStyle: LayoutEntryRowStyle;
  projectStyle: LayoutProjectStyle;
  showTargetSection: boolean;
  bulletSymbol: string;
  markdownHeadingPrefix: string;
  preservedDocxAvailable: boolean;
  preservedPdfAvailable: boolean;
  detectedNotes: string[];
}

export interface FrameworkKnowledgeTopic {
  id: string;
  title: string;
  keywords: string[];
  sourceUrl: string;
  internalsSummary: string;
  codeOrConfigAnchors: string[];
  resumeAngles: string[];
  interviewProbes: string[];
}

export interface FrameworkSkill {
  id: string;
  name: string;
  source: 'builtin' | 'custom';
  versionNote: string;
  docsHomeUrl: string;
  repoUrl: string;
  aliases: string[];
  description: string;
  lastSyncedAt: string;
  topics: FrameworkKnowledgeTopic[];
}

export interface WorkspaceState {
  version: number;
  activeStep: WorkspaceStep;
  targetTrack: TargetTrackId;
  settings: LlmSettings;
  originalResume: ResumeDoc | null;
  layoutProfile: ResumeLayoutProfile;
  jds: JobDescription[];
  activeJdId: string | null;
  projects: ProjectItem[];
  tailoredDiff: TailoredSummaryDiff | null;
  coachMode: CoachMode;
  coachThreads: Record<string, CoachMessage[]>;
  customSkills: FrameworkSkill[];
  pinnedSkillIds: string[];
  disabledSkillIds: string[];
}
