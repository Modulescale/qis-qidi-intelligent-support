import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from services.crawler.qidi_crawler import canonicalize, discover_printer_namespaces, parse_page
from services.indexer.chunker import chunk_blocks
from services.indexer.procedure_extractor import extract_procedures

class CrawlerTests(unittest.TestCase):
    def test_rejects_external_domain(self):
        with self.assertRaises(ValueError): canonicalize("https://example.com/q2")

    def test_preserves_heading_image_paragraph_order(self):
        html = "<title>Q2 Test</title><h1>Troubleshooting</h1><p>Check the path.</p><img src='/a.png' alt='Path'><h2>Step 1</h2><p>Observe.</p>"
        page = parse_page("https://wiki.qidi3d.com/en/Q2/test", html)
        self.assertEqual([b.kind for b in page.blocks], ["heading", "paragraph", "image", "heading", "paragraph"])
        self.assertEqual(page.printer_model, "Q2")

    def test_chunks_keep_parent_context(self):
        blocks = [{"kind":"heading","text":"Troubleshooting","level":1},{"kind":"heading","text":"Step 1","level":2},{"kind":"paragraph","text":"Observe."}]
        chunks = chunk_blocks(blocks, document_title="Q2 Test", printer_model="Q2", source_url="https://wiki.qidi3d.com/en/Q2/test")
        self.assertIn("Q2 Test > Troubleshooting > Step 1", chunks[0].content)

    def test_discovers_printers_but_excludes_accessories(self):
        html = "<a href='/en/Q2'>Q2</a><a href='/en/Plus5'>Plus5</a><a href='/en/QIDIBOX'>Box</a>"
        namespaces = discover_printer_namespaces("https://wiki.qidi3d.com/en/home", html)
        self.assertEqual(namespaces, ["Plus5", "Q2"])

    def test_extracts_ordered_procedure_with_image_and_warning(self):
        blocks = [
            {"kind":"heading","text":"How to Fix","level":1,"position":0},
            {"kind":"heading","text":"Cleaning the Extruder","level":2,"position":1},
            {"kind":"list_item","text":"Remove the extruder.","ordered":True,"position":2},
            {"kind":"image","url":"https://wiki.qidi3d.com/q2/remove.png","caption":"Remove extruder","position":3},
            {"kind":"warning","text":"Allow the hotend to cool.","position":4},
        ]
        procedures = extract_procedures(blocks, document_id="doc", document_title="Q2 Filament Clogging", printer_id="q2", source_url="https://wiki.qidi3d.com/en/Q2/clog")
        self.assertEqual(len(procedures), 1)
        self.assertEqual(procedures[0]["sourceType"], "OFFICIAL_QIDI")
        self.assertEqual(procedures[0]["steps"][0]["body"], "Remove the extruder.")
        self.assertEqual(procedures[0]["steps"][0]["imageUrl"], "https://wiki.qidi3d.com/q2/remove.png")
        self.assertEqual(procedures[0]["steps"][0]["warning"], "Allow the hotend to cool.")

if __name__ == "__main__": unittest.main()
