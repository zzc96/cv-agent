from __future__ import annotations

import asyncio
import importlib.util
import os
from pathlib import Path
from typing import Any

from parsers import parse_jd_html
from schemas import BrowserStateResponse, JdExtractResponse


def _default_browser_dir() -> Path:
    configured = os.environ.get("CV_AGENT_BROWSER_DIR", "").strip()
    if configured:
        return Path(configured).expanduser()
    return Path.home() / ".cv-agent-browser"


class BrowserSessionManager:
    """Manages a single visible, persistent Playwright Chromium session.

    The user navigates and logs in manually in the visible browser window.
    This manager never attempts CAPTCHA solving or anti-bot evasion.
    """

    def __init__(self, user_data_dir: Path | None = None) -> None:
        self._user_data_dir = user_data_dir or _default_browser_dir()
        self._playwright: Any = None
        self._context: Any = None
        self._lock = asyncio.Lock()

    def is_playwright_available(self) -> bool:
        try:
            if importlib.util.find_spec("playwright") is None:
                return False
            return importlib.util.find_spec("playwright.async_api") is not None
        except ModuleNotFoundError:
            return False

    def _active_page(self) -> Any | None:
        if self._context is None:
            return None
        try:
            pages = list(self._context.pages)
        except Exception:
            self._context = None
            return None

        open_pages = [p for p in pages if not p.is_closed()]
        if not open_pages:
            return None

        # Prefer the most recently opened non-blank page so tabs opened from links work cleanly.
        for page in reversed(open_pages):
            if page.url and not page.url.startswith("about:"):
                return page
        return open_pages[-1]

    def status(self) -> dict[str, Any]:
        page = self._active_page()
        browser_open = page is not None
        current_url = page.url if page is not None else None
        return {
            "playwright_available": self.is_playwright_available(),
            "browser_open": browser_open,
            "current_url": current_url,
        }

    async def open(self, url: str | None = None) -> BrowserStateResponse:
        async with self._lock:
            if not self.is_playwright_available():
                return BrowserStateResponse(
                    ok=False,
                    browser_open=False,
                    current_url=None,
                    message=(
                        "Playwright 未安装。请安装浏览器可选依赖："
                        "pip install '.[browser]' && playwright install chromium"
                    ),
                )

            try:
                from playwright.async_api import async_playwright

                if self._context is None or self._active_page() is None:
                    await self._cleanup_unlocked()
                    self._user_data_dir.mkdir(parents=True, exist_ok=True)
                    self._playwright = await async_playwright().start()
                    self._context = await self._playwright.chromium.launch_persistent_context(
                        user_data_dir=str(self._user_data_dir),
                        headless=False,
                    )

                page = self._active_page()
                if page is None:
                    page = await self._context.new_page()

                if url:
                    await page.goto(url, wait_until="domcontentloaded", timeout=30000)

                return BrowserStateResponse(
                    ok=True,
                    browser_open=True,
                    current_url=page.url,
                    message="已打开本地浏览器窗口，请在该窗口中自行登录并浏览目标职位页面。",
                )
            except Exception as exc:
                await self._cleanup_unlocked()
                return BrowserStateResponse(
                    ok=False,
                    browser_open=False,
                    current_url=None,
                    message=f"启动浏览器失败：{exc}",
                )

    async def extract_current_page(self) -> JdExtractResponse:
        async with self._lock:
            page = self._active_page()
            if page is None:
                return JdExtractResponse(
                    ok=False,
                    platform="other",
                    source_url="",
                    title="",
                    company="",
                    salary="",
                    location="",
                    raw_text="",
                    blocked_reason="browser_not_open",
                )

            try:
                current_url = page.url or ""
                html = await page.content()
            except Exception:
                await self._cleanup_unlocked()
                return JdExtractResponse(
                    ok=False,
                    platform="other",
                    source_url="",
                    title="",
                    company="",
                    salary="",
                    location="",
                    raw_text="",
                    blocked_reason="browser_not_open",
                )

            return parse_jd_html(html, current_url)

    async def close(self) -> BrowserStateResponse:
        async with self._lock:
            await self._cleanup_unlocked()
            return BrowserStateResponse(
                ok=True,
                browser_open=False,
                current_url=None,
                message="浏览器会话已关闭。",
            )

    async def _cleanup_unlocked(self) -> None:
        context = self._context
        playwright = self._playwright
        self._context = None
        self._playwright = None

        if context is not None:
            try:
                await context.close()
            except Exception:
                pass
        if playwright is not None:
            try:
                await playwright.stop()
            except Exception:
                pass
