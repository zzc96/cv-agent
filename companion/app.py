from __future__ import annotations

import asyncio
import inspect
import io
import os
import re
import subprocess
import zipfile
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import quote, urlparse

from bs4 import BeautifulSoup
import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from browser_session import BrowserSessionManager
from docs_crawler import discover_docs_site_async
from parsers import detect_platform, parse_jd_html
from schemas import (
    BrowserOpenRequest,
    BrowserStateResponse,
    DocsBatchFetchRequest,
    DocsBatchFetchResponse,
    DocsBatchPageItem,
    DocsDiscoverPage,
    DocsDiscoverResponse,
    DocsFetchResponse,
    FetchUrlRequest,
    GithubRepoTreeRequest,
    GithubRepoTreeResponse,
    HealthResponse,
    JdExtractResponse,
    LlmModelsProxyRequest,
    LlmProxyRequest,
)

DEFAULT_FETCH_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
}

browser_manager = BrowserSessionManager()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    try:
        yield
    finally:
        await browser_manager.close()


app = FastAPI(
    title="cv-agent Companion",
    version="0.1.0",
    lifespan=lifespan,
)

_cors_kwargs: dict[str, Any] = {
    "allow_origins": ["*"],
    "allow_credentials": False,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
_has_native_pna = "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters
if _has_native_pna:
    _cors_kwargs["allow_private_network"] = True

app.add_middleware(CORSMiddleware, **_cors_kwargs)

if not _has_native_pna:

    @app.middleware("http")
    async def add_private_network_header(request: Any, call_next: Any) -> Any:
        response = await call_next(request)
        if request.headers.get("access-control-request-private-network") == "true":
            response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response


def validate_http_url(url: str) -> str:
    cleaned = url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(
            status_code=400,
            detail="Invalid URL: only http:// and https:// URLs with a valid host are allowed.",
        )
    return cleaned


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    state = browser_manager.status()
    return HealthResponse(
        status="ok",
        playwright_available=state["playwright_available"],
        browser_open=state["browser_open"],
        current_url=state["current_url"],
    )


@app.post("/api/llm/proxy")
async def llm_proxy(request: LlmProxyRequest) -> Any:
    base_url = validate_http_url(request.api_base_url).rstrip("/")
    target_url = f"{base_url}/chat/completions"

    headers = {"Content-Type": "application/json"}
    api_key = request.api_key.strip()
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    if request.payload.get("stream") is True:
        headers["Accept"] = "text/event-stream"
        headers["Accept-Encoding"] = "identity"
        client = httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=20.0))
        try:
            upstream_cm = client.stream("POST", target_url, headers=headers, json=request.payload)
            upstream = await upstream_cm.__aenter__()
        except httpx.RequestError as exc:
            await client.aclose()
            return JSONResponse(
                status_code=502,
                content={"error": {"message": f"Upstream LLM request failed: {exc}"}},
            )

        if upstream.status_code >= 400:
            raw_err = await upstream.aread()
            status_code = upstream.status_code
            await upstream_cm.__aexit__(None, None, None)
            await client.aclose()
            try:
                body = httpx.Response(status_code, content=raw_err).json()
            except ValueError:
                body = {"error": {"message": raw_err.decode("utf-8", errors="replace") or f"Upstream returned HTTP {status_code}"}}
            return JSONResponse(status_code=status_code, content=body)

        async def event_stream() -> AsyncIterator[bytes]:
            try:
                async for chunk in upstream.aiter_bytes():
                    if chunk:
                        yield chunk
            finally:
                await upstream_cm.__aexit__(None, None, None)
                await client.aclose()

        return StreamingResponse(
            event_stream(),
            status_code=upstream.status_code,
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    try:
        async with httpx.AsyncClient(timeout=240.0) as client:
            upstream = await client.post(target_url, headers=headers, json=request.payload)
    except httpx.RequestError as exc:
        return JSONResponse(
            status_code=502,
            content={"error": {"message": f"Upstream LLM request failed: {exc}"}},
        )

    try:
        body = upstream.json()
    except ValueError:
        body = {"error": {"message": upstream.text or f"Upstream returned HTTP {upstream.status_code}"}}

    return JSONResponse(status_code=upstream.status_code, content=body)


@app.post("/api/llm/models")
async def llm_models_proxy(request: LlmModelsProxyRequest) -> JSONResponse:
    base_url = validate_http_url(request.api_base_url).rstrip("/")
    target_url = f"{base_url}/models"

    headers: dict[str, str] = {}
    api_key = request.api_key.strip()
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            upstream = await client.get(target_url, headers=headers)
    except httpx.RequestError as exc:
        return JSONResponse(
            status_code=502,
            content={"error": {"message": f"Upstream models request failed: {exc}"}},
        )

    try:
        body = upstream.json()
    except ValueError:
        body = {"error": {"message": upstream.text or f"Upstream returned HTTP {upstream.status_code}"}}

    return JSONResponse(status_code=upstream.status_code, content=body)


@app.post("/api/jd/fetch-url", response_model=JdExtractResponse)
async def fetch_jd_url(request: FetchUrlRequest) -> JdExtractResponse:
    target_url = validate_http_url(request.url)

    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=15.0,
            headers=DEFAULT_FETCH_HEADERS,
        ) as client:
            response = await client.get(target_url)
    except httpx.RequestError:
        return JdExtractResponse(
            ok=False,
            platform=detect_platform(target_url),
            source_url=target_url,
            title="",
            company="",
            salary="",
            location="",
            raw_text="",
            blocked_reason="network_error",
        )

    final_url = str(response.url) if response.url else target_url
    platform = detect_platform(final_url)

    if response.status_code in (401, 403, 429):
        return JdExtractResponse(
            ok=False,
            platform=platform,
            source_url=final_url,
            title="",
            company="",
            salary="",
            location="",
            raw_text="",
            blocked_reason="login_or_waf_required",
        )

    if response.status_code >= 400:
        return JdExtractResponse(
            ok=False,
            platform=platform,
            source_url=final_url,
            title="",
            company="",
            salary="",
            location="",
            raw_text="",
            blocked_reason=f"http_{response.status_code}",
        )

    return parse_jd_html(response.text, final_url)


@app.post("/api/jd/browser/open", response_model=BrowserStateResponse)
async def open_browser(request: BrowserOpenRequest) -> BrowserStateResponse:
    target_url = validate_http_url(request.url) if request.url else None
    return await browser_manager.open(target_url)


@app.post("/api/jd/browser/extract", response_model=JdExtractResponse)
async def extract_browser_jd() -> JdExtractResponse:
    return await browser_manager.extract_current_page()


@app.post("/api/jd/browser/close", response_model=BrowserStateResponse)
async def close_browser() -> BrowserStateResponse:
    return await browser_manager.close()


_GITHUB_BLOB_RE = re.compile(r"^https?://github\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$", re.I)
_MAX_DOC_CHARS = 18000


def normalize_doc_url(url: str) -> str:
    cleaned = validate_http_url(url)
    match = _GITHUB_BLOB_RE.match(cleaned)
    if match:
        owner, repo, ref, file_path = match.groups()
        return f"https://raw.githubusercontent.com/{owner}/{repo}/{ref}/{file_path}"
    return cleaned


def extract_doc_text(raw_body: str, content_type: str, fallback_url: str) -> tuple[str, str]:
    lower_ct = (content_type or "").lower()
    is_html = "text/html" in lower_ct or raw_body.lstrip()[:64].lower().startswith(("<!doctype html", "<html"))
    if not is_html:
        heading = re.search(r"^#\s+(.+)$", raw_body, re.M)
        title = heading.group(1).strip() if heading else urlparse(fallback_url).path.rsplit("/", 1)[-1] or "官方文档"
        return title, raw_body.strip()

    soup = BeautifulSoup(raw_body, "html.parser")
    title = soup.title.get_text(" ", strip=True) if soup.title else ""
    for tag in soup.find_all(["script", "style", "noscript", "nav", "header", "footer", "aside", "svg"]):
        tag.decompose()

    root = soup.find("article") or soup.find("main") or soup.body or soup
    lines: list[str] = []
    for elem in root.find_all(["h1", "h2", "h3", "h4", "p", "li", "pre", "tr"]):
        if elem.find_parent(["pre"]) and elem.name != "pre":
            continue
        text = elem.get_text(" ", strip=True)
        if not text:
            continue
        if elem.name in ("h1", "h2"):
            lines.append(f"\n## {text}")
        elif elem.name in ("h3", "h4"):
            lines.append(f"\n### {text}")
        elif elem.name == "pre":
            lines.append(f"\n```\n{elem.get_text().strip()}\n```")
        else:
            lines.append(text)

    extracted = "\n".join(lines).strip()
    if len(extracted) < 80:
        extracted = root.get_text("\n", strip=True)
    extracted = re.sub(r"\n{3,}", "\n\n", extracted).strip()
    return title or urlparse(fallback_url).netloc, extracted


@app.post("/api/docs/fetch", response_model=DocsFetchResponse)
async def fetch_official_docs(request: FetchUrlRequest) -> DocsFetchResponse:
    original_url = validate_http_url(request.url)
    resolved_url = normalize_doc_url(original_url)

    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=20.0,
            headers=DEFAULT_FETCH_HEADERS,
        ) as client:
            response = await client.get(resolved_url)
    except httpx.RequestError as exc:
        return DocsFetchResponse(
            ok=False,
            url=original_url,
            resolved_url=resolved_url,
            title="",
            content="",
            error=f"抓取官方文档失败：{exc}",
        )

    if response.status_code >= 400:
        return DocsFetchResponse(
            ok=False,
            url=original_url,
            resolved_url=str(response.url) if response.url else resolved_url,
            title="",
            content="",
            error=f"目标文档返回 HTTP {response.status_code}",
        )

    content_type = response.headers.get("content-type", "text/plain")
    title, extracted = extract_doc_text(response.text, content_type, original_url)
    if not extracted:
        return DocsFetchResponse(
            ok=False,
            url=original_url,
            resolved_url=str(response.url) if response.url else resolved_url,
            title=title,
            content="",
            content_type=content_type,
            error="未能从该页面提取到有效正文内容（可能为纯前端渲染页），请直接粘贴文档正文或改用 GitHub 源码/Markdown 链接。",
        )

    truncated = len(extracted) > _MAX_DOC_CHARS
    return DocsFetchResponse(
        ok=True,
        url=original_url,
        resolved_url=str(response.url) if response.url else resolved_url,
        title=title,
        content=extracted[:_MAX_DOC_CHARS],
        content_type=content_type,
        truncated=truncated,
        error=None,
    )


@app.post("/api/docs/discover", response_model=DocsDiscoverResponse)
async def discover_official_docs(request: FetchUrlRequest) -> DocsDiscoverResponse:
    target_url = validate_http_url(request.url)

    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=15.0,
        headers=DEFAULT_FETCH_HEADERS,
    ) as client:

        async def _async_fetch(url: str) -> tuple[int, str, str, str]:
            try:
                resp = await client.get(url)
                return (
                    resp.status_code,
                    str(resp.url) if resp.url else url,
                    resp.headers.get("content-type", ""),
                    resp.text,
                )
            except httpx.RequestError:
                return 599, url, "", ""

        result = await discover_docs_site_async(target_url, _async_fetch, max_pages=80)

    return DocsDiscoverResponse(
        ok=bool(result["ok"]),
        url=str(result["url"]),
        site_title=str(result.get("site_title") or ""),
        docs_entry_url=result.get("docs_entry_url"),
        github_repo_url=result.get("github_repo_url"),
        total_discovered=int(result.get("total_discovered") or 0),
        pages=[DocsDiscoverPage(**p) for p in result.get("pages", [])],
        error=result.get("error"),
    )


@app.post("/api/docs/fetch-batch", response_model=DocsBatchFetchResponse)
async def fetch_official_docs_batch(request: DocsBatchFetchRequest) -> DocsBatchFetchResponse:
    raw_urls = [u.strip() for u in request.urls if isinstance(u, str) and u.strip()][:12]
    if not raw_urls:
        return DocsBatchFetchResponse(ok=False, error="请至少提供 1 个文档 URL。")

    validated: list[tuple[str, str]] = []
    for raw in raw_urls:
        orig = validate_http_url(raw)
        validated.append((orig, normalize_doc_url(orig)))

    max_total = max(4000, min(60000, int(request.max_total_chars or 32000)))
    per_page_budget = max(2500, max_total // len(validated))

    sem = asyncio.Semaphore(5)

    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=18.0,
        headers=DEFAULT_FETCH_HEADERS,
    ) as client:

        async def _fetch_one(orig: str, resolved: str) -> tuple[str, str, str] | None:
            async with sem:
                try:
                    resp = await client.get(resolved)
                except httpx.RequestError:
                    return None
                if resp.status_code >= 400:
                    return None
                ct = resp.headers.get("content-type", "text/plain")
                title, extracted = extract_doc_text(resp.text, ct, orig)
                if not extracted:
                    return None
                return orig, title, extracted

        results = await asyncio.gather(*(_fetch_one(o, r) for o, r in validated))

    fetched_pages: list[DocsBatchPageItem] = []
    sections: list[str] = []
    truncated = False

    for entry in results:
        if entry is None:
            continue
        orig_url, title, extracted = entry
        if len(extracted) > per_page_budget:
            truncated = True
        snippet = extracted[:per_page_budget].strip()
        fetched_pages.append(DocsBatchPageItem(url=orig_url, title=title, chars=len(snippet)))
        sections.append(f"=== PAGE: {title} (URL: {orig_url}) ===\n{snippet}")

    if not sections:
        return DocsBatchFetchResponse(
            ok=False,
            error="批量拉取的页面均未提取到有效正文内容，请改选其他页面或切换到关联 GitHub 源码仓扫描。",
        )

    combined = "\n\n".join(sections)
    if len(combined) > max_total + 2000:
        truncated = True
        combined = combined[: max_total + 2000]

    return DocsBatchFetchResponse(
        ok=True,
        fetched_pages=fetched_pages,
        content=combined,
        truncated=truncated,
        error=None,
    )


def _resolve_local_github_token(explicit_token: str) -> str:
    cleaned = explicit_token.strip()
    if cleaned:
        return cleaned
    for env_key in ("GITHUB_TOKEN", "GH_TOKEN"):
        val = os.environ.get(env_key, "").strip()
        if val:
            return val
    try:
        proc = subprocess.run(
            ["gh", "auth", "token"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=3,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
    except Exception:
        pass
    return ""


@app.post("/api/github/repo-tree", response_model=GithubRepoTreeResponse)
async def fetch_github_repo_tree(request: GithubRepoTreeRequest) -> GithubRepoTreeResponse:
    owner = request.owner.strip()
    repo = request.repo.strip()
    requested_branch = request.branch.strip()
    if not re.match(r"^[A-Za-z0-9_.-]+$", owner) or not re.match(r"^[A-Za-z0-9_.-]+$", repo):
        raise HTTPException(status_code=400, detail="Invalid GitHub owner or repo name.")

    token = _resolve_local_github_token(request.token)
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "cv-agent-companion",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    status = 0
    async with httpx.AsyncClient(follow_redirects=True, timeout=22.0) as client:
        try:
            meta_resp = await client.get(f"https://api.github.com/repos/{owner}/{repo}", headers=headers)
            status = meta_resp.status_code
            if status == 200:
                meta = meta_resp.json()
                branch = requested_branch or str(meta.get("default_branch") or "main")
                tree_resp = await client.get(
                    f"https://api.github.com/repos/{owner}/{repo}/git/trees/{quote(branch, safe='')}?recursive=1",
                    headers=headers,
                )
                if tree_resp.status_code == 200:
                    tree_data = tree_resp.json()
                    paths = [
                        str(entry.get("path"))
                        for entry in (tree_data.get("tree") or [])
                        if isinstance(entry, dict) and entry.get("type") == "blob" and entry.get("path")
                    ]
                    return GithubRepoTreeResponse(
                        ok=True,
                        branch=branch,
                        description=str(meta.get("description") or "").strip(),
                        primary_language=str(meta.get("language") or "").strip(),
                        topics=meta.get("topics") if isinstance(meta.get("topics"), list) else [],
                        stars=int(meta.get("stargazers_count") or 0),
                        forks=int(meta.get("forks_count") or 0),
                        created_at=str(meta.get("created_at") or ""),
                        pushed_at=str(meta.get("pushed_at") or ""),
                        homepage=str(meta.get("homepage") or "").strip(),
                        blob_paths=paths,
                        via="companion_api_auth" if token else "companion_api",
                    )
        except httpx.RequestError:
            pass

        if status == 404:
            return GithubRepoTreeResponse(
                ok=False,
                error="未找到该 GitHub 仓库（HTTP 404），请确认地址正确且仓库为公开可见（或配置可访问私有仓库的 GitHub Token）。",
            )

        # Fallback to codeload ZIP archive (zero GitHub API rate limit)
        candidates: list[str] = []
        for b in (requested_branch, "main", "master"):
            if b and b not in candidates:
                candidates.append(b)
        for branch in candidates:
            zip_url = f"https://codeload.github.com/{quote(owner)}/{quote(repo)}/zip/refs/heads/{quote(branch, safe='/')}"
            try:
                zip_resp = await client.get(zip_url, headers={"User-Agent": "cv-agent-companion"})
                if zip_resp.status_code != 200:
                    continue
                with zipfile.ZipFile(io.BytesIO(zip_resp.content)) as zf:
                    paths = []
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        parts = info.filename.split("/", 1)
                        if len(parts) == 2 and parts[1]:
                            paths.append(parts[1])
                    if paths:
                        return GithubRepoTreeResponse(
                            ok=True,
                            branch=branch,
                            blob_paths=paths,
                            via="companion_codeload_zip",
                        )
            except Exception:
                continue

    return GithubRepoTreeResponse(
        ok=False,
        error=f"无法读取该 GitHub 仓库目录树（HTTP {status}），请检查网络连接或配置 GitHub Token。",
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8787)
