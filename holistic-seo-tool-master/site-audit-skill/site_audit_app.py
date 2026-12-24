#!/usr/bin/env python3
"""
Enhanced SEO Site Audit Tool
Features:
- Crawl website + sitemap
- Detect 15+ SEO issues
- Web UI with dropdowns
- Notion task generation
"""

import os
import subprocess
import csv
import xml.etree.ElementTree as ET
import requests
import tempfile
import json
from pathlib import Path
from typing import Dict, List, Optional, Set
from datetime import datetime
from flask import Flask, render_template, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

# ============================================
# CONFIGURATION - Set your credentials here
# ============================================

# Notion Configuration (set in .env)
NOTION_TOKEN = os.getenv('NOTION_TOKEN', '')
NOTION_DATABASE_ID = os.getenv('NOTION_DATABASE_ID', '')

# Slack Configuration (set in .env)
SLACK_BOT_TOKEN = os.getenv('SLACK_BOT_TOKEN', '')
# ============================================

class SiteAuditor:
    def __init__(self, sf_path: Optional[str] = None):
        self.sf_path = sf_path or os.getenv('SCREAMING_FROG_PATH')
        if not self.sf_path:
            raise Exception('SCREAMING_FROG_PATH not set')
        if not os.path.exists(self.sf_path):
            raise Exception(f'Screaming Frog not found at: {self.sf_path}')

        self.sitemap_urls: Set[str] = set()
        self.crawled_urls: Set[str] = set()
        self.output_dir: str = ""
        self.sitemap_url: Optional[str] = None    # sitemap URL that was requested
        self.sitemap_error: Optional[str] = None  # set if sitemap fetch failed

    def parse_sitemap(self, sitemap_url: str, _top_level: bool = True) -> Set[str]:
        """Parse sitemap XML and extract URLs.

        _top_level=False is used for recursive nested-sitemap calls so that
        a failure in one sub-sitemap does not overwrite self.sitemap_error.
        """
        urls = set()
        try:
            response = requests.get(sitemap_url, timeout=30)
            response.raise_for_status()

            root = ET.fromstring(response.content)

            # Handle namespace
            namespaces = {'ns': 'http://www.sitemaps.org/schemas/sitemap/0.9'}

            # Extract URLs from sitemap
            for url_elem in root.findall('.//ns:url/ns:loc', namespaces):
                if url_elem.text:
                    urls.add(url_elem.text.strip())

            # Handle sitemap index
            for sitemap_elem in root.findall('.//ns:sitemap/ns:loc', namespaces):
                if sitemap_elem.text:
                    # Recursively parse nested sitemaps (not top-level)
                    nested_urls = self.parse_sitemap(sitemap_elem.text.strip(), _top_level=False)
                    urls.update(nested_urls)

        except requests.exceptions.HTTPError as e:
            status = e.response.status_code if e.response is not None else '?'
            error_msg = f"Sitemap returned HTTP {status}"
            print(f"Error parsing sitemap: {error_msg}")
            if _top_level:
                self.sitemap_error = error_msg
        except Exception as e:
            print(f"Error parsing sitemap: {e}")
            if _top_level:
                self.sitemap_error = str(e)

        return urls

    def crawl_site(self, website_url: str, sitemap_url: Optional[str] = None, config_path: Optional[str] = None) -> Dict:
        """Crawl website using Screaming Frog"""

        # Parse sitemap if provided (crawl always continues regardless of sitemap result)
        if sitemap_url:
            self.sitemap_url = sitemap_url  # remember for issue reporting
            print(f"Parsing sitemap: {sitemap_url}")
            self.sitemap_urls = self.parse_sitemap(sitemap_url)
            if self.sitemap_error:
                print(f"Sitemap unavailable: {self.sitemap_error} — crawl will continue without it")
            else:
                print(f"Found {len(self.sitemap_urls)} URLs in sitemap")

        # Create output directory
        self.output_dir = tempfile.mkdtemp(prefix='site_audit_')
        os.makedirs(self.output_dir, exist_ok=True)

        # Build Screaming Frog command
        cmd = [self.sf_path, '--headless']
        if config_path and os.path.isfile(config_path):
            cmd.extend(['--config', config_path])
            print(f"Using config file: {config_path}")
        cmd.extend(['--crawl', website_url])

        # Export all necessary tabs
        export_tabs = [
            'Internal:HTML',
            'Response Codes:Internal Client Error (4xx)',
            'Response Codes:Internal Redirection (3xx)',
            'Response Codes:Internal Redirect Loop',
            'Response Codes:Internal Redirect Chain',
            'Page Titles:Missing',
            'Page Titles:Duplicate',
            'Page Titles:Multiple',
            'Meta Description:Missing',
            'Meta Description:Duplicate',
            'Meta Description:Multiple',
            'H1:Missing',
            'H1:Duplicate',
            'H1:Multiple',
            'Directives:Noindex',
            'Canonicals:Missing',
            'Images:Missing Alt Text',
            'Content:Low Content Pages'
        ]

        tabs_str = ','.join(export_tabs)
        cmd.extend(['--export-tabs', tabs_str])
        # Bulk export All Inlinks for source/destination/anchor analysis
        cmd.extend(['--bulk-export', 'All Inlinks'])
        cmd.extend(['--output-folder', self.output_dir])

        print(f"Starting crawl: {website_url}")

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=3600  # 1 hour timeout
            )

            # Screaming Frog often exits non-zero even on success; only fail if no CSV output was produced
            output_files = list(Path(self.output_dir).glob('*.csv'))
            if result.returncode != 0 and not output_files:
                return {
                    'error': True,
                    'message': f'Crawl failed: {result.stderr or result.stdout}'
                }

            # Get crawled URLs from internal HTML
            internal_html_file = self._find_file('internal_html')
            if internal_html_file:
                self.crawled_urls = self._extract_urls_from_csv(internal_html_file)

            print(f"Crawl completed. Found {len(self.crawled_urls)} internal HTML pages")

            return {
                'success': True,
                'website_url': website_url,
                'sitemap_url': sitemap_url,
                'output_dir': self.output_dir,
                'crawled_count': len(self.crawled_urls),
                'sitemap_count': len(self.sitemap_urls)
            }

        except subprocess.TimeoutExpired:
            return {'error': True, 'message': 'Crawl timeout (exceeded 1 hour)'}
        except Exception as e:
            return {'error': True, 'message': str(e)}

    def analyze_issues(self) -> Dict:
        """Analyze crawl data and detect all SEO issues"""

        issues = {
            '4xx_pages': self._get_issue_urls('internal', 'client', 'error'),
            'broken_links': self._get_inlinks_for_4xx(),
            'redirection_loops': self._detect_redirect_loops(),
            'redirection_links': self._get_inlinks_for_3xx(),
            'redirect_chains': self._get_inlinks_for_redirect_chains(),
            'missing_meta_titles': self._get_issue_urls('missing', 'title'),
            'duplicate_meta_titles': self._get_issue_urls('duplicate', 'title'),
            'multiple_meta_titles': self._get_multiple_elements('multiple', 'title'),
            'missing_meta_description': self._get_issue_urls('missing', 'description'),
            'duplicate_meta_description': self._get_issue_urls('duplicate', 'description'),
            'multiple_meta_description': self._get_multiple_elements('multiple', 'description'),
            'duplicate_h1': self._get_issue_urls('duplicate', 'h1'),
            'multiple_h1': self._get_multiple_elements('multiple', 'h1'),
            'missing_h1': self._get_issue_urls('missing', 'h1'),
            # sitemap_unavailable: entry shows "sitemap_url — reason" when fetch failed
            'sitemap_unavailable': (
                [f"{self.sitemap_url}  —  {self.sitemap_error}"]
                if (self.sitemap_url and self.sitemap_error) else []
            ),
            'non_indexable_in_sitemap': self._find_non_indexable_in_sitemap(),
            'indexable_not_in_sitemap': self._find_indexable_not_in_sitemap(),
            'noindex_pages': self._get_issue_urls('noindex'),
            'missing_canonicals': self._get_issue_urls('missing', 'canonical'),
            'missing_image_alt': self._get_issue_urls('missing', 'alt'),
            'low_content_pages': self._get_low_content_pages()
        }

        # Count issues
        issue_counts = {key: len(urls) for key, urls in issues.items()}

        # Categorize issues
        categories = self._categorize_issues(issues, issue_counts)

        # Get detailed information for issues
        issues_detailed = self._get_detailed_issues(issues)

        return {
            'issues': issues,
            'issues_detailed': issues_detailed,
            'counts': issue_counts,
            'categories': categories,
            'total_issues': sum(issue_counts.values()),
            'sitemap_error': self.sitemap_error  # reason string when sitemap unavailable
        }

    def _find_file(self, *keywords) -> Optional[str]:
        """Find CSV file in output directory matching keywords"""
        if not self.output_dir:
            return None

        for file in Path(self.output_dir).glob('*.csv'):
            file_name = file.name.lower()
            if all(keyword.lower() in file_name for keyword in keywords):
                return str(file)
        return None

    def _extract_urls_from_csv(self, file_path: str, url_column: str = 'Address') -> Set[str]:
        """Extract URLs from CSV file"""
        urls = set()
        try:
            with open(file_path, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    if url_column in row and row[url_column]:
                        urls.add(row[url_column].strip())
        except Exception as e:
            print(f"Error reading {file_path}: {e}")
        return urls

    def _get_issue_urls(self, *keywords) -> List[str]:
        """Get URLs for a specific issue type"""
        file_path = self._find_file(*keywords)
        if not file_path:
            return []

        urls = self._extract_urls_from_csv(file_path)
        return sorted(list(urls))

    def _detect_redirect_loops(self) -> List[str]:
        """Detect redirect loops using the Internal Redirect Loop export"""
        file_path = self._find_file('internal', 'redirect', 'loop')
        if not file_path:
            return []
        return sorted(list(self._extract_urls_from_csv(file_path)))

    def _get_all_inlinks(self) -> List[Dict]:
        """Read the All Inlinks bulk export CSV (all_inlinks.csv)"""
        file_path = self._find_file('all_inlinks')
        if not file_path:
            return []
        rows = []
        try:
            with open(file_path, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    destination = row.get('Destination', '').strip()
                    source = row.get('Source', '').strip()
                    anchor = row.get('Anchor', '').strip()
                    link_type = row.get('Type', '').strip()
                    status_code = row.get('Status Code', '').strip()
                    if destination and source:
                        rows.append({
                            'type': link_type,
                            'source': source,
                            'destination': destination,
                            'anchor': anchor,
                            'status_code': status_code
                        })
        except Exception as e:
            print(f"DEBUG: Error reading all_inlinks file {file_path}: {e}")
        return rows

    def _get_inlinks_for_4xx(self) -> List[Dict]:
        """Return inlinks where the destination is a 4xx error page"""
        # Get the set of 4xx destination URLs from the response codes export
        error_urls = set(self._get_issue_urls('internal', 'client', 'error'))
        all_links = self._get_all_inlinks()
        results = []
        for row in all_links:
            status = row.get('status_code', '')
            dest = row.get('destination', '')
            # Match by status code prefix OR destination in known 4xx URL set
            if status.startswith('4') or dest in error_urls:
                results.append({
                    'type': row['type'],
                    'source': row['source'],
                    'destination': row['destination'],
                    'anchor': row['anchor']
                })
        return results

    def _get_inlinks_for_3xx(self) -> List[Dict]:
        """Return inlinks where the destination is a 3xx redirect page"""
        # Get the set of 3xx destination URLs from the response codes export
        redirect_urls = set(self._get_issue_urls('internal', 'redirection', '3xx'))
        all_links = self._get_all_inlinks()
        results = []
        for row in all_links:
            status = row.get('status_code', '')
            dest = row.get('destination', '')
            # Match by status code prefix OR destination in known 3xx URL set
            if status.startswith('3') or dest in redirect_urls:
                results.append({
                    'type': row['type'],
                    'source': row['source'],
                    'destination': row['destination'],
                    'anchor': row['anchor']
                })
        return results

    def _get_inlinks_for_redirect_chains(self) -> List[Dict]:
        """Return inlinks where the destination is part of a redirect chain"""
        # Get the set of redirect chain URLs from the response codes export
        chain_urls = set(self._get_issue_urls('internal', 'redirect', 'chain'))
        if not chain_urls:
            return []
        all_links = self._get_all_inlinks()
        results = []
        for row in all_links:
            if row.get('destination', '') in chain_urls:
                results.append({
                    'type': row['type'],
                    'source': row['source'],
                    'destination': row['destination'],
                    'anchor': row['anchor']
                })
        return results

    def _get_multiple_elements(self, *keywords) -> List[Dict]:
        """Read a Multiple elements CSV returning URL + all element values"""
        file_path = self._find_file(*keywords)
        if not file_path:
            return []
        rows = []
        try:
            with open(file_path, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    url = row.get('Address', '').strip()
                    if not url:
                        continue
                    # Collect all non-empty element columns (e.g. Title 1, Title 2 ...)
                    elements = []
                    for k, v in row.items():
                        if k != 'Address' and v and v.strip():
                            elements.append(f'{k}: {v.strip()}')
                    rows.append({'url': url, 'elements': elements})
        except Exception as e:
            print(f"DEBUG: Error reading multiple elements file {file_path}: {e}")
        return rows

    def _get_low_content_pages(self) -> List[Dict]:
        """Read Low Content Pages CSV returning URL + word count"""
        file_path = self._find_file('low', 'content')
        if not file_path:
            return []
        rows = []
        try:
            with open(file_path, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    url = row.get('Address', '').strip()
                    if not url:
                        continue
                    word_count = row.get('Word Count', row.get('Words', 'N/A')).strip()
                    rows.append({'url': url, 'word_count': word_count})
        except Exception as e:
            print(f"DEBUG: Error reading low content file {file_path}: {e}")
        return rows

    def _find_non_indexable_in_sitemap(self) -> List[str]:
        """Find non-indexable URLs that are in sitemap"""
        if not self.sitemap_urls:
            return []

        noindex_urls = set(self._get_issue_urls('noindex'))
        non_indexable = self.sitemap_urls.intersection(noindex_urls)

        return sorted(list(non_indexable))

    def _find_indexable_not_in_sitemap(self) -> List[str]:
        """Find indexable URLs not in sitemap"""
        if not self.sitemap_urls:
            return []

        # Get indexable pages (internal HTML, not noindex, not 4xx)
        noindex_urls = set(self._get_issue_urls('noindex'))
        error_urls = set(self._get_issue_urls('client_error'))

        indexable = self.crawled_urls - noindex_urls - error_urls
        not_in_sitemap = indexable - self.sitemap_urls

        return sorted(list(not_in_sitemap))

    def _categorize_issues(self, issues: Dict, counts: Dict) -> Dict:
        """Categorize issues into logical groups"""
        return {
            'crawling_issues': {
                'name': 'Crawling Issues',
                'icon': '📊',
                'issues': {
                    'sitemap_unavailable': counts.get('sitemap_unavailable', 0),
                    'non_indexable_in_sitemap': counts.get('non_indexable_in_sitemap', 0),
                    'indexable_not_in_sitemap': counts.get('indexable_not_in_sitemap', 0),
                    'noindex_pages': counts.get('noindex_pages', 0),
                    'missing_canonicals': counts.get('missing_canonicals', 0)
                },
                'total': sum([
                    counts.get('sitemap_unavailable', 0),
                    counts.get('non_indexable_in_sitemap', 0),
                    counts.get('indexable_not_in_sitemap', 0),
                    counts.get('noindex_pages', 0),
                    counts.get('missing_canonicals', 0)
                ])
            },
            'meta_heading_issues': {
                'name': 'Meta Tag & Heading Issues',
                'icon': '📝',
                'issues': {
                    'missing_meta_titles': counts.get('missing_meta_titles', 0),
                    'duplicate_meta_titles': counts.get('duplicate_meta_titles', 0),
                    'multiple_meta_titles': counts.get('multiple_meta_titles', 0),
                    'missing_meta_description': counts.get('missing_meta_description', 0),
                    'duplicate_meta_description': counts.get('duplicate_meta_description', 0),
                    'multiple_meta_description': counts.get('multiple_meta_description', 0),
                    'missing_h1': counts.get('missing_h1', 0),
                    'duplicate_h1': counts.get('duplicate_h1', 0),
                    'multiple_h1': counts.get('multiple_h1', 0)
                },
                'total': sum([
                    counts.get('missing_meta_titles', 0),
                    counts.get('duplicate_meta_titles', 0),
                    counts.get('multiple_meta_titles', 0),
                    counts.get('missing_meta_description', 0),
                    counts.get('duplicate_meta_description', 0),
                    counts.get('multiple_meta_description', 0),
                    counts.get('missing_h1', 0),
                    counts.get('duplicate_h1', 0),
                    counts.get('multiple_h1', 0)
                ])
            },
            'response_code_issues': {
                'name': 'Response Code Issues',
                'icon': '⚠️',
                'issues': {
                    '4xx_pages': counts.get('4xx_pages', 0),
                    'broken_links': counts.get('broken_links', 0),
                    'redirection_loops': counts.get('redirection_loops', 0),
                    'redirection_links': counts.get('redirection_links', 0),
                    'redirect_chains': counts.get('redirect_chains', 0),
                },
                'total': sum([
                    counts.get('4xx_pages', 0),
                    counts.get('broken_links', 0),
                    counts.get('redirection_loops', 0),
                    counts.get('redirection_links', 0),
                    counts.get('redirect_chains', 0),
                ])
            },
            'image_issues': {
                'name': 'Image Issues',
                'icon': '🖼️',
                'issues': {
                    'missing_image_alt': counts.get('missing_image_alt', 0)
                },
                'total': counts.get('missing_image_alt', 0)
            },
            'content_issues': {
                'name': 'Content Issues',
                'icon': '📄',
                'issues': {
                    'low_content_pages': counts.get('low_content_pages', 0)
                },
                'total': counts.get('low_content_pages', 0)
            }
        }

    def _get_detailed_issues(self, issues: Dict) -> Dict:
        """Get detailed information for each issue including backlinks"""
        detailed = {}

        # Get details for 4xx pages from the response codes file
        if issues.get('4xx_pages'):
            print(f"DEBUG: Getting details for {len(issues['4xx_pages'])} 4xx pages")
            details_4xx = self._get_4xx_details(issues['4xx_pages'])
            if details_4xx:
                detailed['4xx_pages'] = details_4xx
                print(f"DEBUG: Found {len(details_4xx)} detailed entries for 4xx pages")
            else:
                print("DEBUG: No detailed entries found for 4xx pages")

        return detailed

    def _get_4xx_details(self, urls: List[str]) -> Optional[List[Dict]]:
        """Get 4xx details from inlinks file (has source page + anchor text)"""
        urls_set = set(urls)

        # Prefer the inlinks file — has Source, Anchor, Type columns
        inlinks_file = self._find_file('client', 'error', 'inlinks')
        # Fallback: internal client error file for status codes
        status_file = self._find_file('internal', 'client', 'error')

        # Build status code lookup from plain file
        status_map = {}
        if status_file:
            try:
                with open(status_file, 'r', encoding='utf-8-sig') as f:
                    for row in csv.DictReader(f):
                        addr = row.get('Address', '').strip()
                        if addr:
                            status_map[addr] = row.get('Status Code', '')
            except Exception as e:
                print(f"DEBUG: Could not read status file: {e}")

        if not inlinks_file:
            print("DEBUG: No 4xx inlinks file found, falling back to basic list")
            if not status_file:
                return None
            # No inlinks file at all — return basic list
            details = []
            for url in sorted(urls_set):
                details.append({
                    'url': url,
                    'status_code': status_map.get(url, '4xx'),
                    'found_on': 'N/A',
                    'anchor_text': 'N/A',
                    'link_type': 'Internal'
                })
            return details if details else None

        print(f"DEBUG: Using inlinks file: {inlinks_file}")
        details = []
        seen = set()  # deduplicate by (url, source) pair

        try:
            with open(inlinks_file, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                print(f"DEBUG: Inlinks CSV Headers: {reader.fieldnames}")

                for row in reader:
                    url = row.get('Address', '').strip()
                    if url not in urls_set:
                        continue

                    source = row.get('Source', row.get('From', '')).strip()
                    anchor = row.get('Anchor', row.get('Anchor Text', '')).strip()
                    link_type = row.get('Type', '').strip()

                    # Only internal hyperlinks
                    if link_type and 'hyperlink' not in link_type.lower():
                        continue

                    key = (url, source)
                    if key in seen:
                        continue
                    seen.add(key)

                    details.append({
                        'url': url,
                        'status_code': status_map.get(url, '4xx'),
                        'found_on': source,
                        'anchor_text': anchor,
                        'link_type': 'Internal'
                    })
                    print(f"DEBUG: 4xx inlink — {url} <- {source} [{anchor}]")

        except Exception as e:
            print(f"ERROR reading inlinks file: {e}")
            import traceback
            traceback.print_exc()

        print(f"DEBUG: Total 4xx inlink details: {len(details)}")
        return details if details else None

    def _get_backlink_details(self, urls: List[str], *keywords) -> Optional[List[Dict]]:
        """Get backlink details (source page, anchor text) for URLs - INTERNAL HTML LINKS ONLY"""
        file_path = self._find_file(*keywords)

        if not file_path:
            print(f"DEBUG: No file found for keywords: {keywords}")
            return None

        print(f"DEBUG: Found file: {file_path} for keywords: {keywords}")
        details = []

        try:
            with open(file_path, 'r', encoding='utf-8-sig') as f:
                reader = csv.DictReader(f)
                print(f"DEBUG: CSV Headers: {reader.fieldnames}")

                for row in reader:
                    url = row.get('Address', '').strip()
                    link_type = row.get('Type', '').strip()

                    # Check if this URL is in our 4xx list
                    if url in urls:
                        print(f"DEBUG: Found 4xx URL: {url}, Type: '{link_type}'")

                        # Accept both 'HYPERLINK' and 'Hyperlink' (case insensitive)
                        # Some versions might not have Type column, so if empty, still include
                        if not link_type or 'hyperlink' in link_type.lower():
                            details.append({
                                'url': url,
                                'status_code': row.get('Status Code', row.get('Status', '')),
                                'found_on': row.get('Source', row.get('From', '')),
                                'anchor_text': row.get('Anchor', row.get('Anchor Text', '')),
                                'link_type': 'Internal'
                            })
                            print(f"DEBUG: Added detail for {url}")

        except Exception as e:
            print(f"ERROR getting backlink details: {e}")
            import traceback
            traceback.print_exc()

        print(f"DEBUG: Total backlink details found: {len(details)}")
        return details[:100] if details else None  # Return None if empty


class NotionTaskGenerator:
    def __init__(self, token: str):
        self.token = token
        self.headers = {
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json',
            'Notion-Version': '2022-06-28'
        }
        self._users_cache = None

    def get_users(self) -> List[Dict]:
        """Get list of users in the workspace"""
        if self._users_cache is not None:
            return self._users_cache

        try:
            response = requests.get(
                'https://api.notion.com/v1/users',
                headers=self.headers
            )
            response.raise_for_status()
            result = response.json()
            self._users_cache = result.get('results', [])
            return self._users_cache
        except Exception as e:
            print(f"DEBUG NOTION: Error fetching users: {e}", flush=True)
            return []

    def find_user_by_name(self, name: str) -> Optional[str]:
        """Find user ID by name (case-insensitive partial match)"""
        if not name:
            return None

        users = self.get_users()
        name_lower = name.lower()

        # Try exact match first
        for user in users:
            user_name = user.get('name', '').lower()
            if user_name == name_lower:
                return user.get('id')

        # Try partial match
        for user in users:
            user_name = user.get('name', '').lower()
            if name_lower in user_name or user_name in name_lower:
                return user.get('id')

        return None

    def find_client_page_id(self, client_name: str, database_id: str) -> Optional[str]:
        """Query the tasks database schema to find the Client relation database, then find the client page."""
        if not client_name:
            return None
        try:
            # Get the database schema to find which DB the Client relation points to
            schema_resp = requests.get(
                f'https://api.notion.com/v1/databases/{database_id}',
                headers=self.headers
            )
            schema_resp.raise_for_status()
            schema = schema_resp.json()
            client_prop = schema.get('properties', {}).get('Client', {})
            relation_db_id = client_prop.get('relation', {}).get('database_id')
            if not relation_db_id:
                print("DEBUG NOTION: Client property is not a relation or DB ID not found", flush=True)
                return None

            # Search that database for a page matching the client name
            search_resp = requests.post(
                f'https://api.notion.com/v1/databases/{relation_db_id}/query',
                headers=self.headers,
                json={'page_size': 100}
            )
            search_resp.raise_for_status()
            pages = search_resp.json().get('results', [])
            client_lower = client_name.lower()
            for page in pages:
                # Title property is usually 'Name' or 'title'
                for prop in page.get('properties', {}).values():
                    if prop.get('type') == 'title':
                        title_parts = prop.get('title', [])
                        title_text = ''.join(t.get('plain_text', '') for t in title_parts)
                        if title_text.lower() == client_lower:
                            print(f"DEBUG NOTION: Found client '{client_name}' -> {page['id']}", flush=True)
                            return page['id']
            print(f"DEBUG NOTION: Client '{client_name}' not found in relation DB", flush=True)
        except Exception as e:
            print(f"DEBUG NOTION: Error looking up client: {e}", flush=True)
        return None

    def create_task(self, database_id: str, task_data: Dict) -> Dict:
        """Create a task in Notion database"""

        api_url = 'https://api.notion.com/v1/pages'

        # Build description with URLs only (Client/Assignee go into real properties)
        description = task_data.get('description', '')

        # Add URLs
        urls = task_data.get('urls', [])
        if urls:
            description += '\n\n**Affected URLs:**\n'
            for page_url in urls[:50]:
                description += f'• {page_url}\n'
            if len(urls) > 50:
                description += f'\n... and {len(urls) - 50} more URLs'

        # Build Notion page properties matching the database schema
        properties = {
            'Task Name': {
                'title': [{'text': {'content': task_data['name']}}]
            }
        }

        # Note: 'Client' is a formula field in Notion - cannot be set via API, skip it

        # Add Assignee (people property) - look up user ID by name
        if task_data.get('assignee'):
            assignee_name = task_data['assignee']
            user_id = self.find_user_by_name(assignee_name)
            if user_id:
                properties['Assignee'] = {
                    'people': [{'id': user_id}]
                }
                print(f"DEBUG NOTION: Found user '{assignee_name}' with ID: {user_id}", flush=True)
            else:
                print(f"DEBUG NOTION: Could not find user '{assignee_name}' in workspace", flush=True)

        # Add Due Date
        if task_data.get('due_date'):
            properties['Due'] = {
                'date': {'start': task_data['due_date']}
            }

        payload = {
            'parent': {'database_id': database_id},
            'properties': properties,
            'children': [
                {
                    'object': 'block',
                    'type': 'paragraph',
                    'paragraph': {
                        'rich_text': [{'type': 'text', 'text': {'content': description}}]
                    }
                }
            ]
        }

        try:
            import sys
            import json as json_lib

            print(f"DEBUG NOTION: Creating task '{task_data['name']}'", flush=True)
            print(f"DEBUG NOTION: Database ID: {database_id}", flush=True)
            print(f"DEBUG NOTION: API URL: {api_url}", flush=True)
            print(f"DEBUG NOTION: Payload properties: {list(payload['properties'].keys())}", flush=True)

            response = requests.post(api_url, headers=self.headers, json=payload)

            print(f"DEBUG NOTION: Response status: {response.status_code}", flush=True)
            print(f"DEBUG NOTION: Response length: {len(response.content)} bytes", flush=True)
            print(f"DEBUG NOTION: Response headers: {dict(response.headers)}", flush=True)

            # Try to decode response content as text (before raising error so we can see error messages)
            error_message = None
            try:
                response_text = response.content.decode('utf-8')
                print(f"DEBUG NOTION: Response content: {response_text}", flush=True)
                # Try to parse as JSON to get error message
                if response.status_code >= 400:
                    try:
                        error_data = json_lib.loads(response_text)
                        error_message = error_data.get('message', '')
                        print(f"DEBUG NOTION: Error message from API: {error_message}", flush=True)
                    except:
                        pass
            except Exception as decode_err:
                print(f"DEBUG NOTION: Could not decode response: {decode_err}", flush=True)

            response.raise_for_status()

            # Check if response has content before parsing JSON
            if response.content and len(response.content) > 0:
                try:
                    result = response.json()
                    page_id = result.get('id', '')
                    print(f"DEBUG NOTION: Successfully created page {page_id}", flush=True)
                    return {'success': True, 'page_id': page_id}
                except json_lib.JSONDecodeError as json_err:
                    print(f"DEBUG NOTION JSON ERROR: {json_err}", flush=True)
                    print(f"DEBUG NOTION: Raw content was: {response.content[:500]}", flush=True)
                    return {'error': True, 'message': f'JSON decode error: {str(json_err)}'}
            else:
                print(f"DEBUG NOTION ERROR: Empty response (content length: {len(response.content)})", flush=True)
                return {'error': True, 'message': 'Empty response from Notion API'}

        except requests.exceptions.HTTPError as e:
            print(f"DEBUG NOTION HTTP ERROR: {e}", flush=True)
            try:
                error_body = response.content.decode('utf-8')
                print(f"DEBUG NOTION ERROR BODY: {error_body}", flush=True)
            except:
                pass
            return {'error': True, 'message': f'HTTP {response.status_code}: {str(e)}'}
        except Exception as e:
            print(f"DEBUG NOTION ERROR: {str(e)}", flush=True)
            import traceback
            print(f"DEBUG NOTION TRACEBACK: {traceback.format_exc()}", flush=True)
            return {'error': True, 'message': str(e)}


class SlackReporter:
    def __init__(self, token: str):
        self.token = token
        self.headers = {
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json'
        }
        self.base_url = 'https://slack.com/api'

    def get_channels_and_users(self) -> Dict:
        """Fetch list of channels and users from workspace"""
        channels = []
        users = []

        try:
            # Get public channels
            response = requests.get(
                f'{self.base_url}/conversations.list',
                headers=self.headers,
                params={'exclude_archived': 'true', 'types': 'public_channel'}
            )
            if response.json().get('ok'):
                for channel in response.json().get('channels', []):
                    channels.append({
                        'id': channel['id'],
                        'name': f"#{channel['name']}",
                        'type': 'channel'
                    })

            # Get users
            response = requests.get(
                f'{self.base_url}/users.list',
                headers=self.headers
            )
            if response.json().get('ok'):
                for user in response.json().get('members', []):
                    if not user.get('deleted') and not user.get('is_bot') and user.get('id') != 'USLACKBOT':
                        users.append({
                            'id': user['id'],
                            'name': f"@{user.get('real_name', user.get('name', 'Unknown'))}",
                            'type': 'user'
                        })

            return {'success': True, 'channels': channels, 'users': users}

        except Exception as e:
            return {'error': True, 'message': str(e)}

    def send_report(self, channel_id: str, report_data: Dict, format_type: str = 'summary') -> Dict:
        """Send SEO audit report to Slack channel/user"""
        try:
            message = self._format_report(report_data, format_type)

            response = requests.post(
                f'{self.base_url}/chat.postMessage',
                headers=self.headers,
                json={
                    'channel': channel_id,
                    'text': message['text'],
                    'blocks': message.get('blocks', [])
                }
            )

            result = response.json()
            if result.get('ok'):
                return {'success': True, 'ts': result.get('ts')}
            else:
                return {'error': True, 'message': result.get('error', 'Unknown error')}

        except Exception as e:
            return {'error': True, 'message': str(e)}

    def _format_report(self, data: Dict, format_type: str) -> Dict:
        """Format audit report for Slack"""
        website = data.get('website_url', 'Unknown')
        total_issues = data.get('total_issues', 0)
        categories = data.get('categories', {})

        # Build message blocks
        blocks = [
            {
                "type": "header",
                "text": {
                    "type": "plain_text",
                    "text": f"🔍 SEO Audit Report"
                }
            },
            {
                "type": "section",
                "fields": [
                    {"type": "mrkdwn", "text": f"*Website:*\n{website}"},
                    {"type": "mrkdwn", "text": f"*Total Issues:*\n{total_issues}"},
                    {"type": "mrkdwn", "text": f"*Date:*\n{datetime.now().strftime('%Y-%m-%d %H:%M')}"}
                ]
            },
            {"type": "divider"}
        ]

        # Add categories
        for cat_key, category in categories.items():
            if category['total'] > 0:
                blocks.append({
                    "type": "section",
                    "text": {
                        "type": "mrkdwn",
                        "text": f"*{category['icon']} {category['name']}* ({category['total']} issues)"
                    }
                })

                # Add issue list for this category
                issue_list = []
                for issue_key, count in category['issues'].items():
                    if count > 0:
                        issue_name = self._get_issue_display_name(issue_key)
                        if format_type == 'summary':
                            issue_list.append(f"• {issue_name}: {count}")
                        elif format_type == 'detailed':
                            urls = data.get('issues', {}).get(issue_key, [])
                            issue_list.append(f"• {issue_name}: {count}")
                            for url in urls[:5]:  # Show first 5
                                issue_list.append(f"  - {url}")
                            if len(urls) > 5:
                                issue_list.append(f"  - ... and {len(urls) - 5} more")

                if issue_list:
                    blocks.append({
                        "type": "section",
                        "text": {
                            "type": "mrkdwn",
                            "text": "\n".join(issue_list)
                        }
                    })

                blocks.append({"type": "divider"})

        # Plain text fallback
        text = f"SEO Audit Report for {website}\nTotal Issues: {total_issues}"

        return {'text': text, 'blocks': blocks}

    def _get_issue_display_name(self, issue_key: str) -> str:
        """Get display name for issue key"""
        names = {
            '4xx_pages': '4xx Pages',
            'redirection_loops': 'Redirection Loops',
            'missing_meta_titles': 'Missing Meta Titles',
            'duplicate_meta_titles': 'Duplicate Meta Titles',
            'multiple_meta_titles': 'Multiple Meta Titles',
            'missing_meta_description': 'Missing Meta Description',
            'duplicate_meta_description': 'Duplicate Meta Description',
            'multiple_meta_description': 'Multiple Meta Description',
            'duplicate_h1': 'Duplicate H1',
            'multiple_h1': 'Multiple H1',
            'missing_h1': 'Missing H1',
            'sitemap_unavailable': 'Sitemap Unavailable',
            'non_indexable_in_sitemap': 'Non-Indexable in Sitemap',
            'indexable_not_in_sitemap': 'Indexable Not in Sitemap',
            'noindex_pages': 'Noindex Pages',
            'missing_canonicals': 'Missing Canonicals',
            'missing_image_alt': 'Missing Image Alt Texts',
            'low_content_pages': 'Low Content Pages'
        }
        return names.get(issue_key, issue_key.replace('_', ' ').title())


# Global instances
auditor = None
audit_results = None

@app.route('/')
def index():
    """Serve main page"""
    return render_template('index.html')

@app.route('/api/audit', methods=['POST'])
def start_audit():
    """Start site audit"""
    global auditor, audit_results

    data = request.json
    website_url = data.get('website_url')
    sitemap_url = data.get('sitemap_url')
    config_path = data.get('config_path')
    # Use default config if none provided
    DEFAULT_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'default.seospiderconfig')
    if not config_path and os.path.isfile(DEFAULT_CONFIG):
        config_path = DEFAULT_CONFIG
        print(f"Using default config: {DEFAULT_CONFIG}")

    if not website_url:
        return jsonify({'error': True, 'message': 'Website URL required'}), 400

    try:
        auditor = SiteAuditor(sf_path=r'C:\Program Files (x86)\Screaming Frog SEO Spider\ScreamingFrogSEOSpider.exe')
        crawl_result = auditor.crawl_site(website_url, sitemap_url, config_path)

        if crawl_result.get('error'):
            return jsonify(crawl_result), 500

        # Analyze issues
        audit_results = auditor.analyze_issues()
        audit_results['website_url'] = website_url
        audit_results['sitemap_url'] = sitemap_url
        audit_results['crawled_count'] = crawl_result['crawled_count']

        # Get detailed information for issues (backlinks, source pages, etc.)
        audit_results['detailed_issues'] = auditor._get_detailed_issues(audit_results['issues'])

        return jsonify({
            'success': True,
            'results': audit_results
        })

    except Exception as e:
        return jsonify({'error': True, 'message': str(e)}), 500

@app.route('/api/generate-tasks', methods=['POST'])
def generate_tasks():
    """Generate Notion tasks for selected issues"""
    global audit_results

    if not audit_results:
        return jsonify({'error': True, 'message': 'No audit results available'}), 400

    data = request.json
    selected_issues = data.get('selected_issues', [])
    client = data.get('client', '')
    assignee = data.get('assignee', '')
    due_date = data.get('due_date', '')

    if not selected_issues:
        return jsonify({'error': True, 'message': 'No issues selected'}), 400

    # Use configured Notion credentials from backend
    if not NOTION_TOKEN or not NOTION_DATABASE_ID:
        return jsonify({
            'error': True,
            'message': 'Notion credentials not configured in backend. Please set NOTION_TOKEN and NOTION_DATABASE_ID in site_audit_app.py'
        }), 400

    # Generate tasks
    notion = NotionTaskGenerator(NOTION_TOKEN)
    created_tasks = []

    issue_names = {
        '4xx_pages': '4xx Pages',
        'broken_links': 'Broken Links',
        'redirection_loops': 'Redirection Loops',
        'redirection_links': 'Redirection Links',
        'redirect_chains': 'Redirect Chains',
        'missing_meta_titles': 'Missing Meta Titles',
        'duplicate_meta_titles': 'Duplicate Meta Titles',
        'multiple_meta_titles': 'Multiple Meta Titles',
        'missing_meta_description': 'Missing Meta Description',
        'duplicate_meta_description': 'Duplicate Meta Description',
        'multiple_meta_description': 'Multiple Meta Description',
        'duplicate_h1': 'Duplicate H1',
        'multiple_h1': 'Multiple H1',
        'missing_h1': 'Missing H1',
        'non_indexable_in_sitemap': 'Non-Indexable URLs in Sitemap',
        'indexable_not_in_sitemap': 'Indexable URLs Not in Sitemap',
        'noindex_pages': 'Noindex Directives',
        'missing_canonicals': 'Missing Canonicals',
        'missing_image_alt': 'Missing Image Alt Texts',
        'low_content_pages': 'Low Content Pages'
    }

    print(f"DEBUG TASKS: Selected issues: {selected_issues}")
    print(f"DEBUG TASKS: Client: {client}, Assignee: {assignee}, Due Date: {due_date}")

    for issue_key in selected_issues:
        print(f"DEBUG TASKS: Processing issue: {issue_key}")

        if issue_key not in audit_results['issues']:
            print(f"DEBUG TASKS: Issue {issue_key} not found in audit results")
            continue

        urls = audit_results['issues'][issue_key]
        print(f"DEBUG TASKS: Issue {issue_key} has {len(urls)} URLs")

        # Build description lines depending on issue type
        inlinks_keys = {'broken_links', 'redirection_links', 'redirect_chains'}
        multiple_keys = {'multiple_meta_titles', 'multiple_meta_description', 'multiple_h1'}
        low_content_key = 'low_content_pages'

        if issue_key in inlinks_keys:
            # Format as CSV: Type, Source, Destination, Anchor
            csv_lines = ['Type,Source,Destination,Anchor']
            for row in urls:
                csv_lines.append(f'"{row.get("type","")}","{row.get("source","")}","{row.get("destination","")}","{row.get("anchor","")}"')
            description_body = '\n'.join(csv_lines)
            url_list = list({r.get('destination','') for r in urls})
        elif issue_key in multiple_keys:
            lines = []
            for row in urls:
                lines.append(row.get('url',''))
                for el in row.get('elements', []):
                    lines.append(f'  {el}')
            description_body = '\n'.join(lines)
            url_list = [r.get('url','') for r in urls]
        elif issue_key == low_content_key:
            lines = [f'{r.get("url","")} — Word Count: {r.get("word_count","N/A")}' for r in urls]
            description_body = '\n'.join(lines)
            url_list = [r.get('url','') for r in urls]
        else:
            description_body = '\n'.join(urls)
            url_list = urls

        task_data = {
            'name': issue_names.get(issue_key, issue_key),
            'description': f'Fix {issue_names.get(issue_key, issue_key)} found during site audit\n\n{description_body}',
            'urls': url_list,
            'client': client,
            'assignee': assignee,
            'due_date': due_date
        }

        result = notion.create_task(NOTION_DATABASE_ID, task_data)
        print(f"DEBUG TASKS: Result for {issue_key}: {result}", flush=True)

        if result.get('success'):
            print(f"DEBUG TASKS: Successfully created task for {issue_key}", flush=True)
            created_tasks.append({
                'issue': issue_names.get(issue_key, issue_key),
                'page_id': result['page_id']
            })
        else:
            print(f"DEBUG TASKS: Failed to create task for {issue_key}: {result.get('message')}", flush=True)
            print(f"DEBUG TASKS: Full error result: {result}", flush=True)

    print(f"DEBUG TASKS: Total tasks created: {len(created_tasks)}")

    return jsonify({
        'success': True,
        'created_tasks': created_tasks,
        'total': len(created_tasks)
    })

@app.route('/api/slack/destinations', methods=['GET'])
def get_slack_destinations():
    """Get list of Slack channels and users"""
    if not SLACK_BOT_TOKEN:
        return jsonify({
            'error': True,
            'message': 'Slack Bot Token not configured'
        }), 400

    slack = SlackReporter(SLACK_BOT_TOKEN)
    result = slack.get_channels_and_users()

    if result.get('error'):
        return jsonify(result), 500

    return jsonify(result)

@app.route('/api/slack/send-report', methods=['POST'])
def send_slack_report():
    """Send audit report to Slack"""
    global audit_results

    if not audit_results:
        return jsonify({'error': True, 'message': 'No audit results available'}), 400

    if not SLACK_BOT_TOKEN:
        return jsonify({
            'error': True,
            'message': 'Slack Bot Token not configured'
        }), 400

    data = request.json
    channel_id = data.get('channel_id')
    format_type = data.get('format_type', 'summary')

    if not channel_id:
        return jsonify({'error': True, 'message': 'Channel/User ID required'}), 400

    slack = SlackReporter(SLACK_BOT_TOKEN)
    result = slack.send_report(channel_id, audit_results, format_type)

    if result.get('error'):
        return jsonify(result), 500

    return jsonify(result)

@app.route('/health')
def health():
    return jsonify({'status': 'ok'})

if __name__ == '__main__':
    port = int(os.getenv('SF_AUDIT_PORT', '5001'))
    print(f"Starting Site Audit Tool on port {port}...")
    app.run(debug=False, host='127.0.0.1', port=port)
