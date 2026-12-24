#!/usr/bin/env python3
"""
generate.py — Infographic Generator Entry Point
================================================
Reads a URL, extracts the best article sections,
and renders branded AVIF infographics.

Usage:
  python generate.py --url "https://example.com/article" --brand config/brand.json
  python generate.py --url "https://..." --brand config/brand.json --max-images 2
  python generate.py --text "pasted content..." --brand config/brand.json
  python generate.py --url "https://..." --brand config/brand-client2.json --output ./out
"""

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

# Force UTF-8 output on Windows (avoids CP1254 emoji crash)
if sys.stdout.encoding and sys.stdout.encoding.lower() != 'utf-8':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if sys.stderr.encoding and sys.stderr.encoding.lower() != 'utf-8':
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

import requests
from bs4 import BeautifulSoup

# Add parent dir to path so templates can be imported
sys.path.insert(0, str(Path(__file__).parent))

from templates import get_template, load_brand, save_image


# ─── SECTION SCORING ──────────────────────────────────────────────────────────

POWER_WORDS = {
    "signs": 3, "symptoms": 3, "warning": 3, "dangers": 3,
    "benefits": 3, "advantages": 3,
    "ways": 3, "tips": 3, "steps": 3, "guide": 2,
    "types": 3, "kinds": 2, "forms": 2, "categories": 2,
    "reasons": 3, "causes": 3, "effects": 3,
    "treatment": 3, "options": 2, "programs": 2,
    "how to": 3, "what is": 2, "what are": 2,
    "risk": 2, "factor": 2, "impact": 2,
    "facts": 2, "statistics": 2, "data": 1,
}

EXCLUDE_WORDS = [
    "about us", "contact", "related", "you may also", "comments",
    "author", "references", "sources", "read more", "subscribe",
    "newsletter", "cookie", "privacy", "terms", "sitemap",
]

TEMPLATE_TRIGGERS = {
    'list': ["signs", "symptoms", "steps", "tips", "ways", "benefits",
             "warning", "causes", "effects", "reasons", "risk", "dangers"],
    'grid': ["types", "options", "programs", "treatments", "services",
             "features", "categories", "kinds", "forms"],
    'stat': ["statistics", "data", "facts", "%", "percent", "study",
             "research", "survey", "according to"],
}


def score_section(section: dict) -> int:
    heading_lower = section.get('heading', '').lower()

    if any(ex in heading_lower for ex in EXCLUDE_WORDS):
        return -99

    score = 0

    # Power word check
    for word, pts in POWER_WORDS.items():
        if word in heading_lower:
            score += pts
            break  # Count only highest matching word

    # List items check
    item_count = len(section.get('items', []))
    if 3 <= item_count <= 8:
        score += 2
    elif item_count > 0:
        score += 1

    # Numbers check
    if section.get('has_numbers', False):
        score += 1

    # Word count check (sweet spot: 50–300)
    wc = section.get('word_count', 0)
    if 50 <= wc <= 300:
        score += 1

    # Position check (prefer earlier in article)
    if section.get('position_pct', 100) < 60:
        score += 1

    return score


def choose_template(section: dict) -> str:
    heading_lower = section.get('heading', '').lower()
    items = section.get('items', [])

    for template, triggers in TEMPLATE_TRIGGERS.items():
        if any(t in heading_lower for t in triggers):
            # Validate: grid needs 4+ items
            if template == 'grid' and len(items) < 4:
                return 'list'
            return template

    return 'list'  # Default


def select_sections(sections: list, max_images: int = 2) -> list:
    scored = [(score_section(s), s) for s in sections]
    scored.sort(key=lambda x: x[0], reverse=True)
    selected = [(score, s) for score, s in scored if score > 0][:max_images]
    if not selected and scored:
        selected = [scored[0]]  # At least return the best one
    return [s for _, s in selected]


# ─── CONTENT EXTRACTION ───────────────────────────────────────────────────────

HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/120.0.0.0 Safari/537.36'
    ),
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.5',
}


def fetch_url(url: str, retries: int = 2) -> str:
    """Fetch URL with retry and user-agent spoofing."""
    for attempt in range(retries + 1):
        try:
            resp = requests.get(url, headers=HEADERS, timeout=15)
            resp.raise_for_status()
            return resp.text
        except requests.exceptions.HTTPError as e:
            if e.response.status_code == 403:
                print(f"[ERROR] 403 Forbidden - site is blocking automated access.")
                print("   Try pasting the article text with --text instead.")
                sys.exit(1)
            if attempt < retries:
                time.sleep(2)
                continue
            raise
        except requests.exceptions.RequestException as e:
            if attempt < retries:
                time.sleep(2)
                continue
            raise


def extract_sections(html: str, url: str) -> dict:
    """Parse article HTML and extract structured section data."""
    soup = BeautifulSoup(html, 'lxml')

    # Remove noise
    for tag in soup.find_all(['nav', 'footer', 'header', 'aside',
                               'script', 'style', 'noscript',
                               'form', 'iframe', 'advertisement']):
        tag.decompose()

    # Get title
    title = ''
    h1 = soup.find('h1')
    if h1:
        title = h1.get_text(strip=True)
    if not title:
        meta_title = soup.find('meta', property='og:title')
        if meta_title:
            title = meta_title.get('content', '')
    if not title:
        title_tag = soup.find('title')
        if title_tag:
            title = title_tag.get_text(strip=True).split('|')[0].strip()

    # Get sections
    sections = []
    headings = soup.find_all(['h2', 'h3'])
    total = max(len(headings), 1)

    for idx, heading in enumerate(headings):
        heading_text = heading.get_text(strip=True)
        if not heading_text or len(heading_text) < 5:
            continue

        items = []
        words = []
        has_numbers = False

        # Walk siblings until next heading
        sibling = heading.find_next_sibling()
        while sibling and sibling.name not in ['h2', 'h3']:
            # Collect list items
            for li in sibling.find_all('li') if hasattr(sibling, 'find_all') else []:
                text = li.get_text(strip=True)
                if text and len(text) > 5:
                    # Truncate very long items
                    if len(text) > 100:
                        text = text[:97] + '...'
                    items.append(text)

            # If no list items, try strong tags as pseudo-list
            if not items:
                for strong in (sibling.find_all(['strong', 'b'])
                               if hasattr(sibling, 'find_all') else []):
                    text = strong.get_text(strip=True)
                    if text and 5 < len(text) < 60:
                        items.append(text)

            # Collect text for word count
            text = sibling.get_text(strip=True) if hasattr(sibling, 'get_text') else ''
            words.extend(text.split())

            # Check for numbers
            if re.search(r'\d+%|\d{4}|\d+ (people|patients|cases|studies)', text):
                has_numbers = True

            sibling = sibling.find_next_sibling() if hasattr(sibling, 'find_next_sibling') else None

        sections.append({
            'heading': heading_text,
            'items': items[:8],  # Cap at 8
            'word_count': len(words),
            'has_numbers': has_numbers,
            'position_pct': round((idx / total) * 100),
        })

    return {'title': title, 'url': url, 'sections': sections}


def _dedup(items: list) -> list:
    """Deduplicate list items preserving order."""
    seen = set()
    out = []
    for it in items:
        key = it[:40].lower()
        if key not in seen:
            seen.add(key)
            out.append(it)
    return out


def extract_from_text(text: str, url: str = '') -> dict:
    """Extract sections from pasted plain text."""
    lines = text.strip().split('\n')
    title = lines[0].strip() if lines else 'Article'
    sections = []

    current_heading = None
    current_items = []
    current_words = []

    for i, line in enumerate(lines[1:], 1):
        line = line.strip()
        if not line:
            continue

        # Detect headings (lines ending without period, shorter than 80 chars)
        is_heading = (len(line) < 80 and not line.endswith('.')
                      and not line.startswith('-')
                      and not line.startswith('•'))

        if is_heading and len(line) > 10:
            if current_heading:
                sections.append({
                    'heading': current_heading,
                    'items': _dedup(current_items)[:8],
                    'word_count': len(current_words),
                    'has_numbers': bool(re.search(r'\d+%|\d{4}', current_heading)),
                    'position_pct': round((i / len(lines)) * 100),
                })
            current_heading = line
            current_items = []
            current_words = []
        elif line.startswith(('- ', '• ', '* ', '→ ', '– ', '— ')):
            item = line[2:].strip()
            if item:
                current_items.append(item)
        else:
            # Plain paragraph text — also store as potential items
            current_words.extend(line.split())
            # Split long paragraphs into sentences usable as list items
            sentences = re.split(r'(?<=[.!?])\s+', line)
            for s in sentences:
                s = s.strip().rstrip('.')
                if 15 < len(s) < 120:
                    current_items.append(s)

    # Add final section
    if current_heading:
        sections.append({
            'heading': current_heading,
            'items': _dedup(current_items)[:8],
            'word_count': len(current_words),
            'has_numbers': bool(re.search(r'\d+%|\d{4}|\d+ (people|cases)', current_heading)),
            'position_pct': 90,
        })

    return {'title': title, 'url': url, 'sections': sections}


# ─── FILENAME GENERATION ──────────────────────────────────────────────────────

def slugify(text: str) -> str:
    """Convert heading text to a filename-safe slug."""
    text = text.lower().strip()
    text = re.sub(r'[^\w\s-]', '', text)
    text = re.sub(r'[\s_-]+', '-', text)
    return text[:50]


def make_output_filename(url: str, heading: str, idx: int, fmt: str,
                         article_title: str = '') -> str:
    """
    Generate a clean output filename matching the section heading.
    Format: {domain}-{section-slug}-infographic-{n}.{fmt}
    If no URL (text mode), uses article title slug as prefix.
    """
    parsed = urlparse(url)
    if parsed.netloc:
        prefix = parsed.netloc.replace('www.', '').replace('.', '-')
    elif article_title:
        prefix = slugify(article_title)[:30]
    else:
        prefix = 'infographic'

    slug = slugify(heading)
    return f"{prefix}-{slug}-infographic-{idx + 1}.{fmt}"


# ─── MAIN ─────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(
        description='Generate branded infographic images from an article URL.'
    )
    parser.add_argument('--url', help='Article URL to process')
    parser.add_argument('--text', help='Article text (alternative to URL)')
    parser.add_argument('--brand', default='config/brand.json',
                        help='Path to brand config JSON (default: config/brand.json)')
    parser.add_argument('--max-images', type=int, default=None,
                        help='Max infographics to generate (overrides brand config)')
    parser.add_argument('--output', default=None,
                        help='Output directory (overrides brand config)')
    parser.add_argument('--format', choices=['avif', 'webp', 'png'], default=None,
                        help='Output format (overrides brand config)')
    args = parser.parse_args()

    if not args.url and not args.text:
        parser.error('Provide either --url or --text')

    # ── Load brand ────────────────────────────────────────────────────────────
    print(f"\n[INFO] Loading brand config: {args.brand}")
    brand = load_brand(args.brand)

    # Apply CLI overrides
    if args.max_images:
        brand['output']['max_images_per_article'] = args.max_images
    if args.output:
        brand['output']['output_dir'] = args.output
    if args.format:
        brand['output']['format'] = args.format

    max_images = brand['output'].get('max_images_per_article', 2)
    output_dir = brand['output'].get('output_dir', './output')
    fmt = brand['output'].get('format', 'avif')

    os.makedirs(output_dir, exist_ok=True)

    url = args.url or ''

    # ── Fetch & extract content ───────────────────────────────────────────────
    if args.text:
        print("[INFO] Extracting sections from provided text...")
        article = extract_from_text(args.text, url)
    else:
        print(f"[INFO] Fetching article: {url}")
        html = fetch_url(url)
        print("[INFO] Extracting sections...")
        article = extract_sections(html, url)

    if not article['sections']:
        print("[ERROR] No sections found in the article.")
        print("   The article may use non-standard HTML. Try --text with pasted content.")
        sys.exit(1)

    print(f"   Found {len(article['sections'])} sections in: {article['title'][:60]}")

    # ── Select best sections ──────────────────────────────────────────────────
    print(f"[INFO] Selecting top {max_images} sections for visualization...")
    selected = select_sections(article['sections'], max_images)

    if not selected:
        print("[WARN] No high-scoring sections found. Using the first available section.")
        selected = article['sections'][:1]

    # ── Render infographics ───────────────────────────────────────────────────
    print(f"\n[INFO] Rendering {len(selected)} infographic(s)...\n")
    generated = []

    for idx, section in enumerate(selected):
        template_name = choose_template(section)

        # Enrich section with article context
        section['article_title'] = article['title'][:40]

        print(f"   [{idx + 1}/{len(selected)}] '{section['heading'][:50]}'")
        print(f"         Template: {template_name} | Items: {len(section['items'])}")

        # Render
        render_fn = get_template(template_name)
        img = render_fn(brand, section)

        # Build SEO metadata for the image
        site_name = brand.get('site', {}).get('name', '')
        site_url  = brand.get('site', {}).get('url', '')
        heading   = section['heading']
        items     = section.get('items', [])
        keywords  = ', '.join(
            [heading] +
            [w for w in heading.split() if len(w) > 4] +
            ([article['title']] if article['title'] != heading else [])
        )
        alt_text = (
            f"Infographic: {heading}. "
            + (f"Includes: {'; '.join(items[:3])}." if items else '')
        )
        img_meta = {
            'title':       f"{heading} - {site_name} Infographic",
            'alt':         alt_text,
            'description': (
                f"Infographic about '{heading}' from the article "
                f"'{article['title']}'. Created by {site_name}."
            ),
            'source_url':  url or '',
            'author':      site_name,
            'keywords':    keywords,
        }

        # Save with metadata — filename based on section heading
        filename = make_output_filename(
            url, heading, idx, fmt, article['title']
        )
        output_path = os.path.join(output_dir, filename)
        saved_path = save_image(img, output_path, brand, meta=img_meta)

        file_size = os.path.getsize(saved_path)
        print(f"         [OK] Saved: {saved_path} ({file_size / 1024:.1f} KB)\n")

        generated.append({
            'path': saved_path,
            'heading': section['heading'],
            'template': template_name,
            'size_kb': round(file_size / 1024, 1),
        })

    # ── Summary ───────────────────────────────────────────────────────────────
    total_kb = sum(g['size_kb'] for g in generated)
    print("=" * 55)
    print(f"[DONE] Generated {len(generated)} infographic(s) for:")
    print(f"   {url or '(text input)'}")
    print()
    for i, g in enumerate(generated, 1):
        print(f"   Image {i}: {os.path.basename(g['path'])}")
        print(f"      Section: \"{g['heading'][:50]}\"")
        print(f"      Template: {g['template']} | Size: {g['size_kb']} KB")
    print()
    print(f"   Output: {output_dir}")
    print(f"   Total: {total_kb:.1f} KB")
    print("=" * 55)

    return generated


if __name__ == '__main__':
    main()
