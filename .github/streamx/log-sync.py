#!/usr/bin/env python3
"""Fetch AEM Admin API audit log entries and derive deduplicated StreamX sync actions.

Reads https://api.aem.live/{org}/sites/{site}/log using either a webhook
`nextToken` or a `from` (and optional `to`) ISO-8601 window, follows `links.next`
until exhausted, filters to live page publishes (POST 200) and unpublishes
(DELETE 204), and invokes `.github/streamx/subject.sh` so StreamX document IDs
stay byte-for-byte identical to the existing dispatch workflows.

Note: Adobe's /log endpoint rejects a trailing slash before `?` (HTTP 404).
Always call `/{org}/sites/{site}/log?nextToken=...`, never `/log/?nextToken=...`.
"""
from __future__ import annotations

import argparse
import json
import os
import posixpath
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DEFAULT_SUBJECT_SH = HERE / 'subject.sh'
DEFAULT_API_BASE = 'https://api.aem.live'
ALLOWED_METHODS = {'POST': 'publish', 'DELETE': 'unpublish'}
ALLOWED_STATUSES = {200, 204}


def normalize_live_path(path: str) -> str | None:
    """Convert an AEM /log live URL path to the `.md` path expected by subject.sh.

    Returns None for non-page resources (e.g., .json, .xml, .pdf, .png).
    Folder index URLs (`/`, `/en/`, `/fr/podcast/`) map to `/index.md`,
    `/en/index.md`, `/fr/podcast/index.md` so subject.sh produces `en:/en/index`
    matching existing StreamX index document IDs.
    """
    if not path or not path.startswith('/'):
        return None
    if path.endswith('.md'):
        return path
    if path.endswith('/'):
        return f'{path}index.md'
    last_segment = posixpath.basename(path)
    if '.' in last_segment:
        return None
    return f'{path}.md'


def derive_subject(md_path: str, eds_domain_url: str, subject_sh: Path = DEFAULT_SUBJECT_SH) -> dict[str, Any]:
    """Run subject.sh and return {subject, url, index}."""
    env = dict(os.environ, EDS_DOMAIN_URL=eds_domain_url)
    proc = subprocess.run(
        [str(subject_sh), md_path],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    out: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        if '=' in line:
            k, v = line.split('=', 1)
            out[k.strip()] = v.strip()
    return {
        'subject': out.get('subject', ''),
        'url': out.get('url', ''),
        'index': out.get('index', 'false') == 'true',
    }


def build_actions(
    entries: list[dict[str, Any]],
    eds_domain_url: str,
    subject_sh: Path = DEFAULT_SUBJECT_SH,
) -> list[dict[str, Any]]:
    """Filter, normalize, and deduplicate raw AEM log entries into StreamX actions."""
    # Track latest action per subject by (timestamp, sequence_index), because
    # concurrent AEM log entries can arrive slightly out of timestamp order.
    latest_by_subject: dict[str, tuple[tuple[int, int], dict[str, Any]]] = {}

    for seq, entry in enumerate(entries):
        if entry.get('route') != 'live':
            continue
        # Bulk live jobs emit a summary row with route='live', path='/', and
        # job='live-publish/job-...' alongside each per-page row; skip it so
        # a bulk job does not falsely trigger a publish of /index.
        if entry.get('job'):
            continue
        if entry.get('status') not in ALLOWED_STATUSES:
            continue
        action = ALLOWED_METHODS.get(entry.get('method', ''))
        if not action:
            continue
        raw_path = entry.get('path', '')
        md_path = normalize_live_path(raw_path)
        if not md_path:
            continue

        info = derive_subject(md_path, eds_domain_url, subject_sh=subject_sh)
        subject = info['subject']
        if not subject:
            continue

        ts = int(entry.get('timestamp') or 0)
        order_key = (ts, seq)
        prev = latest_by_subject.get(subject)
        if prev is None or order_key >= prev[0]:
            latest_by_subject[subject] = (
                order_key,
                {
                    'action': action,
                    'path': raw_path,
                    'md_path': md_path,
                    'subject': subject,
                    'url': info['url'],
                    'index': info['index'],
                    'timestamp': ts,
                    'ref': entry.get('ref', ''),
                },
            )

    result: list[dict[str, Any]] = []
    for _, item in sorted(latest_by_subject.values(), key=lambda pair: pair[0]):
        # Skip non-indexed paths on publish, but still withdraw on unpublish
        # (matches streamx-publish.yaml and streamx-unpublish.yaml).
        if item['action'] == 'publish' and not item['index']:
            continue
        result.append(item)
    return result


def fetch_log_entries(
    org: str,
    site: str,
    token: str,
    *,
    next_token: str | None = None,
    from_ts: str | None = None,
    to_ts: str | None = None,
    limit: int = 1000,
    api_base: str = DEFAULT_API_BASE,
    max_pages: int = 50,
) -> list[dict[str, Any]]:
    """Paginate through the AEM Admin API /log endpoint until exhausted."""
    params: dict[str, Any] = {'limit': limit}
    if next_token:
        params['nextToken'] = next_token
    else:
        if from_ts:
            params['from'] = from_ts
        if to_ts:
            params['to'] = to_ts

    url: str | None = f"{api_base.rstrip('/')}/{org}/sites/{site}/log?{urllib.parse.urlencode(params)}"
    entries: list[dict[str, Any]] = []
    pages = 0

    while url:
        pages += 1
        if pages > max_pages:
            raise RuntimeError(f'Exceeded max_pages={max_pages} while paginating AEM log')
        req = urllib.request.Request(
            url,
            headers={
                'x-auth-token': token,
                'accept': 'application/json',
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode('utf-8', 'replace')[:300]
            raise RuntimeError(f'AEM log fetch failed (HTTP {exc.code}): {body}') from exc

        page_entries = data.get('entries') or []
        entries.extend(page_entries)
        url = (data.get('links') or {}).get('next')

    return entries


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Derive StreamX publish/unpublish actions from AEM /log')
    p.add_argument('--org', required=True, help='AEM organization (e.g. arbory-digital-inc)')
    p.add_argument('--site', required=True, help='AEM site (e.g. arbory-da)')
    p.add_argument('--next-token', default='', help='Webhook nextToken for /log pagination')
    p.add_argument('--from', dest='from_ts', default='', help='ISO-8601 start timestamp (when no nextToken)')
    p.add_argument('--to', dest='to_ts', default='', help='Optional ISO-8601 end timestamp')
    p.add_argument('--eds-domain-url', default=os.environ.get('EDS_DOMAIN_URL', ''), help='EDS live origin URL')
    p.add_argument('--subject-sh', type=Path, default=DEFAULT_SUBJECT_SH, help='Path to subject.sh')
    p.add_argument('--max-actions', type=int, default=256, help='Safety cap for GitHub Actions matrix size')
    p.add_argument('--github-output', default='', help='Write matrix/count outputs to this file')
    p.add_argument('--summary-file', default='', help='Append a Markdown summary table to this file')
    return p.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    token = os.environ.get('AEM_ADMIN_API_KEY', '').strip()
    if not token:
        print('::error::AEM_ADMIN_API_KEY environment variable is required', file=sys.stderr)
        return 2
    if not args.eds_domain_url:
        print('::error::EDS_DOMAIN_URL (or --eds-domain-url) is required', file=sys.stderr)
        return 2
    if not args.next_token and not args.from_ts:
        print('::error::Provide either --next-token or --from', file=sys.stderr)
        return 2

    entries = fetch_log_entries(
        args.org,
        args.site,
        token,
        next_token=args.next_token or None,
        from_ts=args.from_ts or None,
        to_ts=args.to_ts or None,
    )
    actions = build_actions(entries, args.eds_domain_url, subject_sh=args.subject_sh)

    overflow = 0
    if len(actions) > args.max_actions:
        overflow = len(actions) - args.max_actions
        print(
            f'::warning::Found {len(actions)} actions; capping to {args.max_actions} '
            f'({overflow} omitted — run a bulk re-index for large batches).',
            file=sys.stderr,
        )
        actions = actions[: args.max_actions]

    matrix_items = [
        {'action': a['action'], 'subject': a['subject'], 'url': a['url'], 'path': a['path']}
        for a in actions
    ]

    if args.github_output:
        with open(args.github_output, 'a', encoding='utf-8') as fh:
            fh.write(f'count={len(matrix_items)}\n')
            fh.write(f'entries_count={len(entries)}\n')
            fh.write(f'overflow={overflow}\n')
            fh.write(f'actions={json.dumps(matrix_items, separators=(",", ":"))}\n')

    if args.summary_file:
        with open(args.summary_file, 'a', encoding='utf-8') as fh:
            fh.write(f'### AEM Log Sync (`{args.org}/{args.site}`)\n\n')
            fh.write(f'- Raw log entries fetched: **{len(entries)}**\n')
            fh.write(f'- Deduplicated StreamX page actions: **{len(matrix_items)}**\n')
            if overflow:
                fh.write(f'- Overflow omitted (>{args.max_actions}): **{overflow}**\n')
            if matrix_items:
                fh.write('\n| Action | Subject | URL |\n|---|---|---|\n')
                for item in matrix_items:
                    fh.write(f"| `{item['action']}` | `{item['subject']}` | {item['url']} |\n")

    print(json.dumps({'entries_count': len(entries), 'actions': matrix_items}, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
