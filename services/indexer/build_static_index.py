"""Build a small, source-verifiable QIDI Wiki index for the hosted QIS runtime."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from services.crawler.qidi_crawler import QidiCrawler  # noqa: E402
from services.indexer.chunker import chunk_blocks, serialise  # noqa: E402
from services.indexer.procedure_extractor import extract_procedures  # noqa: E402


def stable_id(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:20]


def main() -> None:
    manifest = json.loads((ROOT / "services/crawler/knowledge_manifest.json").read_text(encoding="utf-8"))
    registry = json.loads((ROOT / "data/printer-registry.json").read_text(encoding="utf-8"))
    printers = {entry["id"]: entry for entry in registry["printers"]}
    crawler = QidiCrawler(delay_seconds=0.2, retries=3)
    documents: list[dict] = []
    failures: list[dict] = []

    for entry in manifest["documents"]:
        url = manifest["source"].rstrip("/") + entry["path"]
        try:
            page = crawler.fetch(url)
            printer_id = entry.get("printerId")
            printer = printers.get(printer_id) if printer_id else None
            model = printer["canonicalName"] if printer else "COMMON"
            page.printer_model = model if printer else None
            document_id = stable_id(page.canonical_url)
            ordered_blocks = [block.__dict__ for block in page.blocks]
            chunks = serialise(chunk_blocks(
                ordered_blocks,
                document_title=page.page_title,
                printer_model=printer_id or "common",
                source_url=page.canonical_url,
            ))
            for chunk in chunks:
                chunk["id"] = stable_id(f'{page.canonical_url}:{chunk["content_hash"]}')
                chunk["content"] = chunk["content"][:800]
                chunk["knowledgeScope"] = entry["scope"]
            documents.append({
                "id": document_id,
                "printerId": printer_id,
                "printerModel": model,
                "knowledgeScope": entry["scope"],
                "title": page.page_title.replace(" | QIDI Wiki", ""),
                "url": page.canonical_url,
                "contentHash": page.content_hash,
                "lastSynced": page.last_crawled_at,
                "blocks": ordered_blocks,
                "chunks": chunks,
                "procedures": extract_procedures(
                    ordered_blocks,
                    document_id=document_id,
                    document_title=page.page_title.replace(" | QIDI Wiki", ""),
                    printer_id=printer_id,
                    source_url=page.canonical_url,
                ),
            })
        except Exception as error:  # keep sync report explicit instead of silently dropping pages
            failures.append({"url": url, "error": str(error)})

    by_printer: dict[str, dict[str, int]] = {}
    for printer in registry["printers"]:
        docs = [document for document in documents if document["printerId"] == printer["id"]]
        by_printer[printer["id"]] = {
            "documents": len(docs),
            "chunks": sum(len(document["chunks"]) for document in docs),
        }

    latest_sync = max((document["lastSynced"] for document in documents), default=None)
    result = {
        "version": "1.0.0",
        "sourceOrigin": manifest["source"],
        "generatedAt": latest_sync,
        "stats": {
            "documents": len(documents),
            "chunks": sum(len(document["chunks"]) for document in documents),
            "procedures": sum(len(document["procedures"]) for document in documents),
            "images": sum(sum(1 for block in document["blocks"] if block["kind"] == "image") for document in documents),
            "videos": sum(sum(1 for block in document["blocks"] if block["kind"] == "video") for document in documents),
            "failed": len(failures),
        },
        "byPrinter": by_printer,
        "documents": documents,
        "failures": failures,
    }
    output = ROOT / "data/qidi-knowledge.json"
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"indexed {result['stats']['documents']} documents / {result['stats']['chunks']} chunks; failures={len(failures)}")
    if failures:
        for failure in failures:
            print(f"FAILED {failure['url']}: {failure['error']}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
