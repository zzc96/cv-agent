from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

from bs4 import BeautifulSoup, Tag

from schemas import JdExtractResponse, Platform


@dataclass(frozen=True)
class PlatformSelectors:
    title: tuple[str, ...]
    company: tuple[str, ...]
    salary: tuple[str, ...]
    location: tuple[str, ...]
    description: tuple[str, ...]


PLATFORM_DOMAINS: tuple[tuple[str, Platform], ...] = (
    ("zhipin.com", "boss"),
    ("zhaopin.com", "zhilian"),
    ("51job.com", "51job"),
    ("lagou.com", "lagou"),
    ("liepin.com", "liepin"),
)

SITE_SELECTORS: dict[Platform, PlatformSelectors] = {
    "boss": PlatformSelectors(
        title=(".job-name", ".name h1", "h1"),
        company=(
            ".company-info .company-name",
            'a[ka="job-detail-company_custompage"]',
            ".sider-company .company-info a",
            ".company-info",
        ),
        salary=(".salary", ".name .salary"),
        location=(".text-city", ".location-address", ".job-address-desc"),
        description=(".job-sec-text", ".job-detail-section .text"),
    ),
    "zhilian": PlatformSelectors(
        title=(".summary-plane__title", "h1"),
        company=(".company__title", ".company-name"),
        salary=(".summary-plane__salary", ".job-salary"),
        location=(".summary-plane__info", ".job-address__content-text"),
        description=(".describtion__detail-content", ".job-detail"),
    ),
    "51job": PlatformSelectors(
        title=(".cn h1", ".job-title", "h1"),
        company=(".cname a", ".cname", ".com_name"),
        salary=(".cn strong", ".sal"),
        location=(".msg", ".job-area"),
        description=(".bmsg.job_msg", ".job_msg"),
    ),
    "lagou": PlatformSelectors(
        title=(".job-name .name", ".position-head-wrap-name", "h1"),
        company=(".job_company .fl", "em.fl-cn", ".company"),
        salary=(".salary", ".position-head-wrap-salary"),
        location=(".work_addr", ".job_request span"),
        description=(".job-detail", ".job_bt"),
    ),
    "liepin": PlatformSelectors(
        title=(".name-box .name", ".job-title-box h1", "h1"),
        company=(".company-info-container .name", ".company-card .name", ".company-name"),
        salary=(".name-box .salary", ".job-salary"),
        location=(".job-properties span", ".job-dq"),
        description=('[data-selector="job-intro-content"]', ".job-intro-container dd", ".job-description"),
    ),
}

URL_WALL_MARKERS: tuple[str, ...] = (
    "security-check",
    "verify-slider",
    "/safe/verify",
    "/captcha",
    "/login",
    "passport.",
    "waf_verify",
)

TITLE_WALL_MARKERS: tuple[str, ...] = (
    "安全验证",
    "滑动验证",
    "人机验证",
    "请登录",
    "安全检查",
    "访问受限",
    "验证码",
    "验证",
    "security check",
    "security-check",
    "captcha",
    "access denied",
    "just a moment",
    "attention required",
    "login",
    "登录",
)

BODY_WALL_MARKERS: tuple[str, ...] = (
    "安全验证",
    "滑动验证",
    "拖动滑块",
    "滑动",
    "人机验证",
    "请登录",
    "扫码登录",
    "账号登录",
    "登录后查看",
    "security-check",
    "verify-slider",
    "captcha",
    "验证",
    "login",
)

MIN_BODY_CHARS = 40
SHORT_WALL_BODY_CHARS = 600


def detect_platform(url: str) -> Platform:
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    for domain, platform in PLATFORM_DOMAINS:
        if host == domain or host.endswith(f".{domain}"):
            return platform
    return "other"


def _normalize_inline(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _normalize_multiline(text: str) -> str:
    lines = [re.sub(r"[ \t\r\f\v]+", " ", line).strip() for line in text.splitlines()]
    cleaned: list[str] = []
    blank_run = 0
    for line in lines:
        if not line:
            blank_run += 1
            if blank_run == 1 and cleaned:
                cleaned.append("")
            continue
        blank_run = 0
        cleaned.append(line)
    while cleaned and not cleaned[-1]:
        cleaned.pop()
    return "\n".join(cleaned)


def _visible_text_from_soup(soup: BeautifulSoup) -> str:
    clone = BeautifulSoup(str(soup), "html.parser")
    for tag in clone(["script", "style", "noscript"]):
        tag.decompose()
    return _normalize_multiline(clone.get_text("\n"))


def detect_login_or_waf_wall(html: str, url: str) -> str | None:
    lower_url = url.lower()
    parsed = urlparse(lower_url)
    host_and_path = f"{parsed.netloc}{parsed.path}?{parsed.query}"
    if any(marker in host_and_path for marker in URL_WALL_MARKERS):
        return "login_or_waf_required"

    if not html or not html.strip():
        return "login_or_waf_required"

    soup = BeautifulSoup(html, "html.parser")
    title_text = _normalize_inline(soup.title.get_text(" ")) if soup.title else ""
    title_lower = title_text.lower()
    if title_text and any(marker in title_lower for marker in TITLE_WALL_MARKERS):
        return "login_or_waf_required"

    visible_text = _visible_text_from_soup(soup)
    json_ld = _extract_json_ld_job(soup)
    has_json_ld_desc = len(json_ld.get("description", "")) >= MIN_BODY_CHARS

    if len(visible_text) < MIN_BODY_CHARS and not has_json_ld_desc:
        return "login_or_waf_required"

    if not has_json_ld_desc and len(visible_text) < SHORT_WALL_BODY_CHARS:
        lower_visible = visible_text.lower()
        if any(marker in lower_visible for marker in BODY_WALL_MARKERS):
            return "login_or_waf_required"
        lower_html = html.lower()
        if any(marker in lower_html for marker in ("security-check", "verify-slider", "geetest", "nc_1_n1z")):
            return "login_or_waf_required"

    return None


def _extract_first(soup: BeautifulSoup, selectors: tuple[str, ...], multiline: bool = False) -> str:
    for selector in selectors:
        node = soup.select_one(selector)
        if node is None:
            continue
        raw = node.get_text("\n" if multiline else " ")
        cleaned = _normalize_multiline(raw) if multiline else _normalize_inline(raw)
        if cleaned:
            return cleaned
    return ""


def _iter_json_ld_objects(data: Any) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    if isinstance(data, dict):
        results.append(data)
        graph = data.get("@graph")
        if isinstance(graph, list):
            for item in graph:
                results.extend(_iter_json_ld_objects(item))
    elif isinstance(data, list):
        for item in data:
            results.extend(_iter_json_ld_objects(item))
    return results


def _is_job_posting(obj: dict[str, Any]) -> bool:
    raw_type = obj.get("@type")
    if isinstance(raw_type, str):
        return raw_type.lower() == "jobposting"
    if isinstance(raw_type, list):
        return any(isinstance(t, str) and t.lower() == "jobposting" for t in raw_type)
    return False


def _format_json_ld_location(job_location: Any) -> str:
    if isinstance(job_location, list) and job_location:
        job_location = job_location[0]
    if isinstance(job_location, str):
        return _normalize_inline(job_location)
    if not isinstance(job_location, dict):
        return ""
    address = job_location.get("address")
    if isinstance(address, str):
        return _normalize_inline(address)
    if isinstance(address, dict):
        parts = [
            str(address.get(key)).strip()
            for key in ("addressLocality", "addressRegion", "streetAddress")
            if address.get(key)
        ]
        # Preserve order while deduplicating identical city/region strings
        unique_parts = list(dict.fromkeys(parts))
        return " ".join(unique_parts)
    return _normalize_inline(str(job_location.get("name") or ""))


def _format_json_ld_salary(base_salary: Any) -> str:
    if isinstance(base_salary, (str, int, float)):
        return str(base_salary).strip()
    if not isinstance(base_salary, dict):
        return ""
    currency = str(base_salary.get("currency") or "").strip()
    value = base_salary.get("value")
    unit = ""
    amount = ""
    if isinstance(value, dict):
        min_v = value.get("minValue")
        max_v = value.get("maxValue")
        single_v = value.get("value")
        unit = str(value.get("unitText") or "").strip()
        if min_v is not None and max_v is not None:
            amount = f"{min_v}-{max_v}"
        elif single_v is not None:
            amount = str(single_v)
    elif value is not None:
        amount = str(value)
    parts = [p for p in (currency, amount, f"/{unit}" if unit else "") if p]
    return " ".join(parts).replace(" /", "/")


def _extract_json_ld_job(soup: BeautifulSoup) -> dict[str, str]:
    for script in soup.find_all("script", attrs={"type": re.compile(r"application/ld\+json", re.I)}):
        content = script.string or script.get_text()
        if not content or not content.strip():
            continue
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError:
            continue
        for obj in _iter_json_ld_objects(parsed):
            if not _is_job_posting(obj):
                continue
            org = obj.get("hiringOrganization")
            company = ""
            if isinstance(org, dict):
                company = _normalize_inline(str(org.get("name") or ""))
            elif isinstance(org, str):
                company = _normalize_inline(org)

            desc_raw = str(obj.get("description") or "")
            if "<" in desc_raw and ">" in desc_raw:
                desc_soup = BeautifulSoup(desc_raw, "html.parser")
                description = _normalize_multiline(desc_soup.get_text("\n"))
            else:
                description = _normalize_multiline(desc_raw)

            return {
                "title": _normalize_inline(str(obj.get("title") or "")),
                "company": company,
                "salary": _format_json_ld_salary(obj.get("baseSalary")),
                "location": _format_json_ld_location(obj.get("jobLocation")),
                "description": description,
            }
    return {}


def _extract_generic_body(soup: BeautifulSoup) -> str:
    for selector in ("main", "article", '[role="main"]', "#main", ".job-detail", ".content"):
        node: Tag | None = soup.select_one(selector)
        if node is not None:
            text = _normalize_multiline(node.get_text("\n"))
            if len(text) >= MIN_BODY_CHARS:
                return text
    body = soup.body or soup
    return _normalize_multiline(body.get_text("\n"))


def parse_jd_html(html: str, url: str) -> JdExtractResponse:
    platform = detect_platform(url)
    blocked = detect_login_or_waf_wall(html, url)
    if blocked is not None:
        return JdExtractResponse(
            ok=False,
            platform=platform,
            source_url=url,
            title="",
            company="",
            salary="",
            location="",
            raw_text="",
            blocked_reason=blocked,
        )

    soup = BeautifulSoup(html, "html.parser")
    json_ld = _extract_json_ld_job(soup)

    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()

    selectors = SITE_SELECTORS.get(platform)
    title = _extract_first(soup, selectors.title) if selectors else ""
    company = _extract_first(soup, selectors.company) if selectors else ""
    salary = _extract_first(soup, selectors.salary) if selectors else ""
    location = _extract_first(soup, selectors.location) if selectors else ""
    description = _extract_first(soup, selectors.description, multiline=True) if selectors else ""

    title = title or json_ld.get("title", "") or _extract_first(soup, ("h1", "title"))
    company = company or json_ld.get("company", "")
    salary = salary or json_ld.get("salary", "")
    location = location or json_ld.get("location", "")
    raw_text = description or json_ld.get("description", "") or _extract_generic_body(soup)

    if not raw_text:
        return JdExtractResponse(
            ok=False,
            platform=platform,
            source_url=url,
            title=title,
            company=company,
            salary=salary,
            location=location,
            raw_text="",
            blocked_reason="empty_content",
        )

    return JdExtractResponse(
        ok=True,
        platform=platform,
        source_url=url,
        title=title,
        company=company,
        salary=salary,
        location=location,
        raw_text=raw_text,
        blocked_reason=None,
    )
