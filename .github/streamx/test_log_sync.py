#!/usr/bin/env python3
"""Unit tests for .github/streamx/log-sync.py."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location('log_sync', HERE / 'log-sync.py')
assert SPEC and SPEC.loader
log_sync = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(log_sync)

EDS_URL = 'https://main--arbory-da--arbory-digital-inc.aem.live'


class NormalizePathTests(unittest.TestCase):
    def test_pages_and_folder_indexes(self) -> None:
        self.assertEqual(log_sync.normalize_live_path('/'), '/index.md')
        self.assertEqual(log_sync.normalize_live_path('/en/'), '/en/index.md')
        self.assertEqual(log_sync.normalize_live_path('/fr/podcast/'), '/fr/podcast/index.md')
        self.assertEqual(log_sync.normalize_live_path('/fr/blog/adaptto-2026-recap'), '/fr/blog/adaptto-2026-recap.md')
        self.assertEqual(log_sync.normalize_live_path('/en/foo.md'), '/en/foo.md')

    def test_skips_non_page_assets(self) -> None:
        for path in ('/data/search-terms.json', '/sitemap.xml', '/robots.txt', '/media_123.png', '', 'relative'):
            self.assertIsNone(log_sync.normalize_live_path(path), msg=path)


class BuildActionsTests(unittest.TestCase):
    def test_filters_routes_statuses_and_assets(self) -> None:
        entries = [
            {'timestamp': 100, 'route': 'preview', 'method': 'POST', 'status': 200, 'path': '/en/blog/a'},
            {'timestamp': 101, 'route': 'code', 'method': 'POST', 'status': 202, 'path': '/scripts/a.js'},
            {'timestamp': 102, 'source': 'indexer', 'changes': ['blog: added /en/blog/a']},
            {'timestamp': 103, 'route': 'live', 'method': 'POST', 'status': 500, 'path': '/en/blog/err'},
            {'timestamp': 104, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/data/search-terms.json'},
            {'timestamp': 104, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/', 'job': 'live-publish/job-2026-12-29-15-27-21-859e3990'},
            {'timestamp': 105, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/en/'},
            {'timestamp': 106, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/fr/blog/post-1'},
        ]
        actions = log_sync.build_actions(entries, EDS_URL)
        self.assertEqual(
            [(a['action'], a['subject'], a['url']) for a in actions],
            [
                ('publish', 'en:/en/index', f'{EDS_URL}/en/'),
                ('publish', 'fr:/fr/blog/post-1', f'{EDS_URL}/fr/blog/post-1'),
            ],
        )

    def test_deduplicates_by_timestamp_even_when_out_of_order(self) -> None:
        entries = [
            # Newer DELETE arrives before older POST in log output
            {'timestamp': 2000, 'route': 'live', 'method': 'DELETE', 'status': 204, 'path': '/en/blog/removed'},
            {'timestamp': 1000, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/en/blog/removed'},
            # Older DELETE followed by newer POST resolves to publish
            {'timestamp': 1000, 'route': 'live', 'method': 'DELETE', 'status': 204, 'path': '/en/blog/restored'},
            {'timestamp': 3000, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/en/blog/restored'},
        ]
        actions = log_sync.build_actions(entries, EDS_URL)
        self.assertEqual(
            [(a['action'], a['subject']) for a in actions],
            [
                ('unpublish', 'en:/en/blog/removed'),
                ('publish', 'en:/en/blog/restored'),
            ],
        )

    def test_skips_excluded_paths_on_publish_but_keeps_on_unpublish(self) -> None:
        entries = [
            {'timestamp': 100, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/en/drafts/test-page'},
            {'timestamp': 101, 'route': 'live', 'method': 'POST', 'status': 200, 'path': '/de/nav'},
            {'timestamp': 102, 'route': 'live', 'method': 'DELETE', 'status': 204, 'path': '/en/drafts/old-draft'},
        ]
        actions = log_sync.build_actions(entries, EDS_URL)
        self.assertEqual(
            [(a['action'], a['subject']) for a in actions],
            [('unpublish', 'en:/en/drafts/old-draft')],
        )


if __name__ == '__main__':
    unittest.main()
