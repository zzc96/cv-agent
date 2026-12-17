from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

Platform = Literal["boss", "zhilian", "51job", "lagou", "liepin", "other"]


class HealthResponse(BaseModel):
    status: str = "ok"
    playwright_available: bool
    browser_open: bool
    current_url: Optional[str] = None


class LlmProxyRequest(BaseModel):
    api_base_url: str
    api_key: str = ""
    payload: dict[str, Any] = Field(default_factory=dict)


class LlmModelsProxyRequest(BaseModel):
    api_base_url: str
    api_key: str = ""


class FetchUrlRequest(BaseModel):
    url: str


class BrowserOpenRequest(BaseModel):
    url: Optional[str] = None


class BrowserStateResponse(BaseModel):
    ok: bool
    browser_open: bool
    current_url: Optional[str] = None
    message: str


class JdExtractResponse(BaseModel):
    ok: bool
    platform: Platform
    source_url: str
    title: str
    company: str
    salary: str
    location: str
    raw_text: str
    blocked_reason: Optional[str] = None


class DocsFetchResponse(BaseModel):
    ok: bool
    url: str
    resolved_url: str
    title: str
    content: str
    content_type: str = "text/plain"
    truncated: bool = False
    error: Optional[str] = None
