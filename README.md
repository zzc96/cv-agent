# CV Agent

面向 AI 与算法工程师的技术简历定向重构与面试备考工作台。在你的原有简历基础上增量改写，杜绝热词堆砌与虚假指标，并围绕最终写入简历的项目生成深挖面试题与答疑私教。

## 解决什么问题

普通通用对话模型改简历常见四个痛点：把旧经历改得面目全非、随手编造 99.9% 或“全面赋能”等经不起追问的浮夸词、不帮候选人清理拉低专业度的弱相关项目、改完简历后候选人自己讲不透底层细节。

`cv-agent` 把整个求职准备拆成 5 个可核对的工程步骤：

1. **原始简历导入与结构化编辑**：本地解析 `.pdf` / `.docx` / `.md` / `.txt` 或纯文本粘贴，支持离线快速解析与 AI 精细解析，保留原事实并支持随时微调。
2. **四类目标方向与三层 JD 获取**：内置**传统机器学习 / 数据挖掘**、**NLP 算法与工程**、**Agent 开发**、**大模型应用开发**四套岗位审查标准与雷区护栏，支持贴合具体目标 JD 定向优化。
3. **项目审查、去留门禁、底层原理深化与官方技术知识库（Skills）**：
   - **项目去留确认门禁**：AI 审查出与目标岗位弱相关的旧项目后，会进入显眼的待确认区说明减分风险，必须由你亲自点击「确认不放入新简历」或「保留并优化」，不会擅自删除经历，已排除项目可随时一键恢复。
   - **官方框架源码级知识库（Skills，内置调研报告版 RAGFlow + WeKnora + DeerFlow）**：顶部「技术知识库」内置三套经官方文档与公开源码核实、按技术调研报告结构（含核心公式、参数/权重表、Step-by-Step 流程、具体算例与工程边界）编排的深度原理包——**RAGFlow（8 章）**（DeepDoc ONNX 管线、`Title Chunker`、版本化 Pipeline、Lucene 权重/IDF+NER+POS 词权/双层 Rerank 与归一化、多轮改写与引文、Knowledge Compilation、`CloudWeGo Eino` 画布与 Agentic RAG 熔断、Go/Python 二开扩展点）、**WeKnora（7 章）**（`docreader` RapidOCR 几何矫正、保护块正则与 `HeaderTrackerHook` 跨页表头保持、免 LLM 四步查询扩展、加权归一化 RRF 与三级去重、`CleanPassage`/`CompositeScore`/三级阈值降级/倒排优化 `SelectMMR`、FAQ 排除问拦截与迭代翻倍召回、Agent Compaction 与跨会话长期记忆）以及 **DeerFlow 2.0（8 章）**（Harness/App 分层与 Middleware 洋葱链、上下文分块压缩/Tool Output 外置/`/goal` 闭环、DeerMem SQLite FTS5 排序与 Hybrid-v1 65/25/10 淘汰、Deferred Tool Loading 与渐进式 Skills、MCP 会话池与持久化异步任务、多 Agent Subagent `isolated`/`snapshot` 协作与 `turn_budget` 换算、隔离沙箱租约与零信任运行边界）。卡片内置 Markdown 表格/公式/代码块渲染与章节目录跳转，检测到 JD 或项目提及框架时自动检索注入，支持一键固定挂载，并支持粘贴任意 **官网文档链接** 或 **GitHub 仓库链接** 自动发现多模块页面并按同样调研报告风格一次拆解为 3-8 章专题。
   - **仅凭项目名称深度补全 + JD 技术锚点**：支持「深度主力版（约 380 字）」与「精炼紧凑版（约 250 字）」两档篇幅；自动提取目标 JD 提及的框架与底层要求（如 `WeKnora` / `DeerFlow` / `LangGraph` / `RAGFlow` / `Eino` / `AgentScope` / `LlamaIndex` / `PEFT/LoRA` / 检索权重调优 / 重排优化），提供可点击 JD 技术锚点快速定向，并支持「深化底层原理」与「一键精简」独立调节；未知指标统一用 `[待核实]` 占位并汇总到核实清单。
   - **真实性与技术深度体检**：每次编辑自动运行本地规则校验（热词堆砌、深度不足/偏泛化、未经核实的极端指标、空泛动词、缺少工程权衡、落地依据不足），拦截宽泛技术栈统称（如“向量数据库”“大模型”）、统计计划式伪成果与无机制口号，实时给出 0-100 评分并可一键深化。
4. **原排版还原、差异对比与导出**：
   - **Word (`.docx`) 原排版无损导出**：保留原始 `.docx` 模板（字体、页边距、表格、配色、边框与配图），直接原地替换摘要、技能与重构后的项目，删除已排除项目并复用原段落样式插入新增项目。
   - **PDF 与纯文本原版式还原**：自动从原 `.pdf` / `.md` / `.txt` 提取栏数（单栏/双栏）、板块顺序、原始板块标题、页眉对齐、主题色、衬线/无衬线字体、底纹边框与表格列结构，套用到 A4 打印/导出 PDF 模板，并支持与原版 PDF 并排视觉对照及一键微调。
   - 同时保留逐项 Diff 对比、收录与排除台账、Markdown 导出及不含 API Key 的工作台 JSON 备份。
5. **面试深挖题库与流式 Markdown 私教**：针对每个保留项目结合框架底层原理与已挂载知识库 Skill 生成覆盖「架构与选型」「工程落地与故障」「评测与 Badcase」「核心原理」四类维度的深挖题（含考察意图、回答骨架、2 分钟口语示范、可点击连环追问与扣分雷区）；右侧私教支持 SSE 流式输出、Markdown 分层渲染与一键中止，可随时切换「答疑讲透」或「模拟面试官追问」。

## 三层合规 JD 获取

针对国内主流招聘网站（Boss直聘、智联招聘、前程无忧、拉勾、猎聘）的登录与风控限制，提供三种无需绕过风控的合规采集方式：

1. **手动粘贴**：直接复制职位描述正文，离线保存或调用 AI 提取必备技能、加分项与核心职责。
2. **浏览器书签一键抓取（零安装）**：将页面内的书签按钮拖到浏览器书签栏，在你自己登录的职位详情页点击即可复制结构化 JSON，回到工作台粘贴自动识别。
3. **可选本地 Python 辅助工具**：运行 `companion/` 中的本机服务，支持公开 URL 直接拉取，或在遇到 `login_or_waf_required` 时弹出可见的本机 Chromium 窗口，由你自己登录后一键读取当前页 JD，同时提供本地 LLM 流式代理转发解决浏览器 CORS 跨域或连接本机 Magpie / Ollama。

## 在线使用与隐私说明

本项目构建为纯静态前端，可直接通过 **GitHub Pages** 在线打开使用：

- 点击顶部「加载示例」可无需 API Key 直接离线体验全部 5 个步骤（包含已重构项目、待确认剔除项目、真实性体检、Diff 导出与面试题库）。
- 点击顶部「模型配置」填写任意 OpenAI 兼容接口（内置 DeepSeek、硅基流动、通义千问、Kimi、智谱、OpenRouter、OpenAI、Magpie 网关、本地 Ollama 与自定义预设，并支持一键拉取 `/models` 列表与从顶部直达 Magpie 控制台）。
- **隐私边界**：你的简历文件在浏览器本地解析，所有简历数据与 API Key 仅存储在当前浏览器 `localStorage` 中，模型请求由浏览器直接发往你配置的服务商（或你本机运行的 `127.0.0.1` 辅助代理），不经过任何第三方中转服务器；导出工作台 JSON 备份时默认自动移除 API Key。

## 可选：启动本地 Python 辅助工具

仅当你遇到目标模型接口 CORS 跨域、需要从网页端调用本机 Magpie / Ollama、或希望用本机浏览器一键读取招聘网站 JD 时才需要启动。

- **零依赖轻量代理（推荐，兼容 Python 3.7+，无需安装任何第三方包，支持流式输出与 Magpie / Ollama 代理）**：

```bash
cd companion
python3 proxy_zero_deps.py
```

- **完整版（Python 3.10+，额外支持 Playwright 可见浏览器采集招聘页 JD）**：

```bash
cd companion
uv venv .venv
source .venv/bin/activate
uv pip install ".[browser]"
playwright install chromium
uvicorn app:app --host 127.0.0.1 --port 8787
```

如果没有安装 `uv`，可用 `python3 -m venv .venv && source .venv/bin/activate && pip install ".[browser]"` 替代。服务默认仅绑定 `127.0.0.1:8787`，详细说明见 [companion/README.md](companion/README.md)；如需部署到自有云主机（Docker + Caddy HTTPS），见 [companion/vps/README.md](companion/vps/README.md)。

## 本地开发与部署

环境要求：Node.js `>= 20`。

```bash
npm install
npm run dev
```

常用校验命令：

```bash
npm run typecheck   # TypeScript 严格类型检查
npm test            # 运行 Vitest 单元测试
npm run build       # 构建生产静态产物至 dist/
```

仓库已包含 `.github/workflows/deploy.yml`，推送到 `main` 分支后会自动执行测试、构建并部署到 GitHub Pages（在仓库 Settings -> Pages 中将 Source 设为 GitHub Actions 即可）。
