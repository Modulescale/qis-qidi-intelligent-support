# QIS Crawler

The crawler accepts only HTTPS/HTTP URLs on `wiki.qidi3d.com`, checks robots rules, identifies itself, rate limits, retries with exponential backoff and canonicalizes URLs. It records ordered headings, paragraphs, list/table cells, warnings and media. SHA-256 content hashes allow unchanged pages to skip re-embedding. Production sync should stage and review changed pages before publishing.
