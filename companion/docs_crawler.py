"""Zero-dependency documentation site multi-page discovery and batch fetcher (Python 3.7+ stdlib only).

Shared by both companion/app.py (FastAPI) and companion/proxy_zero_deps.py (stdlib proxy).
"""

from html.parser import HTMLParser
import re
import urllib.parse


GITHUB_BLOB_RE = re.compile(r"^https?://github\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$", re.I)
GITHUB_REPO_RE = re.compile(r"^https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)(?:/|$)", re.I)
GITHUB_PAGES_RE = re.compile(r"^https?://([A-Za-z0-9-]+)\.github\.io/([A-Za-z0-9_.-]+)(?:/|$)", re.I)
GITHUB_RESERVED_OWNERS = {
    "features",
    "marketplace",
    "sponsors",
    "settings",
    "login",
    "signup",
    "join",
    "topics",
    "orgs",
    "organizations",
    "about",
    "pricing",
    "enterprise",
    "security",
    "collections",
    "explore",
    "trending",
    "site",
    "apps",
    "notifications",
    "issues",
    "pulls",
}

ASSET_EXT_RE = re.compile(
    r"\.(?:css|js|mjs|cjs|map|png|jpe?g|gif|svg|webp|ico|avif|woff2?|ttf|eot|otf|pdf|zip|tar|gz|tgz|mp4|mp3|wav|webm|json|xml|rss|atom|yaml|yml|onnx|ort)$",
    re.I,
)

SKIP_PATH_RE = re.compile(
    r"(?:^|/)(?:_next|_home/_next|assets|static|images|img|fonts|login|logout|signin|signup|register|auth|account|pricing|contact|privacy|terms|legal|search|404|favicon)(?:/|$)",
    re.I,
)

DOCS_HUB_PATH_RE = re.compile(
    r"(?:^|/)(?:docs?|guide|guides|manual|documentation|reference|wiki|handbook|experiments)(?:/|$)",
    re.I,
)

DOCS_HUB_TEXT_RE = re.compile(r"(?:^|\s)(?:文档|开发文档|技术文档|使用文档|docs?|documentation|guide)(?:\s|$)", re.I)

LOW_PRIORITY_PATH_RE = re.compile(
    r"(?:^|/)(?:releases?|changelog|whats-new|migration|troubleshooting|install(?:ation)?|quickstart|getting-started|faq|upgrade|about|license|contributing)(?:/|-|$)",
    re.I,
)

API_PATH_RE = re.compile(r"(?:^|/)(?:04-api|api-?reference|api-?overview|api/)", re.I)

CATEGORY_RULES = [
    (
        "rl_training",
        re.compile(
            r"\b(?:grpo|dapo|gspo|ppo|rlhf|cispo|opd|opsd|dpo|sft|lora|qlora|verl|trl|retool|toolrl|alfworld|swegym|pytrio|tinker|agentopsd)\b|agentic[-_ ]?rl|search[-_]?r1|loss[-_]?functions?|reward|rollout|post[-_]?train|distill|reinforce|强化学习|蒸馏|奖励|损失函数|微调",
            re.I,
        ),
    ),
    (
        "rag_retrieval",
        re.compile(
            r"rag|retriev|rerank|chunk|parsing|document[-_]?pipeline|knowledge[-_]?base|knowledge[-_]?graph|wiki|embedding|vector|bm25|hybrid|citation|faq|datasource|分块|切片|解析|检索|重排|知识库|图谱|文档处理|问答|评测|evaluation",
            re.I,
        ),
    ),
    (
        "multi_agent",
        re.compile(
            r"subagent|multi[-_]?agent|handoff|swarm|orchestrat|delegat|supervisor|planner|coordinator|agent[-_]?prompt|agent[-_]?permission|07-agent|agent|智能体|多agent|协作|子智能体|编排|assistant",
            re.I,
        ),
    ),
    (
        "memory",
        re.compile(r"memory|deermem|mem0|honcho|eviction|long[-_]?term|recall|checkpointer|记忆", re.I),
    ),
    (
        "context",
        re.compile(
            r"context|compact|summariz|continuity|budget|loop[-_]?detect|dangling|prompt|token|上下文|压缩|提示词",
            re.I,
        ),
    ),
    (
        "tools_mcp",
        re.compile(
            r"\bmcp\b|tool[-_]?search|deferred|skills?|function[-_]?call|tool[-_]?call|plugin|extension|automations?|web[-_]?search|工具|技能|插件|扩展",
            re.I,
        ),
    ),
    (
        "sandbox_security",
        re.compile(
            r"sandbox|security|guardrail|isolation|lease|authz|tenant[-_]?auth|permission|approval|hitl|observability|沙箱|安全|权限|隔离|审批|可观测|租户",
            re.I,
        ),
    ),
    (
        "architecture",
        re.compile(
            r"architecture|overview|backend[-_]?design|async[-_]?task|database[-_]?schema|storage[-_]?backend|workflow|graph|scheduler|runtime|engine|models?|架构|总览|后端|异步|存储|模型",
            re.I,
        ),
    ),
]

CATEGORY_BUCKET_ORDER = [
    "rl_training",
    "architecture",
    "rag_retrieval",
    "multi_agent",
    "tools_mcp",
    "memory",
    "context",
    "sandbox_security",
    "overview",
]


class _LinkAndTitleParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self._in_title = False
        self._in_a = False
        self._skip = 0
        self._current_href = ""
        self._current_text = []
        self.title = ""
        self.links = []  # list[(href, text)]

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ("script", "style", "noscript", "svg"):
            self._skip += 1
            return
        if self._skip > 0:
            return
        if t == "title":
            self._in_title = True
        elif t == "a":
            attr_map = dict(attrs)
            href = (attr_map.get("href") or "").strip()
            if href:
                self._in_a = True
                self._current_href = href
                aria = (attr_map.get("aria-label") or attr_map.get("title") or "").strip()
                self._current_text = [aria] if aria else []

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("script", "style", "noscript", "svg") and self._skip > 0:
            self._skip -= 1
            return
        if t == "title":
            self._in_title = False
        elif t == "a" and self._in_a:
            text = re.sub(r"\s+", " ", " ".join(self._current_text)).strip()
            self.links.append((self._current_href, text))
            self._in_a = False
            self._current_href = ""
            self._current_text = []

    def handle_data(self, data):
        if self._skip > 0:
            return
        cleaned = data.strip()
        if not cleaned:
            return
        if self._in_title and not self.title:
            self.title = cleaned
        if self._in_a:
            self._current_text.append(cleaned)


def normalize_doc_url(url):
    cleaned = (url or "").strip()
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Only http:// and https:// URLs with a valid host are allowed.")
    match = GITHUB_BLOB_RE.match(cleaned)
    if match:
        owner, repo, ref, file_path = match.groups()
        return "https://raw.githubusercontent.com/%s/%s/%s/%s" % (owner, repo, ref, file_path)
    return cleaned


def _canonicalize_page_url(raw_url):
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    path = parsed.path or "/"
    # Collapse duplicate .html suffix for VitePress / static doc sites
    if path.endswith(".html") and not path.endswith("/index.html"):
        path = path[:-5]
    elif path.endswith("/index.html"):
        path = path[:-10] or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")
    return urllib.parse.urlunparse((parsed.scheme.lower(), parsed.netloc.lower(), path, "", "", ""))


def _extract_github_repo(url):
    match = GITHUB_REPO_RE.match(url.strip())
    if not match:
        return None
    owner, repo = match.group(1), match.group(2)
    if owner.lower() in GITHUB_RESERVED_OWNERS:
        return None
    repo_clean = repo[:-4] if repo.lower().endswith(".git") else repo
    if not repo_clean:
        return None
    return "https://github.com/%s/%s" % (owner, repo_clean)


def extract_page_links(html, base_url):
    parser = _LinkAndTitleParser()
    try:
        parser.feed(html)
    except Exception:
        pass

    base_parsed = urllib.parse.urlparse(base_url)
    base_origin = "%s://%s" % (base_parsed.scheme.lower(), base_parsed.netloc.lower())

    same_origin = {}  # canonical_url -> {"url", "path", "title"}
    github_repos = []

    for href, anchor_text in parser.links:
        if not href or href.startswith(("#", "mailto:", "javascript:", "tel:", "data:")):
            continue
        resolved = urllib.parse.urljoin(base_url, href)
        gh_repo = _extract_github_repo(resolved)
        if gh_repo:
            if gh_repo not in github_repos:
                github_repos.append(gh_repo)
            continue

        canonical = _canonicalize_page_url(resolved)
        if not canonical:
            continue
        parsed = urllib.parse.urlparse(canonical)
        origin = "%s://%s" % (parsed.scheme, parsed.netloc)
        if origin != base_origin:
            continue
        if ASSET_EXT_RE.search(parsed.path) or SKIP_PATH_RE.search(parsed.path):
            continue

        title = re.sub(
            r"^(?:上一篇|下一篇|上一页|下一页|previous(?:\s+page)?|next(?:\s+page)?)\s*[:：-]?\s*",
            "",
            anchor_text.strip(),
            flags=re.I,
        ).strip()
        existing = same_origin.get(canonical)
        if existing is None or (len(title) > len(existing["title"]) and len(title) <= 80):
            same_origin[canonical] = {
                "url": canonical,
                "path": parsed.path or "/",
                "title": title[:80],
            }

    return {
        "title": parser.title,
        "links": list(same_origin.values()),
        "github_repo_url": github_repos[0] if github_repos else None,
    }


def _is_html_body(content_type, body):
    ct = (content_type or "").lower()
    prefix = (body or "").lstrip()[:80].lower()
    return "text/html" in ct or prefix.startswith(("<!doctype html", "<html"))


def extract_sitemap_urls(body, content_type, base_origin):
    if _is_html_body(content_type, body):
        return []
    if "<loc>" not in (body or "").lower():
        return []
    urls = []
    seen = set()
    for match in re.finditer(r"<loc>\s*([^<\s]+)\s*</loc>", body, re.I):
        canonical = _canonicalize_page_url(match.group(1).strip())
        if not canonical or canonical in seen:
            continue
        parsed = urllib.parse.urlparse(canonical)
        origin = "%s://%s" % (parsed.scheme, parsed.netloc)
        if origin != base_origin:
            continue
        if ASSET_EXT_RE.search(parsed.path) or SKIP_PATH_RE.search(parsed.path):
            continue
        seen.add(canonical)
        urls.append({"url": canonical, "path": parsed.path or "/", "title": ""})
    return urls


def extract_llms_txt_urls(body, content_type, base_url):
    if _is_html_body(content_type, body):
        return []
    base_parsed = urllib.parse.urlparse(base_url)
    base_origin = "%s://%s" % (base_parsed.scheme.lower(), base_parsed.netloc.lower())
    urls = []
    seen = set()
    # Match Markdown links [Title](url) first
    for match in re.finditer(r"\[([^\]]{1,80})\]\((https?://[^)\s]+|/[^)\s]+)\)", body or ""):
        title = match.group(1).strip()
        resolved = urllib.parse.urljoin(base_url, match.group(2).strip())
        canonical = _canonicalize_page_url(resolved)
        if not canonical or canonical in seen:
            continue
        parsed = urllib.parse.urlparse(canonical)
        if "%s://%s" % (parsed.scheme, parsed.netloc) != base_origin:
            continue
        if SKIP_PATH_RE.search(parsed.path):
            continue
        seen.add(canonical)
        urls.append({"url": canonical, "path": parsed.path or "/", "title": title})
    return urls


def _classify_doc_page(path, title, base_prefix=""):
    rel_path = path
    if base_prefix and rel_path.startswith(base_prefix):
        rel_path = "/" + rel_path[len(base_prefix) :].lstrip("/")
    combined = "%s %s" % (rel_path, title)
    for cat, pattern in CATEGORY_RULES:
        if pattern.search(combined):
            return cat
    return "overview"


def _humanize_path_title(path):
    segment = path.rstrip("/").rsplit("/", 1)[-1] if path else ""
    if not segment:
        return "首页"
    cleaned = re.sub(r"^\d+[-_.]", "", segment)
    return cleaned.replace("-", " ").replace("_", " ").strip() or segment


def _score_doc_page(path, title, category, docs_prefix="", base_prefix="", has_non_en=False):
    score = 20
    rel_path = path
    if base_prefix and rel_path.startswith(base_prefix):
        rel_path = "/" + rel_path[len(base_prefix) :].lstrip("/")

    if docs_prefix and path.startswith(docs_prefix) and path != docs_prefix.rstrip("/"):
        score += 24
    elif DOCS_HUB_PATH_RE.search(rel_path):
        score += 18

    if category != "overview":
        score += 20
    if re.search(
        r"(?:architecture|features?|core|concept|guide|pipeline|agent|memory|rag|mcp|sandbox|retriev|chunk|parse|experiments|grpo|dapo|gspo|opd|loss)",
        rel_path,
        re.I,
    ):
        score += 16
    if title and len(title) >= 2:
        score += 6
    if LOW_PRIORITY_PATH_RE.search(rel_path):
        score -= 24
    if API_PATH_RE.search(rel_path):
        score -= 10
    if has_non_en and re.match(r"^/en(?:/|$)", rel_path, re.I):
        score -= 30
    if rel_path in ("/", "", "/docs", "/doc", "/guide", "/experiments"):
        score -= 18
    return score


def rank_discovered_pages(pages, docs_prefix="", max_pages=80, base_prefix=""):
    has_non_en = any(
        not re.match(
            r"^/en(?:/|$)",
            ("/" + item["path"][len(base_prefix) :].lstrip("/"))
            if base_prefix and item["path"].startswith(base_prefix)
            else item["path"],
            re.I,
        )
        for item in pages
    )
    enriched = []
    for item in pages:
        path = item["path"]
        title = (item.get("title") or "").strip() or _humanize_path_title(path)
        category = _classify_doc_page(path, title, base_prefix=base_prefix)
        score = _score_doc_page(
            path,
            title,
            category,
            docs_prefix=docs_prefix,
            base_prefix=base_prefix,
            has_non_en=has_non_en,
        )
        enriched.append(
            {
                "url": item["url"],
                "path": path,
                "title": title,
                "category": category,
                "score": score,
            }
        )

    enriched.sort(key=lambda p: (-p["score"], p["path"]))
    top_score = enriched[0]["score"] if enriched else 0
    diversity_min_score = max(20, top_score - 25)

    # Round-robin across core technical dimensions first (excluding generic overview until later)
    # so auto-selected top 8 pages cover distinct technical areas cleanly, then fill by score.
    tech_buckets = [c for c in CATEGORY_BUCKET_ORDER if c != "overview"]
    buckets = {cat: [] for cat in CATEGORY_BUCKET_ORDER}
    for page in enriched:
        buckets.setdefault(page["category"], []).append(page)

    ordered = []
    seen = set()
    for round_idx in range(3):
        cats = tech_buckets if round_idx < 2 else CATEGORY_BUCKET_ORDER
        for cat in cats:
            bucket = buckets.get(cat, [])
            if round_idx < len(bucket):
                cand = bucket[round_idx]
                if cand["url"] not in seen and cand["score"] >= diversity_min_score:
                    seen.add(cand["url"])
                    ordered.append(cand)
                    if len(ordered) >= max_pages:
                        return ordered

    for page in enriched:
        if page["url"] not in seen:
            seen.add(page["url"])
            ordered.append(page)
            if len(ordered) >= max_pages:
                break

    return ordered


def _pick_docs_hub_url(links, start_canonical):
    candidates = []
    for item in links:
        url = item["url"]
        if url == start_canonical:
            continue
        path = item["path"]
        title = item.get("title", "")
        score = 0
        if re.match(r"^/(?:zh/|en/)?(?:docs?|guide|documentation)$", path, re.I):
            score += 60
        elif DOCS_HUB_PATH_RE.search(path):
            score += 35 - len(path.split("/")) * 3
        if DOCS_HUB_TEXT_RE.search(title):
            score += 25
        if score > 0:
            candidates.append((score, url))
    candidates.sort(key=lambda pair: (-pair[0], len(pair[1])))
    return candidates[0][1] if candidates else None


def _pick_sidebar_probe_urls(links, visited, docs_prefix):
    candidates = []
    for item in links:
        url = item["url"]
        if url in visited:
            continue
        path = item["path"]
        depth = len([seg for seg in path.split("/") if seg])
        if depth < 2:
            continue
        if LOW_PRIORITY_PATH_RE.search(path):
            continue
        score = 10
        if docs_prefix and path.startswith(docs_prefix):
            score += 25
        if re.search(
            r"architecture|overview|feature|guide|concept|rag|agent|experiments|grpo|dapo|loss",
            path,
            re.I,
        ):
            score += 20
        if API_PATH_RE.search(path):
            score -= 8
        candidates.append((score, url))
    candidates.sort(key=lambda pair: (-pair[0], pair[1]))
    # Prefer two links from different sections if possible
    chosen = []
    seen_sections = set()
    for _score, url in candidates:
        segs = [s for s in urllib.parse.urlparse(url).path.split("/") if s]
        section = "/".join(segs[:2])
        if section not in seen_sections or len(chosen) == 0:
            chosen.append(url)
            seen_sections.add(section)
            if len(chosen) >= 2:
                break
    return chosen


def _infer_docs_prefix(start_url, docs_entry_url, links):
    start_path = urllib.parse.urlparse(start_url).path.rstrip("/")
    # If the user entered a repo/subpath root like /agentic-rl-lab/, preserve all sibling
    # sections underneath it (/agentic-rl-lab/guide/* AND /agentic-rl-lab/experiments/*).
    if start_path and not DOCS_HUB_PATH_RE.search(start_path):
        start_prefix = start_path + "/"
        under_start = sum(1 for item in links if item["path"].startswith(start_prefix))
        if under_start >= 3:
            return start_prefix

    target = docs_entry_url or start_url
    path = urllib.parse.urlparse(target).path.rstrip("/")
    if DOCS_HUB_PATH_RE.search(path):
        segs = [s for s in path.split("/") if s]
        for idx, seg in enumerate(segs):
            if re.match(r"^(?:docs?|guide|guides|manual|documentation|reference|wiki)$", seg, re.I):
                return "/" + "/".join(segs[: idx + 1]) + "/"
    # Fallback: check if many links share /docs/
    docs_count = sum(1 for item in links if item["path"].startswith("/docs/"))
    if docs_count >= 3:
        return "/docs/"
    return ""


def _infer_github_pages_repo(url):
    match = GITHUB_PAGES_RE.match((url or "").strip())
    if not match:
        return None
    owner, repo = match.group(1), match.group(2)
    if re.search(r"\.[a-z0-9]{2,5}$", repo, re.I):
        return None
    return "https://github.com/%s/%s" % (owner, repo)


GENERIC_CTA_RE = re.compile(
    r"^(?:查看全部|了解更多|立即体验|开始使用|详情|查看详情|阅读更多|点击查看|learn\s*more|read\s*more|view\s*all|get\s*started|see\s*more|more|here|docs?)$",
    re.I,
)


def _is_better_title(candidate, existing):
    cand = (candidate or "").strip()
    curr = (existing or "").strip()
    if not cand:
        return False
    if not curr:
        return True
    cand_generic = bool(GENERIC_CTA_RE.match(cand))
    curr_generic = bool(GENERIC_CTA_RE.match(curr))
    if curr_generic and not cand_generic:
        return True
    if cand_generic and not curr_generic:
        return False
    return len(cand) > len(curr) and len(cand) <= 80


def discover_docs_site(start_url, fetch_fn, max_pages=48):
    """Discover multi-page documentation structure from any docs homepage or section URL.

    fetch_fn(url) -> (status_code: int, final_url: str, content_type: str, body: str)
    """
    normalized = normalize_doc_url(start_url)
    start_canonical = _canonicalize_page_url(normalized) or normalized
    parsed_start = urllib.parse.urlparse(start_canonical)
    base_origin = "%s://%s" % (parsed_start.scheme, parsed_start.netloc)
    base_prefix = (parsed_start.path.rstrip("/") + "/") if parsed_start.path not in ("", "/") else ""

    visited = set()
    all_links = {}  # canonical_url -> {"url", "path", "title"}
    github_repo_url = _infer_github_pages_repo(normalized)
    site_title = ""
    docs_entry_url = None
    probed_inner_doc = False

    def _merge_links(link_list, prefer_titles=False):
        for item in link_list:
            u = item["url"]
            existing = all_links.get(u)
            if existing is None:
                all_links[u] = dict(item)
            elif prefer_titles and item.get("title") and not GENERIC_CTA_RE.match(item["title"]):
                all_links[u] = dict(item)
            elif _is_better_title(item.get("title", ""), existing.get("title", "")):
                all_links[u] = dict(item)

    def _probe(url, prefer_titles=False):
        nonlocal github_repo_url, site_title
        canon = _canonicalize_page_url(url) or url
        if canon in visited:
            return None
        visited.add(canon)
        try:
            status, final_url, content_type, body = fetch_fn(url)
        except Exception:
            return None
        if status >= 400 or not body:
            return None
        if not _is_html_body(content_type, body):
            return None
        extracted = extract_page_links(body, final_url or url)
        if extracted["title"] and not site_title:
            site_title = extracted["title"]
        if extracted["github_repo_url"]:
            github_repo_url = extracted["github_repo_url"]
        _merge_links(extracted["links"], prefer_titles=prefer_titles)
        return extracted

    # Hop 0: initial URL (preserve trailing slash when user provided a directory URL)
    hop0 = _probe(normalized if normalized.endswith("/") else start_canonical)
    if hop0 is None and normalized.endswith("/"):
        visited.discard(start_canonical)
        hop0 = _probe(start_canonical)
    if hop0 is None:
        return {
            "ok": False,
            "url": normalized,
            "site_title": "",
            "docs_entry_url": None,
            "github_repo_url": github_repo_url,
            "total_discovered": 0,
            "pages": [],
            "error": "无法访问目标官网文档页面（可能网络不可达或返回了错误状态码）。",
        }

    def _count_doc_like():
        return sum(
            1
            for item in all_links.values()
            if DOCS_HUB_PATH_RE.search(item["path"])
            and len([s for s in item["path"].split("/") if s]) >= 2
        )

    # Hop 1: if landing page (/) or few doc links, follow docs entry link (exact URL first, trailing slash fallback)
    if parsed_start.path in ("/", "") or _count_doc_like() < 12:
        hub = _pick_docs_hub_url(list(all_links.values()), start_canonical)
        if hub:
            docs_entry_url = hub
            res_hub = _probe(hub, prefer_titles=True)
            if res_hub is None and not hub.endswith("/"):
                visited.discard(_canonicalize_page_url(hub) or hub)
                _probe(hub + "/", prefer_titles=True)

    docs_prefix = _infer_docs_prefix(start_canonical, docs_entry_url, list(all_links.values()))

    start_depth = len([s for s in parsed_start.path.split("/") if s])
    if docs_prefix and parsed_start.path.startswith(docs_prefix) and start_depth >= 2:
        probed_inner_doc = True

    # Hop 2: probe inner doc pages across distinct sections so VitePress / Docusaurus sidebars are harvested.
    if not probed_inner_doc or _count_doc_like() < 16:
        probe_urls = _pick_sidebar_probe_urls(list(all_links.values()), visited, docs_prefix)
        for probe_url in probe_urls:
            before = len(all_links)
            _probe(probe_url, prefer_titles=True)
            probed_inner_doc = True
            if len(all_links) - before >= 15 or _count_doc_like() >= 35:
                break

    # Optional Hop 3: if still sparse, try sitemap.xml or llms.txt (rejecting HTML soft-404s)
    if len(all_links) < 10:
        for meta_path in ("/sitemap.xml", "/docs/sitemap.xml", "/llms.txt"):
            meta_url = base_origin + meta_path
            try:
                status, final_url, ct, body = fetch_fn(meta_url)
            except Exception:
                continue
            if status >= 400 or not body:
                continue
            if meta_path.endswith(".xml"):
                _merge_links(extract_sitemap_urls(body, ct, base_origin))
            else:
                _merge_links(extract_llms_txt_urls(body, ct, final_url or meta_url))

    candidate_pages = list(all_links.values())
    if docs_prefix:
        prefixed = [
            p
            for p in candidate_pages
            if p["path"].startswith(docs_prefix) and p["path"] != docs_prefix.rstrip("/")
        ]
        if len(prefixed) >= 3:
            candidate_pages = prefixed

    if not candidate_pages:
        candidate_pages = [
            {
                "url": start_canonical,
                "path": parsed_start.path or "/",
                "title": site_title or parsed_start.netloc,
            }
        ]

    ranked = rank_discovered_pages(
        candidate_pages,
        docs_prefix=docs_prefix,
        max_pages=max_pages,
        base_prefix=base_prefix,
    )

    return {
        "ok": True,
        "url": normalized,
        "site_title": site_title or parsed_start.netloc,
        "docs_entry_url": docs_entry_url or (base_origin + docs_prefix if docs_prefix else start_canonical),
        "github_repo_url": github_repo_url,
        "total_discovered": len(candidate_pages),
        "pages": ranked,
        "error": None,
    }


async def discover_docs_site_async(start_url, async_fetch_fn, max_pages=48):
    """Async counterpart to discover_docs_site for FastAPI / httpx.AsyncClient."""
    normalized = normalize_doc_url(start_url)
    start_canonical = _canonicalize_page_url(normalized) or normalized
    parsed_start = urllib.parse.urlparse(start_canonical)
    base_origin = "%s://%s" % (parsed_start.scheme, parsed_start.netloc)
    base_prefix = (parsed_start.path.rstrip("/") + "/") if parsed_start.path not in ("", "/") else ""

    visited = set()
    all_links = {}
    github_repo_url = _infer_github_pages_repo(normalized)
    site_title = ""
    docs_entry_url = None
    probed_inner_doc = False

    def _merge_links(link_list, prefer_titles=False):
        for item in link_list:
            u = item["url"]
            existing = all_links.get(u)
            if existing is None:
                all_links[u] = dict(item)
            elif prefer_titles and item.get("title") and not GENERIC_CTA_RE.match(item["title"]):
                all_links[u] = dict(item)
            elif _is_better_title(item.get("title", ""), existing.get("title", "")):
                all_links[u] = dict(item)

    async def _probe(url, prefer_titles=False):
        nonlocal github_repo_url, site_title
        canon = _canonicalize_page_url(url) or url
        if canon in visited:
            return None
        visited.add(canon)
        try:
            status, final_url, content_type, body = await async_fetch_fn(url)
        except Exception:
            return None
        if status >= 400 or not body:
            return None
        if not _is_html_body(content_type, body):
            return None
        extracted = extract_page_links(body, final_url or url)
        if extracted["title"] and not site_title:
            site_title = extracted["title"]
        if extracted["github_repo_url"]:
            github_repo_url = extracted["github_repo_url"]
        _merge_links(extracted["links"], prefer_titles=prefer_titles)
        return extracted

    hop0 = await _probe(normalized if normalized.endswith("/") else start_canonical)
    if hop0 is None and normalized.endswith("/"):
        visited.discard(start_canonical)
        hop0 = await _probe(start_canonical)
    if hop0 is None:
        return {
            "ok": False,
            "url": normalized,
            "site_title": "",
            "docs_entry_url": None,
            "github_repo_url": github_repo_url,
            "total_discovered": 0,
            "pages": [],
            "error": "无法访问目标官网文档页面（可能网络不可达或返回了错误状态码）。",
        }

    def _count_doc_like():
        return sum(
            1
            for item in all_links.values()
            if DOCS_HUB_PATH_RE.search(item["path"])
            and len([s for s in item["path"].split("/") if s]) >= 2
        )

    if parsed_start.path in ("/", "") or _count_doc_like() < 12:
        hub = _pick_docs_hub_url(list(all_links.values()), start_canonical)
        if hub:
            docs_entry_url = hub
            res_hub = await _probe(hub, prefer_titles=True)
            if res_hub is None and not hub.endswith("/"):
                visited.discard(_canonicalize_page_url(hub) or hub)
                await _probe(hub + "/", prefer_titles=True)

    docs_prefix = _infer_docs_prefix(start_canonical, docs_entry_url, list(all_links.values()))

    start_depth = len([s for s in parsed_start.path.split("/") if s])
    if docs_prefix and parsed_start.path.startswith(docs_prefix) and start_depth >= 2:
        probed_inner_doc = True

    if not probed_inner_doc or _count_doc_like() < 16:
        probe_urls = _pick_sidebar_probe_urls(list(all_links.values()), visited, docs_prefix)
        for probe_url in probe_urls:
            before = len(all_links)
            await _probe(probe_url, prefer_titles=True)
            probed_inner_doc = True
            if len(all_links) - before >= 15 or _count_doc_like() >= 35:
                break

    if len(all_links) < 10:
        for meta_path in ("/sitemap.xml", "/docs/sitemap.xml", "/llms.txt"):
            meta_url = base_origin + meta_path
            try:
                status, final_url, ct, body = await async_fetch_fn(meta_url)
            except Exception:
                continue
            if status >= 400 or not body:
                continue
            if meta_path.endswith(".xml"):
                _merge_links(extract_sitemap_urls(body, ct, base_origin))
            else:
                _merge_links(extract_llms_txt_urls(body, ct, final_url or meta_url))

    candidate_pages = list(all_links.values())
    if docs_prefix:
        prefixed = [
            p
            for p in candidate_pages
            if p["path"].startswith(docs_prefix) and p["path"] != docs_prefix.rstrip("/")
        ]
        if len(prefixed) >= 3:
            candidate_pages = prefixed

    if not candidate_pages:
        candidate_pages = [
            {
                "url": start_canonical,
                "path": parsed_start.path or "/",
                "title": site_title or parsed_start.netloc,
            }
        ]

    ranked = rank_discovered_pages(
        candidate_pages,
        docs_prefix=docs_prefix,
        max_pages=max_pages,
        base_prefix=base_prefix,
    )

    return {
        "ok": True,
        "url": normalized,
        "site_title": site_title or parsed_start.netloc,
        "docs_entry_url": docs_entry_url or (base_origin + docs_prefix if docs_prefix else start_canonical),
        "github_repo_url": github_repo_url,
        "total_discovered": len(candidate_pages),
        "pages": ranked,
        "error": None,
    }

