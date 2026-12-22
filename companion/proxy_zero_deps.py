#!/usr/bin/env python3
"""Zero-dependency local companion proxy for cv-agent (Python 3.7+ stdlib only).

Run with:
    python3 proxy_zero_deps.py
"""

from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile

DEFAULT_HOST = os.environ.get("CV_AGENT_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("CV_AGENT_PORT", "8787"))


class _TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self._skip = 0
        self._in_title = False
        self.title = ""
        self.chunks = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ("script", "style", "noscript"):
            self._skip += 1
        elif t == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("script", "style", "noscript") and self._skip > 0:
            self._skip -= 1
        elif t == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._skip > 0:
            return
        text = data.strip()
        if not text:
            return
        if self._in_title and not self.title:
            self.title = text
        self.chunks.append(text)


class _DocTextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self._skip = 0
        self._in_title = False
        self.title = ""
        self.chunks = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ("script", "style", "noscript", "nav", "header", "footer", "aside", "svg"):
            self._skip += 1
        elif t == "title":
            self._in_title = True
        elif self._skip == 0 and t in ("h1", "h2", "h3", "h4", "p", "li", "pre", "tr"):
            prefix = "\n## " if t in ("h1", "h2") else "\n### " if t in ("h3", "h4") else "\n"
            self.chunks.append(prefix)

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("script", "style", "noscript", "nav", "header", "footer", "aside", "svg") and self._skip > 0:
            self._skip -= 1
        elif t == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._skip > 0:
            return
        if self._in_title and not self.title:
            cleaned = data.strip()
            if cleaned:
                self.title = cleaned
            return
        text = data.strip()
        if text:
            self.chunks.append(text + " ")


def _normalize_doc_url(url):
    cleaned = _validate_http_url(url)
    match = re.match(r"^https?://github\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$", cleaned)
    if match:
        owner, repo, ref, path = match.groups()
        return "https://raw.githubusercontent.com/%s/%s/%s/%s" % (owner, repo, ref, path)
    return cleaned


def _validate_http_url(url):
    cleaned = (url or "").strip()
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Only http:// and https:// URLs with a valid host are allowed.")
    return cleaned


def _detect_platform(url):
    host = urllib.parse.urlparse(url).netloc.lower()
    if "zhipin.com" in host:
        return "boss"
    if "zhaopin.com" in host:
        return "zhilian"
    if "51job.com" in host:
        return "51job"
    if "lagou.com" in host:
        return "lagou"
    if "liepin.com" in host:
        return "liepin"
    return "other"


class CompanionProxyHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[cv-agent-proxy] %s - %s\n" % (self.address_string(), fmt % args))

    def _write_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._write_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length") or "0")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            return {}
        return data if isinstance(data, dict) else {}

    def do_OPTIONS(self):
        self.send_response(200)
        self._write_cors_headers()
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "playwright_available": False,
                    "browser_open": False,
                    "current_url": None,
                },
            )
            return
        self._send_json(404, {"detail": "Not Found"})

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        data = self._read_json_body()

        if path == "/api/llm/proxy":
            self._handle_llm_proxy(data)
            return
        if path == "/api/llm/models":
            self._handle_llm_models(data)
            return
        if path == "/api/docs/fetch":
            self._handle_fetch_docs(data)
            return
        if path == "/api/docs/discover":
            self._handle_discover_docs(data)
            return
        if path == "/api/docs/fetch-batch":
            self._handle_fetch_docs_batch(data)
            return
        if path == "/api/github/repo-tree":
            self._handle_github_repo_tree(data)
            return
        if path == "/api/jd/fetch-url":
            self._handle_fetch_jd(data)
            return
        if path == "/api/jd/browser/open":
            self._send_json(
                200,
                {
                    "ok": False,
                    "browser_open": False,
                    "current_url": None,
                    "message": "当前为零依赖轻量代理模式，仅支持 LLM 代理与公开 URL 拉取；如需 Playwright 浏览器抓 JD，请在 Python 3.10+ 环境运行 app.py。",
                },
            )
            return
        if path == "/api/jd/browser/extract":
            self._send_json(
                200,
                {
                    "ok": False,
                    "platform": "other",
                    "source_url": "",
                    "title": "",
                    "company": "",
                    "salary": "",
                    "location": "",
                    "raw_text": "",
                    "blocked_reason": "browser_not_open",
                },
            )
            return
        if path == "/api/jd/browser/close":
            self._send_json(200, {"ok": True, "browser_open": False})
            return

        self._send_json(404, {"detail": "Not Found"})

    def _forward_json(self, method, target_url, api_key, payload=None, timeout=120):
        headers = {"Accept": "application/json"}
        body_bytes = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body_bytes = json.dumps(payload).encode("utf-8")
        if api_key:
            headers["Authorization"] = "Bearer " + api_key

        req = urllib.request.Request(target_url, data=body_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = resp.getcode()
                raw = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            status = exc.code
            raw = exc.read().decode("utf-8", errors="replace")
        except Exception as exc:
            self._send_json(502, {"error": {"message": "Upstream request failed: %s" % exc}})
            return

        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"error": {"message": raw or ("Upstream returned HTTP %s" % status)}}
        self._send_json(status, parsed)

    def _forward_stream(self, target_url, api_key, payload, timeout=120):
        headers = {
            "Accept": "text/event-stream",
            "Accept-Encoding": "identity",
            "Content-Type": "application/json",
        }
        if api_key:
            headers["Authorization"] = "Bearer " + api_key

        body_bytes = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(target_url, data=body_bytes, headers=headers, method="POST")
        try:
            resp = urllib.request.urlopen(req, timeout=timeout)
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"error": {"message": raw or ("Upstream returned HTTP %s" % exc.code)}}
            self._send_json(exc.code, parsed)
            return
        except Exception as exc:
            self._send_json(502, {"error": {"message": "Upstream stream request failed: %s" % exc}})
            return

        try:
            content_type = resp.headers.get("Content-Type") or "text/event-stream; charset=utf-8"
            self.send_response(resp.getcode())
            self._write_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Connection", "close")
            self.end_headers()
            while True:
                line = resp.readline()
                if not line:
                    break
                frame = ("%x\r\n" % len(line)).encode("ascii") + line + b"\r\n"
                self.wfile.write(frame)
                self.wfile.flush()
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            resp.close()

    def _handle_llm_proxy(self, data):
        try:
            base = _validate_http_url(data.get("api_base_url", "")).rstrip("/")
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
            return
        api_key = str(data.get("api_key", "") or "").strip()
        payload = data.get("payload")
        if not isinstance(payload, dict):
            payload = {}
        if payload.get("stream") is True:
            self._forward_stream(base + "/chat/completions", api_key, payload=payload, timeout=240)
            return
        self._forward_json("POST", base + "/chat/completions", api_key, payload=payload, timeout=240)

    def _handle_llm_models(self, data):
        try:
            base = _validate_http_url(data.get("api_base_url", "")).rstrip("/")
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
            return
        api_key = str(data.get("api_key", "") or "").strip()
        self._forward_json("GET", base + "/models", api_key, payload=None, timeout=20)

    def _handle_fetch_jd(self, data):
        try:
            url = _validate_http_url(data.get("url", ""))
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
            return

        platform = _detect_platform(url)
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        }
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                html = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            blocked = "login_or_waf_required" if exc.code in (401, 403, 429) else "fetch_failed"
            self._send_json(
                200,
                {
                    "ok": False,
                    "platform": platform,
                    "source_url": url,
                    "title": "",
                    "company": "",
                    "salary": "",
                    "location": "",
                    "raw_text": "",
                    "blocked_reason": blocked,
                },
            )
            return
        except Exception:
            self._send_json(
                200,
                {
                    "ok": False,
                    "platform": platform,
                    "source_url": url,
                    "title": "",
                    "company": "",
                    "salary": "",
                    "location": "",
                    "raw_text": "",
                    "blocked_reason": "fetch_failed",
                },
            )
            return

        parser = _TextExtractor()
        parser.feed(html)
        text = re.sub(r"\s+", " ", "\n".join(parser.chunks)).strip()
        lowered = text.lower()
        if len(text) < 40 or any(k in lowered for k in ("安全验证", "滑动", "请登录", "verify-slider")):
            self._send_json(
                200,
                {
                    "ok": False,
                    "platform": platform,
                    "source_url": url,
                    "title": parser.title,
                    "company": "",
                    "salary": "",
                    "location": "",
                    "raw_text": "",
                    "blocked_reason": "login_or_waf_required",
                },
            )
            return

        self._send_json(
            200,
            {
                "ok": True,
                "platform": platform,
                "source_url": url,
                "title": parser.title,
                "company": "",
                "salary": "",
                "location": "",
                "raw_text": text[:12000],
                "blocked_reason": None,
            },
        )


    def _handle_fetch_docs(self, data):
        raw_url = str(data.get("url", "") or "").strip()
        try:
            original_url = _validate_http_url(raw_url)
            resolved_url = _normalize_doc_url(original_url)
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
            return

        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,text/plain,text/markdown,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        }
        req = urllib.request.Request(resolved_url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                content_type = resp.headers.get("Content-Type") or "text/plain"
                final_url = resp.geturl() or resolved_url
                raw_body = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            self._send_json(
                200,
                {
                    "ok": False,
                    "url": original_url,
                    "resolved_url": resolved_url,
                    "title": "",
                    "content": "",
                    "content_type": "text/plain",
                    "truncated": False,
                    "error": "目标文档返回 HTTP %s" % exc.code,
                },
            )
            return
        except Exception as exc:
            self._send_json(
                200,
                {
                    "ok": False,
                    "url": original_url,
                    "resolved_url": resolved_url,
                    "title": "",
                    "content": "",
                    "content_type": "text/plain",
                    "truncated": False,
                    "error": "抓取官方文档失败：%s" % exc,
                },
            )
            return

        is_html = "text/html" in content_type.lower() or raw_body.lstrip()[:64].lower().startswith(("<!doctype html", "<html"))
        if is_html:
            extractor = _DocTextExtractor()
            extractor.feed(raw_body)
            title = extractor.title or urllib.parse.urlparse(original_url).netloc
            text = re.sub(r"[ \t]+", " ", "".join(extractor.chunks))
            text = re.sub(r"\n{3,}", "\n\n", text).strip()
        else:
            md_heading = re.search(r"^#\s+(.+)$", raw_body, re.M)
            title = md_heading.group(1).strip() if md_heading else (urllib.parse.urlparse(original_url).path.rsplit("/", 1)[-1] or "官方文档")
            text = raw_body.strip()

        if not text:
            self._send_json(
                200,
                {
                    "ok": False,
                    "url": original_url,
                    "resolved_url": final_url,
                    "title": title,
                    "content": "",
                    "content_type": content_type,
                    "truncated": False,
                    "error": "未能从该页面提取到有效正文内容，请改用 GitHub 源码/Markdown 链接或手动粘贴正文。",
                },
            )
            return

        max_chars = 18000
        self._send_json(
            200,
            {
                "ok": True,
                "url": original_url,
                "resolved_url": final_url,
                "title": title,
                "content": text[:max_chars],
                "content_type": content_type,
                "truncated": len(text) > max_chars,
                "error": None,
            },
        )

    def _fetch_raw_url(self, target_url, timeout=15):
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,text/plain,text/markdown,application/xml,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        }
        req = urllib.request.Request(target_url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                ct = resp.headers.get("Content-Type") or "text/plain"
                final_url = resp.geturl() or target_url
                body = resp.read().decode("utf-8", errors="replace")
                return getattr(resp, "status", 200), final_url, ct, body
        except urllib.error.HTTPError as exc:
            return exc.code, target_url, "", ""
        except Exception:
            return 599, target_url, "", ""

    def _extract_doc_body(self, raw_body, content_type, original_url):
        is_html = "text/html" in (content_type or "").lower() or raw_body.lstrip()[:64].lower().startswith(("<!doctype html", "<html"))
        if is_html:
            extractor = _DocTextExtractor()
            extractor.feed(raw_body)
            title = extractor.title or urllib.parse.urlparse(original_url).netloc
            text = re.sub(r"[ \t]+", " ", "".join(extractor.chunks))
            text = re.sub(r"\n{3,}", "\n\n", text).strip()
            return title, text
        md_heading = re.search(r"^#\s+(.+)$", raw_body, re.M)
        title = md_heading.group(1).strip() if md_heading else (urllib.parse.urlparse(original_url).path.rsplit("/", 1)[-1] or "官方文档")
        return title, raw_body.strip()

    def _handle_discover_docs(self, data):
        import docs_crawler

        raw_url = str(data.get("url", "") or "").strip()
        try:
            target_url = _validate_http_url(raw_url)
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
            return

        result = docs_crawler.discover_docs_site(target_url, self._fetch_raw_url, max_pages=80)
        self._send_json(200, result)

    def _handle_fetch_docs_batch(self, data):
        from concurrent.futures import ThreadPoolExecutor

        raw_urls = data.get("urls")
        if not isinstance(raw_urls, list):
            self._send_json(400, {"detail": "urls must be a list"})
            return
        cleaned_urls = [str(u).strip() for u in raw_urls if str(u).strip()][:12]
        if not cleaned_urls:
            self._send_json(200, {"ok": False, "fetched_pages": [], "content": "", "truncated": False, "error": "请至少提供 1 个文档 URL。"})
            return

        validated = []
        for raw in cleaned_urls:
            try:
                orig = _validate_http_url(raw)
                validated.append((orig, _normalize_doc_url(orig)))
            except ValueError as exc:
                self._send_json(400, {"detail": str(exc)})
                return

        try:
            max_total = max(4000, min(60000, int(data.get("max_total_chars") or 32000)))
        except (TypeError, ValueError):
            max_total = 32000
        per_page_budget = max(2500, max_total // len(validated))

        def _worker(pair):
            orig, resolved = pair
            status, _final, ct, body = self._fetch_raw_url(resolved, timeout=18)
            if status >= 400 or not body:
                return None
            title, text = self._extract_doc_body(body, ct, orig)
            if not text:
                return None
            return orig, title, text

        with ThreadPoolExecutor(max_workers=min(5, len(validated))) as pool:
            results = list(pool.map(_worker, validated))

        fetched_pages = []
        sections = []
        truncated = False
        for entry in results:
            if not entry:
                continue
            orig_url, title, text = entry
            if len(text) > per_page_budget:
                truncated = True
            snippet = text[:per_page_budget].strip()
            fetched_pages.append({"url": orig_url, "title": title, "chars": len(snippet)})
            sections.append("=== PAGE: %s (URL: %s) ===\n%s" % (title, orig_url, snippet))

        if not sections:
            self._send_json(
                200,
                {
                    "ok": False,
                    "fetched_pages": [],
                    "content": "",
                    "truncated": False,
                    "error": "批量拉取的页面均未提取到有效正文内容，请改选其他页面或切换到关联 GitHub 源码仓扫描。",
                },
            )
            return

        combined = "\n\n".join(sections)
        if len(combined) > max_total + 2000:
            truncated = True
            combined = combined[: max_total + 2000]

        self._send_json(
            200,
            {
                "ok": True,
                "fetched_pages": fetched_pages,
                "content": combined,
                "truncated": truncated,
                "error": None,
            },
        )

    def _resolve_github_token(self, explicit_token):
        token = str(explicit_token or "").strip()
        if token:
            return token
        for env_name in ("GITHUB_TOKEN", "GH_TOKEN"):
            val = os.environ.get(env_name, "").strip()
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

    def _github_api_json(self, url, token, timeout=18):
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "cv-agent-companion",
        }
        if token:
            headers["Authorization"] = "Bearer " + token
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.getcode(), json.loads(resp.read().decode("utf-8", errors="replace"))
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"message": raw}
            return exc.code, parsed
        except Exception as exc:
            return 0, {"message": str(exc)}

    def _fetch_codeload_tree(self, owner, repo, requested_branch):
        candidates = []
        for b in (requested_branch, "main", "master"):
            if b and b not in candidates:
                candidates.append(b)
        for branch in candidates:
            zip_url = "https://codeload.github.com/%s/%s/zip/refs/heads/%s" % (
                urllib.parse.quote(owner),
                urllib.parse.quote(repo),
                urllib.parse.quote(branch, safe="/"),
            )
            req = urllib.request.Request(
                zip_url,
                headers={"User-Agent": "cv-agent-companion"},
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=25) as resp:
                    if resp.getcode() != 200:
                        continue
                    data = resp.read()
                with zipfile.ZipFile(io.BytesIO(data)) as zf:
                    paths = []
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        parts = info.filename.split("/", 1)
                        if len(parts) == 2 and parts[1]:
                            paths.append(parts[1])
                    if paths:
                        return branch, paths
            except Exception:
                continue
        return requested_branch or "main", []

    def _handle_github_repo_tree(self, data):
        owner = str(data.get("owner") or "").strip()
        repo = str(data.get("repo") or "").strip()
        requested_branch = str(data.get("branch") or "").strip()
        if not re.match(r"^[A-Za-z0-9_.-]+$", owner) or not re.match(r"^[A-Za-z0-9_.-]+$", repo):
            self._send_json(400, {"ok": False, "error": "Invalid GitHub owner or repo name."})
            return

        token = self._resolve_github_token(data.get("token"))
        repo_url = "https://api.github.com/repos/%s/%s" % (owner, repo)
        status, meta = self._github_api_json(repo_url, token)

        if status == 200 and isinstance(meta, dict):
            branch = requested_branch or str(meta.get("default_branch") or "main")
            tree_url = "https://api.github.com/repos/%s/%s/git/trees/%s?recursive=1" % (
                owner,
                repo,
                urllib.parse.quote(branch, safe=""),
            )
            tree_status, tree_data = self._github_api_json(tree_url, token)
            if tree_status == 200 and isinstance(tree_data, dict):
                paths = [
                    str(entry.get("path"))
                    for entry in (tree_data.get("tree") or [])
                    if isinstance(entry, dict) and entry.get("type") == "blob" and entry.get("path")
                ]
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "branch": branch,
                        "description": str(meta.get("description") or "").strip(),
                        "primary_language": str(meta.get("language") or "").strip(),
                        "topics": meta.get("topics") if isinstance(meta.get("topics"), list) else [],
                        "stars": int(meta.get("stargazers_count") or 0),
                        "forks": int(meta.get("forks_count") or 0),
                        "created_at": str(meta.get("created_at") or ""),
                        "pushed_at": str(meta.get("pushed_at") or ""),
                        "homepage": str(meta.get("homepage") or "").strip(),
                        "blob_paths": paths,
                        "via": "companion_api_auth" if token else "companion_api",
                        "error": None,
                    },
                )
                return

        if status == 404:
            self._send_json(
                200,
                {
                    "ok": False,
                    "error": "未找到该 GitHub 仓库（HTTP 404），请确认地址正确且仓库为公开可见（或配置可访问私有仓库的 GitHub Token）。",
                },
            )
            return

        # Zero-API-rate-limit fallback via codeload.github.com ZIP archive (public repos)
        zip_branch, zip_paths = self._fetch_codeload_tree(owner, repo, requested_branch)
        if zip_paths:
            self._send_json(
                200,
                {
                    "ok": True,
                    "branch": zip_branch,
                    "description": "",
                    "primary_language": "",
                    "topics": [],
                    "stars": 0,
                    "forks": 0,
                    "created_at": "",
                    "pushed_at": "",
                    "homepage": "",
                    "blob_paths": zip_paths,
                    "via": "companion_codeload_zip",
                    "error": None,
                },
            )
            return

        self._send_json(
            200,
            {
                "ok": False,
                "error": "无法读取该 GitHub 仓库目录树（HTTP %s），请检查网络连接或配置 GitHub Token。" % status,
            },
        )


def main():
    server = ThreadingHTTPServer((DEFAULT_HOST, DEFAULT_PORT), CompanionProxyHandler)
    print(
        "cv-agent zero-deps proxy running at http://%s:%s (Python %s.%s)"
        % (DEFAULT_HOST, DEFAULT_PORT, sys.version_info.major, sys.version_info.minor),
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
