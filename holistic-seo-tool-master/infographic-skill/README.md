# Infographic Generator — Claude Code Integration Guide

## What This Does

Automatically generates **branded AVIF infographics** from any article URL.
Drop this folder into your SEO tool and Claude Code will know exactly how to use it.

---

## Quick Start

### 1. Install dependencies
```bash
pip install requests beautifulsoup4 pillow lxml
```

### 2. Add your logo
```bash
cp your-logo.jpg infographic-generator/config/logo.jpg
```

### 3. Configure your brand
Edit `config/brand.json` — update colors, URL, CTA text, logo path.

### 4. Run
```bash
cd infographic-generator
python generate.py --url "https://yoursite.com/article" --brand config/brand.json
```

---

## Folder Structure

```
infographic-generator/
│
├── SKILL.md                  ← Claude Code reads this first (instructions)
├── README.md                 ← This file
├── generate.py               ← Main entry point — run this
│
├── config/
│   ├── brand.json            ← Your brand: colors, logo, fonts, output settings
│   └── logo.jpg              ← Your logo file (add this yourself)
│
├── prompts/
│   ├── SYSTEM_PROMPT.md      ← Full Claude system prompt for standalone use
│   ├── SECTION_SCORER.md     ← Prompt + code for intelligent section selection
│   └── CONTENT_EXTRACTOR.md  ← Prompt + code for article content extraction
│
└── templates/
    ├── __init__.py            ← Template registry
    ├── base_renderer.py       ← Shared utilities (brand loader, fonts, logo, footer)
    ├── list_template.py       ← Numbered list layout (5 Signs of X, Steps to Y)
    └── grid_template.py       ← 3×2 card grid layout (Options, Types, Programs)
```

---

## CLI Reference

```bash
# Standard usage
python generate.py --url "https://..." --brand config/brand.json

# Limit to 1 image
python generate.py --url "https://..." --max-images 1

# Use a different brand config (e.g., different client)
python generate.py --url "https://..." --brand config/brand-client2.json

# Custom output directory
python generate.py --url "https://..." --output ./my-images

# If site blocks scraping, paste text directly
python generate.py --text "$(cat article.txt)" --brand config/brand.json

# Override output format
python generate.py --url "https://..." --format png
```

---

## How to Add to Your SEO Tool

### Option A — Direct Python import

```python
# In your SEO tool's Python code:
import sys
sys.path.insert(0, './infographic-generator')

from generate import fetch_url, extract_sections, select_sections, choose_template
from templates import get_template, load_brand, save_image

def generate_infographics(url, brand_path='infographic-generator/config/brand.json'):
    brand = load_brand(brand_path)
    html = fetch_url(url)
    article = extract_sections(html, url)
    selected = select_sections(article['sections'], max_images=2)
    
    results = []
    for idx, section in enumerate(selected):
        section['article_title'] = article['title']
        template_name = choose_template(section)
        render_fn = get_template(template_name)
        img = render_fn(brand, section)
        path = f"output/{idx+1}-infographic.avif"
        save_image(img, path, brand)
        results.append(path)
    
    return results
```

### Option B — CLI subprocess call

```python
import subprocess

def run_infographic_generator(url):
    result = subprocess.run(
        ['python', 'infographic-generator/generate.py',
         '--url', url,
         '--brand', 'infographic-generator/config/brand.json',
         '--output', './output'],
        capture_output=True, text=True
    )
    print(result.stdout)
    if result.returncode != 0:
        print("Error:", result.stderr)
```

### Option C — Claude Code instruction (add to your tool's CLAUDE.md)

```markdown
## Infographic Generator

When the user asks to generate infographics for an article, use the infographic generator:

1. Read the skill file: infographic-generator/SKILL.md
2. Run: python infographic-generator/generate.py --url "[URL]" --brand infographic-generator/config/brand.json
3. Report the generated files and their sizes back to the user.

If the URL returns a 403, ask the user to paste the article content and use --text instead.
```

---

## Customizing for Multiple Clients / Brands

Create a separate brand config for each client:

```bash
cp config/brand.json config/brand-client2.json
# Edit brand-client2.json with new colors, logo, URL, CTA
python generate.py --url "..." --brand config/brand-client2.json
```

**Minimum required changes per brand:**
- `colors.primary` — main brand color (hex)
- `colors.accent` — secondary/accent color (hex)
- `logo.path` — path to logo file
- `site.name` — company name
- `site.url` — website URL (shown in footer)
- `site.cta` — call to action text

---

## Adding a New Template

1. Create `templates/my_template.py` with a `render(brand, section) -> PIL.Image` function
2. Register it in `templates/__init__.py`:
   ```python
   from .my_template import render as my_render
   TEMPLATES['mytype'] = my_render
   ```
3. Add trigger words to `TEMPLATE_TRIGGERS` in `generate.py`:
   ```python
   'mytype': ['keyword1', 'keyword2'],
   ```

---

## Output Files

Generated images follow this naming convention:
```
{domain}-{section-slug}-infographic-{n}.avif

Example:
rrtampa-com-5-signs-xanax-addiction-infographic-1.avif
rrtampa-com-treatment-pathways-infographic-2.avif
```

---

## Troubleshooting

| Problem | Solution |
|---|---|
| `403 Forbidden` on URL | Use `--text` with pasted article content |
| `FileNotFoundError: logo.jpg` | Add logo to `config/logo.jpg` |
| `AVIF not supported` | Upgrade Pillow: `pip install pillow --upgrade` |
| `Font not found` | Update font paths in `brand.json` for your OS |
| No sections found | Article uses non-standard HTML — use `--text` |
| Sections scoring 0 | Add the section's keyword to `POWER_WORDS` in `generate.py` |

---

## Requirements

```
Python >= 3.8
Pillow >= 9.1.0    (AVIF support)
requests >= 2.28
beautifulsoup4 >= 4.11
lxml >= 4.9
```

Install all:
```bash
pip install requests beautifulsoup4 pillow lxml
```
