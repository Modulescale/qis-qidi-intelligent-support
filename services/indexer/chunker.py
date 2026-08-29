"""Hierarchy-aware QIDI Wiki chunker."""
from __future__ import annotations
from dataclasses import asdict, dataclass
from hashlib import sha256
from typing import Iterable

@dataclass
class Chunk:
    section_path: list[str]
    kind: str
    content: str
    content_hash: str
    metadata: dict[str, object]

def chunk_blocks(blocks: Iterable[dict], *, document_title: str, printer_model: str, source_url: str) -> list[Chunk]:
    path: list[str] = []
    chunks: list[Chunk] = []
    for block in blocks:
        kind, content = str(block.get("kind")), str(block.get("text") or "").strip()
        if kind == "heading":
            level = max(1, int(block.get("level") or 1)); path = path[: level - 1] + [content]; continue
        if kind in {"paragraph", "list_item", "warning", "table_cell"} and content:
            context = " > ".join([document_title, *path])
            text = f"{context}\n{content}"
            chunks.append(Chunk(path.copy(), kind, text, sha256(text.encode()).hexdigest(), {"printer_model": printer_model, "source_url": source_url, "document_title": document_title}))
    return chunks

def serialise(chunks: list[Chunk]) -> list[dict]: return [asdict(chunk) for chunk in chunks]
