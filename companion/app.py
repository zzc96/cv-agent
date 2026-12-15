from __future__ import annotations

import inspect
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from browser_session import BrowserSessionManager
from parsers import detect_platform, parse_jd_html
from schemas import (
    BrowserOpenRequest,
    BrowserStateResponse,
    FetchUrlRequest,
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
        client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=20.0))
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
        async with httpx.AsyncClient(timeout=120.0) as client:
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


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8787)
