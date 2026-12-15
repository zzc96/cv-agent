#!/usr/bin/env python3
"""Zero-dependency local companion proxy for cv-agent (Python 3.7+ stdlib only).

Run with:
    python3 proxy_zero_deps.py
"""

from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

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
            self._forward_stream(base + "/chat/completions", api_key, payload=payload, timeout=120)
            return
        self._forward_json("POST", base + "/chat/completions", api_key, payload=payload, timeout=120)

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
