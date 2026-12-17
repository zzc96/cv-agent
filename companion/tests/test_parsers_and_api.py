from __future__ import annotations

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

import app as companion_app
from parsers import detect_login_or_waf_wall, detect_platform, parse_jd_html


BOSS_HTML = """
<!doctype html>
<html>
  <head>
    <title>大模型Agent算法工程师 - 星河智能 - BOSS直聘</title>
    <style>.hidden { display: none; }</style>
    <script>window.__INIT__ = "ignore me";</script>
  </head>
  <body>
    <header><a href="/login">登录/注册</a></header>
    <div class="job-banner">
      <div class="name">
        <h1 class="job-name">大模型 Agent 算法工程师</h1>
        <span class="salary">35-60K·16薪</span>
      </div>
      <span class="text-city">北京·海淀区</span>
    </div>
    <div class="sider-company">
      <div class="company-info">
        <a ka="job-detail-company_custompage" href="/gongsi/123.html">星河智能科技</a>
      </div>
    </div>
    <div class="job-detail-section">
      <div class="job-sec-text">
        岗位职责：
        1. 负责企业级多 Agent 编排引擎与 Tool Calling 规划能力研发，优化复杂任务拆解与执行稳定性；
        2. 构建端到端评测体系（离线基准与线上坏例回放），持续降低幻觉与工具调用失败率；
        3. 深入优化 RAG 检索召回、重排与上下文压缩链路，支持亿级知识库低延迟查询。
        任职要求：
        1. 熟练掌握 Python、PyTorch、vLLM 或 SGLang 推理部署；
        2. 有大模型后训练（SFT/DPO/GRPO）或生产级 Agent 系统落地经验优先。
      </div>
    </div>
    <noscript>请开启 JavaScript</noscript>
  </body>
</html>
"""

ZHILIAN_HTML = """
<!doctype html>
<html>
  <head><title>NLP算法专家 - 智联招聘</title></head>
  <body>
    <div class="summary-plane">
      <h1 class="summary-plane__title">NLP 算法专家</h1>
      <span class="summary-plane__salary">40-65K</span>
      <div class="summary-plane__info">上海·浦东新区 | 5-10年 | 硕士</div>
    </div>
    <div class="company">
      <a class="company__title">云帆数科</a>
    </div>
    <div class="describtion__detail-content">
      职责描述：
      1. 主导垂直领域大语言模型预训练、指令微调与对齐工作；
      2. 设计高质量合成数据管线与自动化评测基准，提升复杂推理与结构化输出准确率；
      3. 与工程团队协作推进量化压缩与分布式推理上线，控制线上 P99 延迟。
    </div>
  </body>
</html>
"""

JOB51_HTML = """
<!doctype html>
<html>
  <head><title>推荐算法工程师 - 前程无忧</title></head>
  <body>
    <div class="cn">
      <h1>机器学习/推荐算法工程师</h1>
      <strong>30-50K</strong>
      <p class="cname"><a href="/co/99.html">极光电商</a></p>
      <p class="msg">杭州-余杭区 | 3-5年经验 | 本科</p>
    </div>
    <div class="bmsg job_msg">
      职位信息：
      1. 负责首页信息流召回、粗排与精排模型迭代，优化 CTR/CVR 与 GMV；
      2. 探索多目标学习、序列建模（DIN/DIEN/BST）及大模型特征增强在推荐场景的落地；
      3. 具备扎实的特征工程、A/B 实验分析与 Spark/Flink 大规模数据处理能力。
    </div>
  </body>
</html>
"""

LAGOU_HTML = """
<!doctype html>
<html>
  <head><title>LLM应用开发工程师 - 拉勾招聘</title></head>
  <body>
    <div class="job-name"><span class="name">LLM 应用开发工程师</span></div>
    <span class="salary">28k-45k</span>
    <div class="job_company"><em class="fl-cn">量子协作</em></div>
    <div class="work_addr">深圳 - 南山区</div>
    <div class="job-detail">
      工作职责：
      1. 设计并落地企业知识库问答与工作流编排平台，负责 Prompt 工程与 Function Calling 集成；
      2. 建立线上可观测指标，持续分析 badcase 并迭代检索增强策略。
    </div>
  </body>
</html>
"""

LIEPIN_HTML = """
<!doctype html>
<html>
  <head><title>AI基础设施与推理优化工程师 - 猎聘</title></head>
  <body>
    <div class="name-box">
      <span class="name">大模型推理优化工程师</span>
      <span class="salary">45-70k·15薪</span>
    </div>
    <div class="company-info-container"><div class="name">深蓝算力</div></div>
    <div class="job-properties"><span>北京-朝阳区</span></div>
    <div class="job-intro-container">
      <dd data-selector="job-intro-content">
        职位介绍：
        1. 负责 vLLM / TensorRT-LLM 推理引擎性能调优，提升吞吐并降低显存占用；
        2. 熟悉 CUDA、KV Cache 压缩、FP8/INT4 量化以及多机多卡并行推理架构。
      </dd>
    </div>
  </body>
</html>
"""

JSON_LD_GENERIC_HTML = """
<!doctype html>
<html>
  <head>
    <title>Staff Applied Scientist - Example Careers</title>
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        "title": "Senior LLM Application Engineer",
        "hiringOrganization": {
          "@type": "Organization",
          "name": "Acme AI Labs"
        },
        "jobLocation": {
          "@type": "Place",
          "address": {
            "@type": "PostalAddress",
            "addressLocality": "Beijing",
            "addressRegion": "Chaoyang"
          }
        },
        "baseSalary": {
          "@type": "MonetaryAmount",
          "currency": "CNY",
          "value": {
            "@type": "QuantitativeValue",
            "minValue": 40000,
            "maxValue": 65000,
            "unitText": "MONTH"
          }
        },
        "description": "<p>Build production RAG and agent workflows with strict evaluation gates.</p><p>Collaborate with product and infrastructure teams to ship reliable LLM features.</p>"
      }
    </script>
  </head>
  <body>
    <main><h1>Senior LLM Application Engineer</h1></main>
  </body>
</html>
"""


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://www.zhipin.com/job_detail/abc.html", "boss"),
        ("https://m.zhipin.com/job/123", "boss"),
        ("https://jobs.zhaopin.com/CC123.htm", "zhilian"),
        ("https://jobs.51job.com/hangzhou/12345.html", "51job"),
        ("https://www.lagou.com/wn/jobs/999.html", "lagou"),
        ("https://www.liepin.com/job/19555.shtml", "liepin"),
        ("https://careers.example.com/jobs/42", "other"),
    ],
)
def test_detect_platform(url: str, expected: str) -> None:
    assert detect_platform(url) == expected


def test_parse_boss_jd() -> None:
    result = parse_jd_html(BOSS_HTML, "https://www.zhipin.com/job_detail/abc.html")
    assert result.ok is True
    assert result.blocked_reason is None
    assert result.platform == "boss"
    assert result.title == "大模型 Agent 算法工程师"
    assert result.company == "星河智能科技"
    assert result.salary == "35-60K·16薪"
    assert result.location == "北京·海淀区"
    assert "多 Agent 编排引擎" in result.raw_text
    assert "ignore me" not in result.raw_text
    assert "请开启 JavaScript" not in result.raw_text


def test_parse_zhilian_jd() -> None:
    result = parse_jd_html(ZHILIAN_HTML, "https://jobs.zhaopin.com/CC123.htm")
    assert result.ok is True
    assert result.platform == "zhilian"
    assert result.title == "NLP 算法专家"
    assert result.company == "云帆数科"
    assert result.salary == "40-65K"
    assert "上海·浦东新区" in result.location
    assert "指令微调与对齐" in result.raw_text


def test_parse_51job_jd() -> None:
    result = parse_jd_html(JOB51_HTML, "https://jobs.51job.com/hangzhou/12345.html")
    assert result.ok is True
    assert result.platform == "51job"
    assert result.title == "机器学习/推荐算法工程师"
    assert result.company == "极光电商"
    assert result.salary == "30-50K"
    assert "杭州-余杭区" in result.location
    assert "召回、粗排与精排模型" in result.raw_text


def test_parse_lagou_and_liepin_jd() -> None:
    lagou = parse_jd_html(LAGOU_HTML, "https://www.lagou.com/wn/jobs/999.html")
    assert lagou.ok is True
    assert lagou.platform == "lagou"
    assert lagou.title == "LLM 应用开发工程师"
    assert lagou.company == "量子协作"
    assert lagou.salary == "28k-45k"
    assert "企业知识库问答" in lagou.raw_text

    liepin = parse_jd_html(LIEPIN_HTML, "https://www.liepin.com/job/19555.shtml")
    assert liepin.ok is True
    assert liepin.platform == "liepin"
    assert liepin.title == "大模型推理优化工程师"
    assert liepin.company == "深蓝算力"
    assert liepin.salary == "45-70k·15薪"
    assert "TensorRT-LLM" in liepin.raw_text


def test_parse_generic_json_ld_job_posting() -> None:
    result = parse_jd_html(JSON_LD_GENERIC_HTML, "https://careers.example.com/jobs/42")
    assert result.ok is True
    assert result.blocked_reason is None
    assert result.platform == "other"
    assert result.title == "Senior LLM Application Engineer"
    assert result.company == "Acme AI Labs"
    assert result.salary == "CNY 40000-65000/MONTH"
    assert result.location == "Beijing Chaoyang"
    assert "Build production RAG and agent workflows" in result.raw_text


@pytest.mark.parametrize(
    ("html", "url"),
    [
        (
            "<html><head><title>安全验证</title></head><body><p>请拖动滑块完成安全验证</p></body></html>",
            "https://www.zhipin.com/web/user/safe/verify-slider",
        ),
        (
            "<html><head><title>请登录 - 智联招聘</title></head><body><div>请登录后查看完整职位描述</div></body></html>",
            "https://jobs.zhaopin.com/CC123.htm",
        ),
        (
            "<html><head><title>前程无忧</title></head><body><div id='security-check'>请完成滑动验证以继续访问</div></body></html>",
            "https://jobs.51job.com/all/123.html",
        ),
        (
            "<html><body>   </body></html>",
            "https://www.zhipin.com/job_detail/empty.html",
        ),
    ],
)
def test_login_or_waf_wall_detection(html: str, url: str) -> None:
    assert detect_login_or_waf_wall(html, url) == "login_or_waf_required"
    parsed = parse_jd_html(html, url)
    assert parsed.ok is False
    assert parsed.blocked_reason == "login_or_waf_required"
    assert parsed.raw_text == ""


def test_health_endpoint_contract() -> None:
    client = TestClient(companion_app.app)
    resp = client.get("/health", headers={"Origin": "https://zzc96.github.io"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "*"
    data = resp.json()
    assert data["status"] == "ok"
    assert isinstance(data["playwright_available"], bool)
    assert data["browser_open"] is False
    assert data["current_url"] is None


def _make_mock_async_client(handler: Any) -> type[httpx.AsyncClient]:
    transport = httpx.MockTransport(handler)

    class _MockAsyncClient(httpx.AsyncClient):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            kwargs["transport"] = transport
            super().__init__(*args, **kwargs)

    return _MockAsyncClient


@pytest.mark.parametrize("bad_url", ["file:///etc/passwd", "ftp://example.com/v1", "javascript:alert(1)", "not-a-url"])
def test_llm_proxy_rejects_non_http_schemes(bad_url: str) -> None:
    client = TestClient(companion_app.app)
    resp = client.post(
        "/api/llm/proxy",
        json={"api_base_url": bad_url, "api_key": "sk-test", "payload": {"model": "demo"}},
    )
    assert resp.status_code == 400


def test_llm_proxy_forwards_valid_request(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("authorization")
        captured["body"] = request.content.decode("utf-8")
        return httpx.Response(
            200,
            json={"id": "chatcmpl-1", "choices": [{"message": {"role": "assistant", "content": "ok"}}]},
        )

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)
    resp = client.post(
        "/api/llm/proxy",
        json={
            "api_base_url": "https://api.deepseek.com/v1/",
            "api_key": "sk-secret",
            "payload": {"model": "deepseek-chat", "messages": [{"role": "user", "content": "hi"}]},
        },
    )

    assert resp.status_code == 200
    assert captured["url"] == "https://api.deepseek.com/v1/chat/completions"
    assert captured["auth"] == "Bearer sk-secret"
    assert '"deepseek-chat"' in captured["body"]
    assert resp.json()["id"] == "chatcmpl-1"


def test_llm_proxy_omits_auth_when_api_key_empty(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["auth"] = request.headers.get("authorization")
        return httpx.Response(200, json={"ok": True})

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)
    resp = client.post(
        "/api/llm/proxy",
        json={"api_base_url": "http://127.0.0.1:11434/v1", "api_key": "", "payload": {"model": "qwen2.5"}},
    )
    assert resp.status_code == 200
    assert captured["auth"] is None


def test_fetch_jd_url_success(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=BOSS_HTML, request=request)

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)
    resp = client.post("/api/jd/fetch-url", json={"url": "https://www.zhipin.com/job_detail/abc.html"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert data["platform"] == "boss"
    assert data["title"] == "大模型 Agent 算法工程师"
    assert data["company"] == "星河智能科技"
    assert data["blocked_reason"] is None


@pytest.mark.parametrize("status_code", [401, 403, 429])
def test_fetch_jd_url_blocked_http_status(monkeypatch: pytest.MonkeyPatch, status_code: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, text="Forbidden", request=request)

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)
    resp = client.post("/api/jd/fetch-url", json={"url": "https://www.zhipin.com/job_detail/blocked.html"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is False
    assert data["platform"] == "boss"
    assert data["blocked_reason"] == "login_or_waf_required"


def test_fetch_jd_url_rejects_non_http_scheme() -> None:
    client = TestClient(companion_app.app)
    resp = client.post("/api/jd/fetch-url", json={"url": "file:///etc/hosts"})
    assert resp.status_code == 400


def test_browser_extract_when_no_browser_open() -> None:
    client = TestClient(companion_app.app)
    resp = client.post("/api/jd/browser/extract")
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is False
    assert data["blocked_reason"] == "browser_not_open"


def test_browser_open_without_playwright_and_close(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(companion_app.browser_manager, "is_playwright_available", lambda: False)
    client = TestClient(companion_app.app)

    open_resp = client.post("/api/jd/browser/open", json={"url": "https://www.zhipin.com"})
    assert open_resp.status_code == 200
    open_data = open_resp.json()
    assert open_data["ok"] is False
    assert open_data["browser_open"] is False
    assert "Playwright" in open_data["message"]

    close_resp = client.post("/api/jd/browser/close")
    assert close_resp.status_code == 200
    close_data = close_resp.json()
    assert close_data["ok"] is True
    assert close_data["browser_open"] is False


def test_private_network_access_preflight_header() -> None:
    client = TestClient(companion_app.app)
    resp = client.options(
        "/health",
        headers={
            "Origin": "https://zzc96.github.io",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "*"
    assert resp.headers.get("access-control-allow-private-network") == "true"


def test_llm_models_proxy_forwards_request(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, object] = {}

    class DummyClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        async def __aenter__(self) -> DummyClient:
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        async def get(self, url: str, headers: dict[str, str] | None = None) -> httpx.Response:
            captured["url"] = url
            captured["headers"] = headers or {}
            return httpx.Response(
                200,
                json={"data": [{"id": "deepseek/deepseek-chat"}]},
                request=httpx.Request("GET", url),
            )

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", DummyClient)
    client = TestClient(companion_app.app)
    resp = client.post(
        "/api/llm/models",
        json={"api_base_url": "http://127.0.0.1:3425/v1/", "api_key": "magpie"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"data": [{"id": "deepseek/deepseek-chat"}]}
    assert captured["url"] == "http://127.0.0.1:3425/v1/models"
    assert captured["headers"] == {"Authorization": "Bearer magpie"}


def test_zero_deps_proxy_end_to_end() -> None:
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    import proxy_zero_deps

    class FakeMagpieHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:
            return

        def do_GET(self) -> None:
            body = json.dumps({"data": [{"id": "workbuddy/claude-sonnet"}]}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or "0")
            raw_req = self.rfile.read(length)
            req_json = json.loads(raw_req.decode("utf-8") or "{}")
            if req_json.get("stream") is True:
                sse = (
                    'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'
                    'data: {"choices":[{"delta":{"content":"，面试官"}}]}\n\n'
                    "data: [DONE]\n\n"
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Content-Length", str(len(sse)))
                self.end_headers()
                self.wfile.write(sse)
                return

            body = json.dumps(
                {"choices": [{"message": {"content": "OK"}}]}
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    upstream = ThreadingHTTPServer(("127.0.0.1", 0), FakeMagpieHandler)
    proxy = ThreadingHTTPServer(("127.0.0.1", 0), proxy_zero_deps.CompanionProxyHandler)
    t1 = threading.Thread(target=upstream.serve_forever, daemon=True)
    t2 = threading.Thread(target=proxy.serve_forever, daemon=True)
    t1.start()
    t2.start()

    try:
        upstream_base = f"http://127.0.0.1:{upstream.server_address[1]}/v1"
        proxy_base = f"http://127.0.0.1:{proxy.server_address[1]}"

        health = httpx.get(f"{proxy_base}/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        preflight = httpx.options(
            f"{proxy_base}/api/llm/models",
            headers={
                "Origin": "https://zzc96.github.io",
                "Access-Control-Request-Private-Network": "true",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "*"
        assert preflight.headers.get("access-control-allow-private-network") == "true"

        models_resp = httpx.post(
            f"{proxy_base}/api/llm/models",
            json={"api_base_url": upstream_base, "api_key": "magpie"},
        )
        assert models_resp.status_code == 200
        assert models_resp.json() == {"data": [{"id": "workbuddy/claude-sonnet"}]}

        chat_resp = httpx.post(
            f"{proxy_base}/api/llm/proxy",
            json={
                "api_base_url": upstream_base,
                "api_key": "magpie",
                "payload": {"model": "workbuddy/claude-sonnet", "messages": []},
            },
        )
        assert chat_resp.status_code == 200
        assert chat_resp.json()["choices"][0]["message"]["content"] == "OK"

        stream_resp = httpx.post(
            f"{proxy_base}/api/llm/proxy",
            json={
                "api_base_url": upstream_base,
                "api_key": "magpie",
                "payload": {"model": "workbuddy/claude-sonnet", "messages": [], "stream": True},
            },
        )
        assert stream_resp.status_code == 200
        assert "text/event-stream" in stream_resp.headers.get("content-type", "")
        assert "你好" in stream_resp.text
        assert "，面试官" in stream_resp.text
        assert "[DONE]" in stream_resp.text
    finally:
        proxy.shutdown()
        upstream.shutdown()
        proxy.server_close()
        upstream.server_close()


def test_docs_fetch_url_normalization_and_html_extraction() -> None:
    rewritten = companion_app.normalize_doc_url(
        "https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go"
    )
    assert (
        rewritten
        == "https://raw.githubusercontent.com/infiniflow/ragflow/main/internal/service/nlp/reranker.go"
    )

    sample_doc_html = """
    <!doctype html>
    <html>
      <head>
        <title>Hybrid Search | RAGFlow Docs</title>
        <script>console.log("ignore");</script>
      </head>
      <body>
        <nav><a href="/">Home</a></nav>
        <main>
          <h1>Hybrid Search and Rerank</h1>
          <p>RAGFlow combines weighted keyword similarity and vector cosine similarity using 0.7 * tsim + 0.3 * vsim.</p>
          <pre>sim = 0.7 * tsim + 0.3 * vsim + pagerank</pre>
        </main>
        <footer>Copyright</footer>
      </body>
    </html>
    """
    title, extracted = companion_app.extract_doc_text(
        sample_doc_html, "text/html; charset=utf-8", "https://ragflow.io/docs/hybrid_search"
    )
    assert title == "Hybrid Search | RAGFlow Docs"
    assert "Hybrid Search and Rerank" in extracted
    assert "0.7 * tsim + 0.3 * vsim" in extracted
    assert 'console.log("ignore")' not in extracted
    assert "Copyright" not in extracted


def test_docs_fetch_endpoint_handles_html_and_github_blob(monkeypatch: pytest.MonkeyPatch) -> None:
    captured_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_urls.append(str(request.url))
        if "raw.githubusercontent.com" in str(request.url):
            return httpx.Response(
                200,
                text="package nlp\n// NormalizeRerankScores preserves [0,1] logits\n",
                headers={"Content-Type": "text/plain; charset=utf-8"},
                request=request,
            )
        return httpx.Response(
            200,
            text=(
                "<html><head><title>DeepDoc Pipeline</title></head>"
                "<body><article><h1>DeepDoc</h1><p>ONNX Runtime YOLOv10 layout and table structure recognition pipeline for PDF parsing.</p></article></body></html>"
            ),
            headers={"Content-Type": "text/html; charset=utf-8"},
            request=request,
        )

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)

    gh_resp = client.post(
        "/api/docs/fetch",
        json={"url": "https://github.com/infiniflow/ragflow/blob/main/internal/service/nlp/reranker.go"},
    )
    assert gh_resp.status_code == 200
    gh_data = gh_resp.json()
    assert gh_data["ok"] is True
    assert gh_data["resolved_url"] == "https://raw.githubusercontent.com/infiniflow/ragflow/main/internal/service/nlp/reranker.go"
    assert "NormalizeRerankScores" in gh_data["content"]

    doc_resp = client.post(
        "/api/docs/fetch",
        json={"url": "https://ragflow.io/docs/deepdoc"},
    )
    assert doc_resp.status_code == 200
    doc_data = doc_resp.json()
    assert doc_data["ok"] is True
    assert doc_data["title"] == "DeepDoc Pipeline"
    assert "YOLOv10" in doc_data["content"]
    assert captured_urls[0].startswith("https://raw.githubusercontent.com/")


def test_zero_deps_proxy_docs_fetch_end_to_end() -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    import proxy_zero_deps

    assert (
        proxy_zero_deps._normalize_doc_url(
            "https://github.com/infiniflow/ragflow/blob/main/internal/agent/canvas/scheduler.go"
        )
        == "https://raw.githubusercontent.com/infiniflow/ragflow/main/internal/agent/canvas/scheduler.go"
    )

    class FakeDocsServer(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:
            return

        def do_GET(self) -> None:
            html = (
                "<!doctype html><html><head><title>Eino Workflow</title></head>"
                "<body><nav>Sidebar</nav><main><h1>Canvas Scheduler</h1>"
                "<p>Compiles canvas DSL directly into CloudWeGo Eino compose.Workflow.</p>"
                "</main></body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)

    docs_srv = ThreadingHTTPServer(("127.0.0.1", 0), FakeDocsServer)
    proxy_srv = ThreadingHTTPServer(("127.0.0.1", 0), proxy_zero_deps.CompanionProxyHandler)
    threading.Thread(target=docs_srv.serve_forever, daemon=True).start()
    threading.Thread(target=proxy_srv.serve_forever, daemon=True).start()

    try:
        doc_url = f"http://127.0.0.1:{docs_srv.server_address[1]}/docs/eino"
        proxy_base = f"http://127.0.0.1:{proxy_srv.server_address[1]}"
        resp = httpx.post(f"{proxy_base}/api/docs/fetch", json={"url": doc_url})
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert data["title"] == "Eino Workflow"
        assert "compose.Workflow" in data["content"]
        assert "Sidebar" not in data["content"]
    finally:
        proxy_srv.shutdown()
        docs_srv.shutdown()
        proxy_srv.server_close()
        docs_srv.server_close()


def test_docs_discover_two_hop_sidebar_and_batch_fetch(monkeypatch: pytest.MonkeyPatch) -> None:
    pages = {
        "https://docs.example.com": (
            '<!doctype html><html><head><title>Example Framework</title></head><body>'
            '<header><a href="/docs/">文档</a>'
            '<a href="https://github.com/acme/example-rag">GitHub</a></header>'
            '<main><a href="/docs/03-features/07-agent">了解更多</a></main></body></html>'
        ),
        "https://docs.example.com/docs/": (
            '<!doctype html><html><head><title>Docs Home</title></head><body>'
            '<main><a href="/docs/02-architecture/01-overview">总体架构</a>'
            '<a href="/docs/03-features/07-agent">Agent 引擎</a></main></body></html>'
        ),
        "https://docs.example.com/docs/02-architecture/01-overview": (
            '<!doctype html><html><head><title>总体架构</title></head><body>'
            '<aside><nav>'
            '<a href="/docs/02-architecture/01-overview">总体架构</a>'
            '<a href="/docs/02-architecture/02-backend-design">下一篇 Go 后端设计</a>'
            '<a href="/docs/02-architecture/04-rag-pipeline">检索问答全流程</a>'
            '<a href="/docs/03-features/04-chunking">分块策略</a>'
            '<a href="/docs/03-features/07-agent">Agent 引擎</a>'
            '<a href="/docs/03-features/08-mcp">MCP 集成</a>'
            '<a href="/docs/03-features/23-memory">跨会话长期记忆</a>'
            '<a href="/docs/03-features/22-skills-sandbox">技能与沙箱</a>'
            '</nav></aside>'
            '<main><h1>总体架构</h1><p>基于分层 Pipeline 串联文档解析、分块、向量/BM25 检索与 Agent 推理。</p></main>'
            '</body></html>'
        ),
        "https://docs.example.com/docs/03-features/07-agent": (
            '<!doctype html><html><head><title>Agent 引擎</title></head><body>'
            '<main><h1>Agent 引擎</h1><p>支持 ReAct 推理循环、工具调用、子智能体委派与执行权限审批。</p></main>'
            '</body></html>'
        ),
        "https://docs.example.com/docs/03-features/23-memory": (
            '<!doctype html><html><head><title>跨会话长期记忆</title></head><body>'
            '<main><h1>跨会话长期记忆</h1><p>自动提取用户偏好事实并按置信度与时间衰减检索。</p></main>'
            '</body></html>'
        ),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        body = pages.get(url) or pages.get(url.rstrip("/"))
        if body is None:
            return httpx.Response(404, text="Not Found", request=request)
        return httpx.Response(200, text=body, headers={"Content-Type": "text/html; charset=utf-8"}, request=request)

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)

    discover_resp = client.post("/api/docs/discover", json={"url": "https://docs.example.com/"})
    assert discover_resp.status_code == 200
    d = discover_resp.json()
    assert d["ok"] is True
    assert d["github_repo_url"] == "https://github.com/acme/example-rag"
    assert d["total_discovered"] == 8
    discovered_paths = {p["path"]: p for p in d["pages"]}
    assert "/docs/03-features/23-memory" in discovered_paths
    assert "/docs/03-features/04-chunking" in discovered_paths
    # Sidebar clean title must replace generic CTA "了解更多" and strip "下一篇 "
    assert discovered_paths["/docs/03-features/07-agent"]["title"] == "Agent 引擎"
    assert discovered_paths["/docs/02-architecture/02-backend-design"]["title"] == "Go 后端设计"

    batch_resp = client.post(
        "/api/docs/fetch-batch",
        json={
            "urls": [
                "https://docs.example.com/docs/02-architecture/01-overview",
                "https://docs.example.com/docs/03-features/07-agent",
                "https://docs.example.com/docs/03-features/23-memory",
            ],
            "max_total_chars": 15000,
        },
    )
    assert batch_resp.status_code == 200
    b = batch_resp.json()
    assert b["ok"] is True
    assert len(b["fetched_pages"]) == 3
    assert "=== PAGE: 总体架构" in b["content"]
    assert "ReAct 推理循环" in b["content"]
    assert "时间衰减检索" in b["content"]


def test_zero_deps_proxy_discover_and_batch_end_to_end() -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    import proxy_zero_deps

    class FakePortal(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:
            return

        def do_GET(self) -> None:
            routes = {
                "/": '<html><head><title>Portal</title></head><body><a href="/docs/">文档</a><a href="https://github.com/acme/portal-ai">GitHub</a></body></html>',
                "/docs/": '<html><head><title>Docs</title></head><body><a href="/docs/guide/arch">系统架构</a></body></html>',
                "/docs/guide/arch": (
                    '<html><head><title>系统架构</title></head><body>'
                    '<aside><a href="/docs/guide/arch">系统架构</a><a href="/docs/guide/memory">记忆系统</a><a href="/docs/guide/agent">Agent 编排</a></aside>'
                    '<main><h1>系统架构</h1><p>核心编排引擎与状态管理。</p></main></body></html>'
                ),
                "/docs/guide/memory": '<html><head><title>记忆系统</title></head><body><main><h1>记忆系统</h1><p>持久化事实抽取与检索。</p></main></body></html>',
                "/docs/guide/agent": '<html><head><title>Agent 编排</title></head><body><main><h1>Agent 编排</h1><p>多智能体委派与工具治理。</p></main></body></html>',
            }
            html = routes.get(self.path)
            if not html:
                self.send_response(404)
                self.end_headers()
                return
            body = html.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    portal_srv = ThreadingHTTPServer(("127.0.0.1", 0), FakePortal)
    proxy_srv = ThreadingHTTPServer(("127.0.0.1", 0), proxy_zero_deps.CompanionProxyHandler)
    threading.Thread(target=portal_srv.serve_forever, daemon=True).start()
    threading.Thread(target=proxy_srv.serve_forever, daemon=True).start()

    try:
        portal_base = f"http://127.0.0.1:{portal_srv.server_address[1]}"
        proxy_base = f"http://127.0.0.1:{proxy_srv.server_address[1]}"

        disc = httpx.post(f"{proxy_base}/api/docs/discover", json={"url": f"{portal_base}/"})
        assert disc.status_code == 200
        dd = disc.json()
        assert dd["ok"] is True
        assert dd["github_repo_url"] == "https://github.com/acme/portal-ai"
        assert dd["total_discovered"] == 3

        batch = httpx.post(
            f"{proxy_base}/api/docs/fetch-batch",
            json={"urls": [f"{portal_base}/docs/guide/arch", f"{portal_base}/docs/guide/memory"]},
        )
        assert batch.status_code == 200
        bd = batch.json()
        assert bd["ok"] is True
        assert len(bd["fetched_pages"]) == 2
        assert "核心编排引擎" in bd["content"]
        assert "持久化事实抽取" in bd["content"]
    finally:
        proxy_srv.shutdown()
        portal_srv.shutdown()
        proxy_srv.server_close()
        portal_srv.server_close()


def test_docs_discover_github_pages_multi_section_rl_site(monkeypatch: pytest.MonkeyPatch) -> None:
    pages = {
        "https://orgname.github.io/agentic-rl-lab/": (
            '<!doctype html><html><head><title>Agentic RL Lab</title></head><body>'
            '<nav><a href="/agentic-rl-lab/guide/pytrio">开始阅读</a>'
            '<a href="/agentic-rl-lab/experiments/grpo">GRPO 实战</a></nav>'
            '</body></html>'
        ),
        # Deliberately no trailing-slash route for /guide/pytrio/ to ensure Hop 1 probes exact URL first
        "https://orgname.github.io/agentic-rl-lab/guide/pytrio": (
            '<!doctype html><html><head><title>PyTrio 架构 | Agentic RL Lab</title></head><body>'
            '<aside><nav>'
            '<a href="/agentic-rl-lab/guide/pytrio">PyTrio 框架</a>'
            '<a href="/agentic-rl-lab/guide/grpo-dapo-gspo">GRPO / DAPO / GSPO 算法演进</a>'
            '<a href="/agentic-rl-lab/experiments/grpo">GRPO 算法原理与实现</a>'
            '<a href="/agentic-rl-lab/experiments/dapo">DAPO 动态采样与 Clip-Higher</a>'
            '<a href="/agentic-rl-lab/experiments/gspo">GSPO 序列级重要性采样</a>'
            '<a href="/agentic-rl-lab/experiments/loss-functions">RL 损失函数全解析</a>'
            '<a href="/agentic-rl-lab/experiments/search-r1">Search-R1 多轮检索推理</a>'
            '<a href="/agentic-rl-lab/experiments/retool">ReTool 工具调用强化学习</a>'
            '<a href="/agentic-rl-lab/en/guide/grpo-dapo-gspo">GRPO DAPO GSPO EN</a>'
            '</nav></aside>'
            '<main><h1>PyTrio</h1><p>轻量化 Agentic RL 训练框架。</p></main>'
            '</body></html>'
        ),
        "https://orgname.github.io/agentic-rl-lab/experiments/grpo": (
            '<!doctype html><html><head><title>GRPO | Agentic RL Lab</title></head><body>'
            '<main><h1>GRPO</h1><p>组相对策略优化与无 Critic 优势估计。</p></main>'
            '</body></html>'
        ),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        body = pages.get(url)
        if body is None:
            return httpx.Response(404, text="Not Found", request=request)
        return httpx.Response(200, text=body, headers={"Content-Type": "text/html; charset=utf-8"}, request=request)

    monkeypatch.setattr(companion_app.httpx, "AsyncClient", _make_mock_async_client(handler))
    client = TestClient(companion_app.app)

    resp = client.post("/api/docs/discover", json={"url": "https://orgname.github.io/agentic-rl-lab/"})
    assert resp.status_code == 200
    d = resp.json()
    assert d["ok"] is True
    assert d["github_repo_url"] == "https://github.com/orgname/agentic-rl-lab"
    by_path = {p["path"]: p for p in d["pages"]}
    assert "/agentic-rl-lab/guide/grpo-dapo-gspo" in by_path
    assert "/agentic-rl-lab/experiments/grpo" in by_path
    assert "/agentic-rl-lab/experiments/dapo" in by_path
    assert "/agentic-rl-lab/experiments/gspo" in by_path
    assert "/agentic-rl-lab/experiments/loss-functions" in by_path
    assert "/agentic-rl-lab/experiments/search-r1" in by_path
    assert "/agentic-rl-lab/experiments/retool" in by_path
    # Base prefix "/agentic-rl-lab/" must not cause RL pages to be misclassified as multi_agent
    assert by_path["/agentic-rl-lab/experiments/grpo"]["category"] == "rl_training"
    assert by_path["/agentic-rl-lab/experiments/dapo"]["category"] == "rl_training"
    assert by_path["/agentic-rl-lab/guide/grpo-dapo-gspo"]["category"] == "rl_training"
    # Primary Chinese page must outrank /en/ duplicate
    assert (
        by_path["/agentic-rl-lab/guide/grpo-dapo-gspo"]["score"]
        > by_path["/agentic-rl-lab/en/guide/grpo-dapo-gspo"]["score"]
    )






