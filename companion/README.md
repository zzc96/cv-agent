# cv-agent 本地伴侣服务（可选）

当你在 GitHub Pages 等静态页面使用 `cv-agent` 时，本服务运行在你的本机，用于提供三项可选能力：

1. **本地 LLM 流式代理（`/api/llm/proxy` 与 `/api/llm/models`）**：转发 OpenAI 兼容的 `/chat/completions`（含 `stream: true` SSE 逐字流式透传）与 `/models` 请求，解决浏览器直接请求部分 API（或本机 Magpie / Ollama）时的 CORS 与 Private Network Access 拦截问题。
2. **职位 JD 采集（`/api/jd/fetch-url` 与 `/api/jd/browser/*`）**：支持直接拉取公开职位页，或在遇到登录/验证拦截时打开本机可见的 Chromium 窗口，由你自行登录 Boss直聘、智联招聘、前程无忧、拉勾或猎聘后一键读取当前页面 JD。
3. **框架官方文档多页目录穿透与源码拉取（`/api/docs/discover`、`/api/docs/fetch-batch`、`/api/docs/fetch`）**：自动从官网首页穿透 `/docs/` 与 VitePress/Docusaurus 侧边栏发现全站各模块子页面、识别关联 GitHub 开源仓库并并发批量清洗正文，供「技术知识库 / Skills」按子系统维度一次拆解多篇底层原理卡片。

## 快速启动：零依赖轻量代理（推荐，兼容 Python 3.7+）

如果只需要 **本机 Magpie / Ollama 跨域代理、SSE 流式转发、公开 URL 拉取与官网 Docs 抓取**，无需安装任何第三方依赖，直接运行标准库代理即可：

```bash
cd companion
python3 proxy_zero_deps.py
```

默认监听 `http://127.0.0.1:8787`（支持通过 `CV_AGENT_HOST` / `CV_AGENT_PORT` 调整）。

## 完整版安装与启动（需 Python >= 3.10）

如需使用 Playwright 本机可见浏览器登录采集 JD，请在 Python 3.10+ 环境安装完整版：

### 方式一：使用 `uv`（推荐）

```bash
cd companion
uv venv .venv
source .venv/bin/activate
uv pip install .
uvicorn app:app --host 127.0.0.1 --port 8787
```

### 方式二：使用 `pip`

```bash
cd companion
python3 -m venv .venv
source .venv/bin/activate
pip install .
uvicorn app:app --host 127.0.0.1 --port 8787
```

启动后可访问 `http://127.0.0.1:8787/health` 检查服务状态。如需部署到自有云主机（Ubuntu Docker + Caddy 自动 HTTPS），见 [vps/README.md](vps/README.md)。

## 可选：启用本机浏览器采集（Playwright）

如果目标招聘网站需要登录后才能查看完整 JD，可安装 `[browser]` 可选依赖与 Chromium：

```bash
# uv
uv pip install ".[browser]"
playwright install chromium

# 或 pip
pip install ".[browser]"
playwright install chromium
```

首次使用「浏览器采集」时，伴侣服务会弹出一个**可见的本地 Chromium 窗口**，登录态持久化保存在 `~/.cv-agent-browser`（可通过环境变量 `CV_AGENT_BROWSER_DIR` 自定义目录）。你只需在窗口中像平时一样登录并打开职位页，再回到 `cv-agent` 点击提取即可。

## 运行测试

```bash
cd companion
uv pip install ".[dev]"
pytest
```

## 安全说明

- **仅绑定本机回环地址**：默认监听 `127.0.0.1:8787`，不对局域网或公网暴露。请勿在未加鉴权的情况下绑定到 `0.0.0.0`。
- **不存储密钥**：请求中的 `api_key` 仅用于当次向你指定的 `api_base_url` 转发，不落盘、不上传第三方。
- **合规采集**：本服务不内置任何验证码破解或反爬绕过逻辑；遇到登录墙或风控页时会诚实返回 `login_or_waf_required`，由你在本机浏览器中自行完成登录或改用手动粘贴/书签小工具。
