"""QIDI Wiki-only crawler scaffold with hierarchy and asset preservation."""
from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.parse
import urllib.request
import urllib.robotparser
from dataclasses import asdict, dataclass, field
from html.parser import HTMLParser
from pathlib import Path

ALLOWED_HOST = "wiki.qidi3d.com"
USER_AGENT = "QISKnowledgeBot/1.0 (+support knowledge sync)"


@dataclass
class Block:
    kind: str
    text: str = ""
    level: int | None = None
    url: str | None = None
    caption: str | None = None
    ordered: bool | None = None
    position: int = 0


@dataclass
class CrawledPage:
    source_url: str
    canonical_url: str
    page_title: str
    printer_model: str | None
    language: str
    content_hash: str
    last_crawled_at: str
    blocks: list[Block] = field(default_factory=list)


class WikiHTMLParser(HTMLParser):
    """Extract ordered headings, paragraphs, lists, warnings, tables and media."""
    def __init__(self, base_url: str):
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.blocks: list[Block] = []
        self.links: list[str] = []
        self.title = ""
        self._tag: str | None = None
        self._level: int | None = None
        self._text: list[str] = []
        self._ignored = 0
        self._list_stack: list[str] = []
        self._last_image_index: int | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_dict = dict(attrs)
        if tag in {"script", "style", "nav", "footer"}:
            self._ignored += 1
            return
        if self._ignored:
            return
        if tag == "a" and attrs_dict.get("href"):
            link = urllib.parse.urljoin(self.base_url, attrs_dict["href"])
            self.links.append(link)
            if urllib.parse.urlsplit(link).hostname in {"youtube.com", "www.youtube.com", "youtu.be"}:
                self.blocks.append(Block("video", url=link, position=len(self.blocks)))
        if tag in {"ol", "ul"}:
            self._list_stack.append(tag)
        if tag in {"title", "p", "li", "th", "td", "blockquote", "figcaption"} or (len(tag) == 2 and tag.startswith("h") and tag[1].isdigit()):
            self._tag, self._text = tag, []
            self._level = int(tag[1]) if tag.startswith("h") else None
        elif tag == "img" and attrs_dict.get("src"):
            self.blocks.append(Block("image", url=urllib.parse.urljoin(self.base_url, attrs_dict["src"]), caption=attrs_dict.get("alt"), position=len(self.blocks)))
            self._last_image_index = len(self.blocks) - 1
        elif tag in {"iframe", "video"} and (attrs_dict.get("src") or attrs_dict.get("data-src")):
            source = attrs_dict.get("src") or attrs_dict.get("data-src")
            self.blocks.append(Block("video", url=urllib.parse.urljoin(self.base_url, source or ""), position=len(self.blocks)))

    def handle_data(self, data: str) -> None:
        if not self._ignored and self._tag:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "nav", "footer"} and self._ignored:
            self._ignored -= 1
            return
        if tag in {"ol", "ul"} and self._list_stack:
            self._list_stack.pop()
        if self._ignored or tag != self._tag:
            return
        text = " ".join(" ".join(self._text).split())
        if tag == "title":
            self.title = text
        elif tag == "figcaption" and text and self._last_image_index is not None:
            self.blocks[self._last_image_index].caption = text
        elif text:
            kind = "heading" if tag.startswith("h") else "list_item" if tag == "li" else "table_cell" if tag in {"th", "td"} else "warning" if tag == "blockquote" else "paragraph"
            ordered = bool(self._list_stack and self._list_stack[-1] == "ol") if tag == "li" else None
            self.blocks.append(Block(kind, text=text, level=self._level, ordered=ordered, position=len(self.blocks)))
        self._tag, self._text, self._level = None, [], None


def canonicalize(url: str) -> str:
    parsed = urllib.parse.urlsplit(url)
    if parsed.hostname != ALLOWED_HOST or parsed.scheme not in {"http", "https"}:
        raise ValueError(f"Crawler rejected non-QIDI Wiki URL: {url}")
    path = parsed.path.rstrip("/") or "/"
    return urllib.parse.urlunsplit(("https", ALLOWED_HOST, path, parsed.query, ""))


def detect_printer(title: str, blocks: list[Block]) -> str | None:
    sample = " ".join([title, *[block.text for block in blocks[:20]]]).lower()
    known = [
        ("X-Plus 4", ("x-plus 4", "x-plus4")), ("Plus4", ("plus 4", "plus4")),
        ("X-Max 4", ("x-max 4", "x-max4", "max4")), ("Plus5", ("plus 5", "plus5")),
        ("Q1 Pro", ("q1 pro", "q1-pro")), ("X-Max3", ("x-max3", "x-max 3")),
        ("X-Plus3", ("x-plus3", "x-plus 3")), ("X-Smart3", ("x-smart3", "x-smart 3")),
        ("Q2", ("q2",)),
    ]
    return next((model for model, aliases in known if any(alias in sample for alias in aliases)), None)


def discover_printer_namespaces(url: str, html: str) -> list[str]:
    """Discover namespace candidates from official Wiki navigation without enabling them."""
    parser = WikiHTMLParser(canonicalize(url))
    parser.feed(html)
    namespaces: set[str] = set()
    ignored = {"admin", "app", "software", "others", "memo", "filament", "qidibox", "qidimaker"}
    for link in parser.links:
        parsed = urllib.parse.urlsplit(link)
        parts = [part for part in parsed.path.split("/") if part]
        if len(parts) >= 2 and parts[0].lower() == "en" and parts[1].lower() not in ignored:
            namespaces.add(parts[1])
    return sorted(namespaces, key=str.lower)


def parse_page(url: str, html: str, language: str = "en") -> CrawledPage:
    canonical = canonicalize(url)
    parser = WikiHTMLParser(canonical)
    parser.feed(html)
    digest = hashlib.sha256(html.encode("utf-8")).hexdigest()
    return CrawledPage(canonical, canonical, parser.title or canonical.rsplit("/", 1)[-1], detect_printer(parser.title, parser.blocks), language, digest, time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), parser.blocks)


class QidiCrawler:
    def __init__(self, delay_seconds: float = 1.2, retries: int = 3):
        self.delay_seconds, self.retries, self._last_request = delay_seconds, retries, 0.0
        self.robots = urllib.robotparser.RobotFileParser(f"https://{ALLOWED_HOST}/robots.txt")
        try: self.robots.read()
        except OSError: pass

    def fetch(self, url: str) -> CrawledPage:
        canonical = canonicalize(url)
        if not self.robots.can_fetch(USER_AGENT, canonical):
            raise PermissionError(f"robots.txt disallows {canonical}")
        wait = self.delay_seconds - (time.monotonic() - self._last_request)
        if wait > 0: time.sleep(wait)
        for attempt in range(self.retries):
            try:
                request = urllib.request.Request(canonical, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(request, timeout=20) as response:
                    html = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
                self._last_request = time.monotonic()
                return parse_page(canonical, html)
            except (OSError, urllib.error.URLError):
                if attempt + 1 == self.retries: raise
                time.sleep(2 ** attempt)
        raise RuntimeError("unreachable")


def main() -> None:
    cli = argparse.ArgumentParser()
    cli.add_argument("url")
    cli.add_argument("--output", type=Path, required=True)
    args = cli.parse_args()
    page = QidiCrawler().fetch(args.url)
    args.output.write_text(json.dumps(asdict(page), ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__": main()
