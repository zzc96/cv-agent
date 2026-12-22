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


class DocsDiscoverPage(BaseModel):
    url: str
    path: str
    title: str
    category: str
    score: int


class DocsDiscoverResponse(BaseModel):
    ok: bool
    url: str
    site_title: str = ""
    docs_entry_url: Optional[str] = None
    github_repo_url: Optional[str] = None
    total_discovered: int = 0
    pages: list[DocsDiscoverPage] = Field(default_factory=list)
    error: Optional[str] = None


class DocsBatchFetchRequest(BaseModel):
    urls: list[str] = Field(default_factory=list)
    max_total_chars: int = 32000


class DocsBatchPageItem(BaseModel):
    url: str
    title: str
    chars: int


class DocsBatchFetchResponse(BaseModel):
    ok: bool
    fetched_pages: list[DocsBatchPageItem] = Field(default_factory=list)
    content: str = ""
    truncated: bool = False
    error: Optional[str] = None


class GithubRepoTreeRequest(BaseModel):
    owner: str
    repo: str
    branch: str = ""
    token: str = ""


class GithubRepoTreeResponse(BaseModel):
    ok: bool
    branch: str = "main"
    description: str = ""
    primary_language: str = ""
    topics: list[str] = Field(default_factory=list)
    stars: int = 0
    forks: int = 0
    created_at: str = ""
    pushed_at: str = ""
    homepage: str = ""
    blob_paths: list[str] = Field(default_factory=list)
    via: str = ""
    error: Optional[str] = None

