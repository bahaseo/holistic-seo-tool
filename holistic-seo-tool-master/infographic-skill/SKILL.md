---
name: infographic-generator
description: >
  Automatically generates branded infographic images from article URLs.
  Extracts content structure (headings, lists, key points), selects the
  best sections to visualize, and renders pixel-perfect AVIF images
  matching the brand identity. Use when the user provides a URL and
  wants infographics generated for an article or blog post.
---

# Infographic Generator Skill

## What This Skill Does

Given a URL, this skill:
1. Scrapes and parses the article structure (H1, H2, H3, lists, key stats)
2. Scores and selects the best N sections for visualization (default: 2)
3. Picks the right visual template for each section type
4. Renders 1204×683px images as AVIF with full brand identity
5. Returns the image paths ready for CMS insertion

## When to Use This Skill

Trigger this skill when the user says things like:
- "Generate infographics for this article: [URL]"
- "Create images for [URL]"
- "Make visuals to go with [URL]"
- "Add infographics to this post: [URL]"
- "Run the infographic tool on [URL]"

## File Structure

```
infographic-generator/
├── SKILL.md                  ← You are here (Claude Code reads this first)
├── config/
│   └── brand.json            ← Brand colors, fonts, logo path, defaults
├── prompts/
│   ├── SYSTEM_PROMPT.md      ← Full system prompt for standalone use
│   ├── SECTION_SCORER.md     ← Prompt for selecting best sections
│   └── CONTENT_EXTRACTOR.md  ← Prompt for parsing article structure
├── templates/
│   ├── list_template.py      ← Numbered list / signs / steps layout
│   ├── grid_template.py      ← Feature grid / options / programs layout
│   ├── stat_template.py      ← Statistics / numbers / data layout
│   └── base_renderer.py      ← Shared rendering utilities + brand loader
└── generate.py               ← Main entry point (run this)
```

## How to Run

```bash
# Basic usage
python generate.py --url "https://example.com/article" --brand config/brand.json

# With options
python generate.py \
  --url "https://example.com/article" \
  --brand config/brand.json \
  --max-images 2 \
  --output ./output \
  --format avif
```

## Dependencies

```bash
pip install requests beautifulsoup4 pillow lxml
```

## Step-by-Step Implementation Guide for Claude Code

When a user asks you to generate infographics for a URL, follow these steps:

### Step 1 — Read brand config
Load `config/brand.json` to get colors, logo path, fonts, and defaults.

### Step 2 — Fetch and parse the article
Use `requests` + `BeautifulSoup` to fetch the URL. Extract:
- Page title (H1 or `<title>`)
- All H2/H3 section headings
- List items (`<ul>`, `<ol>`) within each section
- Any `<strong>` or highlighted text near headings
- Numeric data patterns (percentages, counts, years)

### Step 3 — Score sections
For each H2/H3 section, score it on:
- **Title pattern match** (+3 if matches keywords like "signs", "benefits", "ways", "tips", "steps", "types", "reasons", "symptoms", "treatment", "how to", "what is")
- **Has list items** (+2 if section contains 3–8 bullet/list items)
- **Has numbers** (+1 if title or content contains numeric data)
- **Content density** (+1 if section has 50–300 words)
- **Is near top** (+1 if within first 60% of article)
Select the top N sections by score (default N=2).

### Step 4 — Choose template per section
- **list_template**: Section has numbered/bulleted items → good for "Signs of X", "Steps to Y", "Benefits of Z"
- **grid_template**: Section has 4–8 parallel items → good for "Types of X", "Treatment Options", "Features"
- **stat_template**: Section leads with a statistic or numeric claim → good for "X% of people...", "In 2024..."

### Step 5 — Render images
Call the appropriate template with the extracted section data and brand config.
Save output as AVIF (quality=72, effort=6, chromaSubsampling='4:4:4').

### Step 6 — Return results
Print the output file paths and a summary of what was generated.

## Brand Configuration

Edit `config/brand.json` to change colors, logo, and sizing:

```json
{
  "colors": {
    "primary": "#3D5166",
    "accent": "#8BB8B8",
    "accent_light": "#A8CECE",
    "background": "#F7FAFA",
    "white": "#FFFFFF",
    "body_text": "#4A5D6A"
  },
  "logo": {
    "path": "config/logo.jpg",
    "width_in_image": 190,
    "background": "#FFFFFF",
    "padding": 10
  },
  "output": {
    "width": 1204,
    "height": 683,
    "format": "avif",
    "quality": 72,
    "max_images_per_article": 2
  },
  "site": {
    "name": "Riverside Recovery",
    "url": "rrtampa.com",
    "cta": "Help Is Available — Call Today"
  },
  "fonts": {
    "serif_bold": "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "serif_regular": "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    "sans_bold": "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "sans_regular": "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "sans_condensed": "/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf",
    "sans_condensed_bold": "/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf"
  }
}
```

## Adding a New Template

To add a new visual layout, create a file in `templates/` that:
1. Accepts `(brand: dict, section: dict) -> PIL.Image`
2. Where `section` has keys: `title`, `items` (list of strings), `subtitle` (optional)
3. Calls `base_renderer.py` helpers for logo, footer, and brand colors

## Troubleshooting

| Problem | Fix |
|---|---|
| 403 on URL fetch | Add `headers={'User-Agent': 'Mozilla/5.0...'}` to requests |
| Logo not found | Check `config/brand.json` → `logo.path` is correct relative path |
| AVIF not supported | Run `pip install pillow --upgrade` (needs Pillow 9.1+) |
| Font not found | Update font paths in `brand.json` for your OS |
| No sections scored | Article may use non-standard HTML — try `lxml` parser |
