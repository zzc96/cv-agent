import { DOMParser } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { ProjectItem, ResumeDoc, WorkspaceState } from '../domain/types';
import { createInitialState, workspaceReducer } from '../state/workspaceStore';
import { exportPreservedDocx } from './docxPreserver';
import { renderResumeMarkdown } from './exportResume';
import {
  detectSectionKeyFromHeading,
  extractLayoutFromDocxBuffer,
  extractLayoutFromPdfDocument,
  extractLayoutFromText,
  type PdfDocumentLike,
} from './layoutExtractor';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const CUSTOM_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun"/>
        <w:sz w:val="21"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="CustomHeading">
    <w:name w:val="Custom Heading"/>
    <w:pPr>
      <w:pBdr>
        <w:bottom w:val="single" w:sz="6" w:space="4" w:color="1D4ED8"/>
      </w:pBdr>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun"/>
      <w:b/>
      <w:color w:val="1D4ED8"/>
    </w:rPr>
  </w:style>
</w:styles>`;

async function buildSyntheticDocxBuffer(): Promise<{ buffer: ArrayBuffer; rawText: string }> {
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r>
        <w:rPr>
          <w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun"/>
          <w:b/>
          <w:color w:val="1D4ED8"/>
          <w:sz w:val="32"/>
        </w:rPr>
        <w:t>张明</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:sz w:val="20"/></w:rPr>
        <w:t>北京 | zhangming@example.com</w:t>
      </w:r>
    </w:p>

    <w:p>
      <w:pPr>
        <w:pStyle w:val="CustomHeading"/>
        <w:pBdr><w:bottom w:val="single" w:sz="6" w:color="1D4ED8"/></w:pBdr>
      </w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="1D4ED8"/></w:rPr>
        <w:t>个人优势</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="333333"/><w:sz w:val="21"/></w:rPr>
        <w:t>旧版个人总结：3年后端与算法工程经验。</w:t>
      </w:r>
    </w:p>

    <w:p>
      <w:pPr>
        <w:pStyle w:val="CustomHeading"/>
        <w:pBdr><w:bottom w:val="single" w:sz="6" w:color="1D4ED8"/></w:pBdr>
      </w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="1D4ED8"/></w:rPr>
        <w:t>项目经验</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:spacing w:before="120" w:after="60"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:b/><w:color w:val="1D4ED8"/><w:sz w:val="22"/></w:rPr>
        <w:t>企业知识库问答助手 | 2024.01 - 2025.03</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:ind w:left="360"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="222222"/><w:sz w:val="20"/></w:rPr>
        <w:t>• 原始描述：接入向量库与大模型完成文档问答功能。</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:spacing w:before="120" w:after="60"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:b/><w:color w:val="1D4ED8"/><w:sz w:val="22"/></w:rPr>
        <w:t>校园图书借阅管理系统 | 2020.09 - 2021.01</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:ind w:left="360"/></w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="222222"/><w:sz w:val="20"/></w:rPr>
        <w:t>• 原始描述：使用 SpringBoot 编写校园图书增删改查接口。</w:t>
      </w:r>
    </w:p>

    <w:p>
      <w:pPr>
        <w:pStyle w:val="CustomHeading"/>
        <w:pBdr><w:bottom w:val="single" w:sz="6" w:color="1D4ED8"/></w:pBdr>
      </w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="1D4ED8"/></w:rPr>
        <w:t>核心技能</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="222222"/><w:sz w:val="20"/></w:rPr>
        <w:t>Python / Java / SpringBoot / MySQL</w:t>
      </w:r>
    </w:p>

    <w:p>
      <w:pPr>
        <w:pStyle w:val="CustomHeading"/>
        <w:pBdr><w:bottom w:val="single" w:sz="6" w:color="1D4ED8"/></w:pBdr>
      </w:pPr>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:color w:val="1D4ED8"/></w:rPr>
        <w:t>教育经历</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:r>
        <w:rPr><w:rFonts w:ascii="SimSun" w:eastAsia="SimSun"/><w:sz w:val="20"/></w:rPr>
        <w:t>某重点大学 | 计算机科学 | 本科 | 2017.09 - 2021.06</w:t>
      </w:r>
    </w:p>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
  );
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', CUSTOM_STYLES_XML);

  const buffer = await zip.generateAsync({ type: 'arraybuffer' });
  const rawText = [
    '张明',
    '北京 | zhangming@example.com',
    '个人优势',
    '旧版个人总结：3年后端与算法工程经验。',
    '项目经验',
    '企业知识库问答助手 | 2024.01 - 2025.03',
    '• 原始描述：接入向量库与大模型完成文档问答功能。',
    '校园图书借阅管理系统 | 2020.09 - 2021.01',
    '• 原始描述：使用 SpringBoot 编写校园图书增删改查接口。',
    '核心技能',
    'Python / Java / SpringBoot / MySQL',
    '教育经历',
    '某重点大学 | 计算机科学 | 本科 | 2017.09 - 2021.06',
  ].join('\n');

  return { buffer, rawText };
}

describe('layoutExtractor & docxPreserver', () => {
  it('extracts accent color, serif font, centered header, exact sectionOrder and sectionTitles from a real .docx ZIP', async () => {
    const { buffer, rawText } = await buildSyntheticDocxBuffer();
    const layout = await extractLayoutFromDocxBuffer(buffer, 'zhangming_cv.docx', rawText);

    expect(layout.sourceFormat).toBe('docx');
    expect(layout.sourceFileName).toBe('zhangming_cv.docx');
    expect(layout.preservedDocxAvailable).toBe(true);
    expect(layout.accentColor).toBe('#1d4ed8');
    expect(layout.fontFamily).toBe('serif');
    expect(layout.headerStyle).toBe('center');
    expect(layout.dividerStyle).toBe('underline');
    expect(layout.sectionOrder.slice(0, 4)).toEqual(['summary', 'projects', 'skills', 'education']);
    expect(layout.sectionTitles.summary).toBe('个人优势');
    expect(layout.sectionTitles.projects).toBe('项目经验');
    expect(layout.sectionTitles.skills).toBe('核心技能');
    expect(layout.sectionTitles.education).toBe('教育经历');
    expect(layout.detectedNotes.length).toBeGreaterThan(0);
  });

  it('patches DOCX in-place preserving word/styles.xml byte-for-byte while updating, dropping, and adding projects', async () => {
    const { buffer, rawText } = await buildSyntheticDocxBuffer();
    const layout = await extractLayoutFromDocxBuffer(buffer, 'zhangming_cv.docx', rawText);

    const projects: ProjectItem[] = [
      {
        id: 'p_rag',
        name: '企业知识库问答助手',
        companyOrContext: '某科技公司',
        period: '2024.01 - 2025.03',
        role: '核心研发',
        source: 'original',
        userHint: '',
        originalText: '企业知识库问答助手 | 2024.01 - 2025.03\n• 原始描述：接入向量库与大模型完成文档问答功能。',
        decision: 'keep',
        audit: null,
        optimizedDraft: {
          background: '面向 500+ 研发与客服构建企业级多文档混合检索问答平台。',
          architecture: '采用 BM25 + BGE 向量双路召回、Cross-Encoder 精排与受控 Tool Calling 路由。',
          challenges: ['表格跨页切分导致召回断裂：引入版面解析与父子块回溯，Recall@5 提升 17%。'],
          outcomes: ['线上 P95 首字延迟稳定在 1.0s 内，工单自助解决率提升 22%。'],
          techStack: ['Python', 'FastAPI', 'Qdrant', 'BGE-M3'],
          metricsToVerify: [],
        },
        realismFindings: [],
        interviewQAs: [],
      },
      {
        id: 'p_drop',
        name: '校园图书借阅管理系统',
        companyOrContext: '高校课程设计',
        period: '2020.09 - 2021.01',
        role: '后端开发',
        source: 'original',
        userHint: '',
        originalText: '校园图书借阅管理系统 | 2020.09 - 2021.01\n• 原始描述：使用 SpringBoot 编写校园图书增删改查接口。',
        decision: 'drop',
        audit: null,
        optimizedDraft: null,
        realismFindings: [],
        interviewQAs: [],
      },
      {
        id: 'p_added',
        name: '多工具 SQL 分析 Agent',
        companyOrContext: '数据智能组',
        period: '2025.04 - 至今',
        role: '负责人',
        source: 'added_by_name',
        userHint: '自然语言转 SQL 并带沙箱校验',
        originalText: '',
        decision: 'keep',
        audit: null,
        optimizedDraft: {
          background: '帮助运营团队通过自然语言完成复杂经营指标取数与归因分析。',
          architecture: '基于 Schema 召回、AST 静态只读校验与失败 SQL 自动纠错回路实现可控取数。',
          challenges: ['复杂多表 Join 幻觉：引入业务指标语义层与执行计划校验，执行成功率达 92%。'],
          outcomes: ['周均自动响应 600+ 取数需求，分析师重复 SQL 工单减少 40%。'],
          techStack: ['Python', 'LangGraph', 'ClickHouse', 'SQLGlot'],
          metricsToVerify: [],
        },
        realismFindings: [],
        interviewQAs: [],
      },
    ];

    const state: WorkspaceState = {
      ...createInitialState(),
      layoutProfile: layout,
      projects,
      tailoredDiff: {
        originalSummary: '旧版个人总结：3年后端与算法工程经验。',
        updatedSummary: '3 年大模型应用与检索系统工程经验，专注生产级 RAG 与可控 Agent 编排。',
        originalSkills: ['Python', 'Java', 'SpringBoot', 'MySQL'],
        updatedSkills: ['Python / FastAPI', 'RAG 混合检索', 'Agent Tool Calling', 'Qdrant'],
        changeNotes: ['重排技能并替换个人总结'],
      },
    };

    const { uint8Array, blob, report } = await exportPreservedDocx(buffer, state);

    expect(uint8Array.byteLength).toBeGreaterThan(0);
    expect(blob.type).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(report.patchedSections).toEqual(expect.arrayContaining(['summary', 'skills', 'projects']));
    expect(report.updatedProjects).toEqual(['企业知识库问答助手']);
    expect(report.removedProjects).toEqual(['校园图书借阅管理系统']);
    expect(report.addedProjects).toEqual(['多工具 SQL 分析 Agent']);
    expect(report.warnings).toEqual([]);

    // Re-open the patched DOCX ZIP and verify byte-for-byte styles.xml + patched XML content & style preservation
    const outZip = await JSZip.loadAsync(uint8Array);
    const outStyles = await outZip.file('word/styles.xml')?.async('string');
    expect(outStyles).toBe(CUSTOM_STYLES_XML);

    const outDocXml = await outZip.file('word/document.xml')?.async('string');
    expect(outDocXml).toBeDefined();

    // Parse patched document.xml cleanly with XML DOMParser
    const parsedDoc = new DOMParser().parseFromString(outDocXml!, 'application/xml');
    expect(parsedDoc.documentElement?.localName).toBe('document');

    // Verify dropped project is completely gone
    expect(outDocXml).not.toContain('校园图书借阅管理系统');
    expect(outDocXml).not.toContain('校园图书增删改查接口');

    // Verify tailored summary & skills (preserving original ' / ' separator)
    expect(outDocXml).toContain('专注生产级 RAG 与可控 Agent 编排');
    expect(outDocXml).not.toContain('旧版个人总结');
    expect(outDocXml).toContain('Python / FastAPI / RAG 混合检索 / Agent Tool Calling / Qdrant');

    // Verify optimized project & newly added project are both present with preserved SimSun font and original colors
    expect(outDocXml).toContain('BM25 + BGE 向量双路召回');
    expect(outDocXml).not.toContain('原始描述：接入向量库与大模型');
    expect(outDocXml).toContain('多工具 SQL 分析 Agent | 数据智能组 | 负责人 | 2025.04 - 至今');
    expect(outDocXml).toContain('AST 静态只读校验');

    // Verify cloned <w:rFonts w:ascii="SimSun" .../> and <w:color w:val="1D4ED8"/> / "222222" survived on added & updated paragraphs
    expect(outDocXml).toContain('w:ascii="SimSun"');
    expect(outDocXml).toContain('w:val="1D4ED8"');
    expect(outDocXml).toContain('w:val="222222"');

    // Verify untouched Education section remains intact
    expect(outDocXml).toContain('某重点大学 | 计算机科学 | 本科 | 2017.09 - 2021.06');
  });

  it('extracts custom section order and • bullets from text and reflects them in renderResumeMarkdown', () => {
    const rawText = [
      '# 陈越',
      '算法工程师 | 上海',
      '',
      '### 教育背景',
      '• 浙江大学 | 计算机 | 硕士 | 2019 - 2022',
      '',
      '### 项目经验',
      '• RAG 检索优化项目：负责混排与精排',
      '',
      '### 专业技能',
      '• Python、PyTorch、FastAPI',
    ].join('\n');

    const layout = extractLayoutFromText(rawText, { format: 'markdown', fileName: 'chenyue.md' });
    expect(layout.sourceFormat).toBe('markdown');
    expect(layout.bulletSymbol).toBe('•');
    expect(layout.markdownHeadingPrefix).toBe('### ');
    expect(layout.sectionOrder.slice(0, 3)).toEqual(['education', 'projects', 'skills']);
    expect(layout.sectionTitles.education).toBe('教育背景');
    expect(layout.sectionTitles.projects).toBe('项目经验');
    expect(layout.sectionTitles.skills).toBe('专业技能');

    const resume: ResumeDoc = {
      profile: {
        name: '陈越',
        contact: '上海',
        targetTitle: '算法工程师',
        yearsOfExperience: '3年经验',
        summary: '',
      },
      education: [
        {
          id: 'e1',
          school: '浙江大学',
          degree: '硕士',
          major: '计算机',
          period: '2019 - 2022',
          highlights: '',
        },
      ],
      skills: ['Python', 'PyTorch', 'FastAPI'],
      workExperiences: [],
      extraNotes: '',
      rawText,
    };

    const project: ProjectItem = {
      id: 'p1',
      name: 'RAG 检索优化项目',
      companyOrContext: '',
      period: '2024',
      role: '核心研发',
      source: 'original',
      userHint: '',
      originalText: '',
      decision: 'keep',
      audit: null,
      optimizedDraft: {
        background: '提升技术手册检索精度。',
        architecture: '混合检索加精排。',
        challenges: ['长文档召回率低，采用父子索引提升召回。'],
        outcomes: ['Recall@5 提升 15%。'],
        techStack: ['Python', 'Qdrant'],
        metricsToVerify: [],
      },
      realismFindings: [],
      interviewQAs: [],
    };

    const state: WorkspaceState = {
      ...createInitialState(),
      originalResume: resume,
      layoutProfile: layout,
      projects: [project],
    };

    const md = renderResumeMarkdown(state);
    const eduPos = md.indexOf('### 教育背景');
    const projPos = md.indexOf('### 项目经验');
    const skillPos = md.indexOf('### 专业技能');

    expect(eduPos).toBeGreaterThan(-1);
    expect(projPos).toBeGreaterThan(eduPos);
    expect(skillPos).toBeGreaterThan(projPos);
    expect(md).toContain('• **浙江大学 | 计算机 | 硕士 | 2019 - 2022**');
    expect(md).toContain('• 长文档召回率低，采用父子索引提升召回。');
    expect(md).toContain('• Recall@5 提升 15%。');
  });

  it('extracts two-column layout, centered header, serif font, compact density, and accent color from a PDF document', async () => {
    const OPS_SET_STROKE_RGB = 58;
    const OPS_SET_FILL_RGB = 59;
    const mockPdf: PdfDocumentLike = {
      numPages: 1,
      async getPage() {
        return {
          getViewport: () => ({ width: 600, height: 800 }),
          getTextContent: async () => ({
            styles: {
              f1: { fontFamily: 'SimSun, serif' },
            },
            items: [
              // Centered large name in top 16% (y >= 672)
              { str: '林晓', transform: [18, 0, 0, 18, 280, 740], width: 40, height: 18, fontName: 'f1' },
              // Left sidebar column (x < 200)
              { str: '专业技能', transform: [8.5, 0, 0, 8.5, 40, 600], width: 60, height: 8.5, fontName: 'f1' },
              { str: 'Python / PyTorch', transform: [8.5, 0, 0, 8.5, 40, 560], width: 90, height: 8.5, fontName: 'f1' },
              { str: '教育背景', transform: [8.5, 0, 0, 8.5, 40, 480], width: 60, height: 8.5, fontName: 'f1' },
              { str: '复旦大学 硕士', transform: [8.5, 0, 0, 8.5, 40, 400], width: 80, height: 8.5, fontName: 'f1' },
              // Right main column (x > 240) overlapping Y range
              { str: '工作经历', transform: [8.5, 0, 0, 8.5, 250, 600], width: 80, height: 8.5, fontName: 'f1' },
              { str: '某AI公司 算法工程师', transform: [8.5, 0, 0, 8.5, 250, 560], width: 150, height: 8.5, fontName: 'f1' },
              { str: '项目经历', transform: [8.5, 0, 0, 8.5, 250, 480], width: 80, height: 8.5, fontName: 'f1' },
              { str: '智能问答 Agent 系统', transform: [8.5, 0, 0, 8.5, 250, 400], width: 160, height: 8.5, fontName: 'f1' },
            ],
          }),
          getOperatorList: async () => ({
            fnArray: [OPS_SET_STROKE_RGB, OPS_SET_STROKE_RGB, OPS_SET_FILL_RGB],
            argsArray: [
              [15, 118, 110], // #0f766e teal
              [15, 118, 110],
              [0, 0, 0], // black (should be ignored)
            ],
          }),
        };
      },
    };

    const rawText = '林晓\n专业技能\nPython\n教育背景\n复旦大学\n工作经历\n某AI公司\n项目经历\n智能问答';
    const layout = await extractLayoutFromPdfDocument(mockPdf, 'linxiao.pdf', rawText);

    expect(layout.sourceFormat).toBe('pdf');
    expect(layout.preservedPdfAvailable).toBe(true);
    expect(layout.columnMode).toBe('two_column');
    expect(layout.sidebarSections).toEqual(['skills', 'education']);
    expect(layout.headerStyle).toBe('center');
    expect(layout.fontFamily).toBe('serif');
    expect(layout.density).toBe('compact');
    expect(layout.accentColor).toBe('#0f766e');
    expect(layout.dividerStyle).toBe('underline');
  });

  it('guards empty table cells when dropping a project in a <w:tc> and warns when no Projects section exists', async () => {
    // Case A: DOCX with no Projects heading -> returns warning without crashing
    const noProjZip = new JSZip();
    noProjZip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body><w:p><w:r><w:t>仅包含普通文本的文档</w:t></w:r></w:p></w:body></w:document>`,
    );
    const noProjBuf = await noProjZip.generateAsync({ type: 'arraybuffer' });
    const stateWithProject: WorkspaceState = {
      ...createInitialState(),
      projects: [
        {
          id: 'p1',
          name: '新项目',
          companyOrContext: '',
          period: '',
          role: '',
          source: 'added_by_name',
          userHint: '',
          originalText: '',
          decision: 'keep',
          audit: null,
          optimizedDraft: null,
          realismFindings: [],
          interviewQAs: [],
        },
      ],
    };
    const warnResult = await exportPreservedDocx(noProjBuf, stateWithProject);
    expect(warnResult.report.warnings.length).toBe(1);

    // Case B: Dropped project inside its own <w:tc> leaves a valid empty <w:p> inside <w:tc>
    const tableZip = new JSZip();
    tableZip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="${W_NS}">
        <w:body>
          <w:p><w:r><w:t>项目经历</w:t></w:r></w:p>
          <w:tbl>
            <w:tr>
              <w:tc>
                <w:p><w:r><w:t>待删除课程项目 | 2020.01 - 2020.06</w:t></w:r></w:p>
                <w:p><w:r><w:t>• 课程增删改查作业</w:t></w:r></w:p>
              </w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`,
    );
    const tableBuf = await tableZip.generateAsync({ type: 'arraybuffer' });
    const dropState: WorkspaceState = {
      ...createInitialState(),
      projects: [
        {
          id: 'p_tbl_drop',
          name: '待删除课程项目',
          companyOrContext: '',
          period: '2020.01 - 2020.06',
          role: '',
          source: 'original',
          userHint: '',
          originalText: '',
          decision: 'drop',
          audit: null,
          optimizedDraft: null,
          realismFindings: [],
          interviewQAs: [],
        },
      ],
    };
    const tableOut = await exportPreservedDocx(tableBuf, dropState);
    expect(tableOut.report.removedProjects).toEqual(['待删除课程项目']);
    const reloaded = await JSZip.loadAsync(tableOut.uint8Array);
    const xml = (await reloaded.file('word/document.xml')?.async('string')) ?? '';
    expect(xml).not.toContain('待删除课程项目');
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const tcNodes = dom.getElementsByTagNameNS(W_NS, 'tc');
    expect(tcNodes.length).toBe(1);
    const tcParagraphs = tcNodes[0].getElementsByTagNameNS(W_NS, 'p');
    expect(tcParagraphs.length).toBeGreaterThanOrEqual(1);
  });

  it('supports layoutProfile actions and heading matching across Chinese and English headings', () => {
    expect(detectSectionKeyFromHeading('## 核心项目经历')).toBe('projects');
    expect(detectSectionKeyFromHeading('【教育背景】')).toBe('education');
    expect(detectSectionKeyFromHeading('Technical Skills:')).toBe('skills');
    expect(detectSectionKeyFromHeading('- 普通列表项不是标题')).toBeNull();

    let state = createInitialState();
    state = workspaceReducer(state, {
      type: 'UPDATE_LAYOUT_PROFILE',
      patch: {
        accentColor: '#0f766e',
        columnMode: 'two_column',
        sectionTitles: { ...state.layoutProfile.sectionTitles, projects: '代表项目' },
      },
    });
    expect(state.layoutProfile.accentColor).toBe('#0f766e');
    expect(state.layoutProfile.columnMode).toBe('two_column');
    expect(state.layoutProfile.sectionTitles.projects).toBe('代表项目');
  });
});
