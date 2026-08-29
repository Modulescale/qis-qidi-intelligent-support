"""Extract source-verifiable repair procedures from ordered Wiki blocks."""
from __future__ import annotations

import hashlib
import urllib.parse
from typing import Iterable


def clean_heading(value: str) -> str:
    return value.replace("¶", "", 1).strip()


def _is_official_source(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url)
    return parsed.scheme == "https" and parsed.hostname == "wiki.qidi3d.com"


def _stable_id(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:20]


def extract_procedures(
    blocks: Iterable[dict], *, document_id: str, document_title: str,
    printer_id: str | None, source_url: str,
) -> list[dict]:
    """Group ordered steps and their following assets without changing source order."""
    if not printer_id or not _is_official_source(source_url):
        return []

    heading_path: list[str] = []
    procedures: list[dict] = []
    active: dict | None = None

    for block in sorted(blocks, key=lambda item: int(item.get("position") or 0)):
        kind = str(block.get("kind") or "")
        text = str(block.get("text") or "").strip()
        if kind == "heading" and text:
            level = max(1, int(block.get("level") or 1))
            heading_path = heading_path[: level - 1] + [clean_heading(text)]
            if level >= 2:
                section_title = heading_path[-1]
                active = {
                    "id": _stable_id(f"{document_id}:{section_title}"),
                    "sourceType": "OFFICIAL_QIDI",
                    "printerId": printer_id,
                    "documentId": document_id,
                    "documentTitle": document_title,
                    "sectionHierarchy": heading_path.copy(),
                    "sectionTitle": section_title,
                    "sourceUrl": source_url,
                    "videoUrls": [],
                    "steps": [],
                }
                procedures.append(active)
            continue

        if kind == "list_item" and text:
            if active is None:
                section_title = heading_path[-1] if heading_path else document_title
                active = {
                    "id": _stable_id(f"{document_id}:{section_title}"),
                    "sourceType": "OFFICIAL_QIDI",
                    "printerId": printer_id,
                    "documentId": document_id,
                    "documentTitle": document_title,
                    "sectionHierarchy": heading_path.copy(),
                    "sectionTitle": section_title,
                    "sourceUrl": source_url,
                    "videoUrls": [],
                    "steps": [],
                }
                procedures.append(active)
            active["steps"].append({
                "index": len(active["steps"]) + 1,
                "title": text,
                "body": text,
                "imageUrl": None,
                "imageCaption": None,
                "warning": None,
                "videoUrl": None,
                "sourcePosition": int(block.get("position") or 0),
            })
            continue

        if active and kind == "video" and block.get("url"):
            if block["url"] not in active["videoUrls"]:
                active["videoUrls"].append(block["url"])
            if active["steps"] and not active["steps"][-1]["videoUrl"]:
                active["steps"][-1]["videoUrl"] = block["url"]
            continue

        if active and active["steps"]:
            step = active["steps"][-1]
            if kind == "image" and not step["imageUrl"]:
                step["imageUrl"] = block.get("url")
                step["imageCaption"] = block.get("caption")
            elif kind == "warning" and text:
                step["warning"] = " ".join(filter(None, [step["warning"], text]))
    return [procedure for procedure in procedures if procedure["steps"]]
