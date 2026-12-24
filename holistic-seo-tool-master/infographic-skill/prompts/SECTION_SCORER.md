# Section Scorer Prompt
# Use this prompt when asking Claude to select the best sections from parsed article data.
# Pass the list of extracted sections as JSON, get back ranked selections.

---

## Prompt Template

```
You are analyzing an article to select the best sections for infographic visualization.

Article Title: {article_title}
Article URL: {url}

Below are the sections extracted from the article. Each section has:
- heading: The H2 or H3 heading text
- items: Bullet points or list items found in this section (may be empty)
- word_count: Approximate word count of section body
- position_pct: How far into the article this section appears (0–100%)
- has_numbers: Whether the section contains numeric data

SECTIONS:
{sections_json}

## Your Task

Score each section and select the best {max_images} sections for infographics.

**Scoring rules:**
- +3 if heading contains: signs, symptoms, benefits, ways, tips, steps, types, 
  reasons, treatment, options, "how to", causes, effects, warning, risk, dangers
- +2 if items list has 3 to 8 entries
- +1 if has_numbers is true
- +1 if word_count is between 50 and 300
- +1 if position_pct is less than 60

**Exclusion rules (score = -99, never select):**
- Headings containing: "about us", "contact", "related", "you may also", 
  "comments", "author", "references", "sources", "read more"
- Sections with fewer than 2 items AND no power words in heading

**Template assignment:**
- Use "list" if: items has 3–8 entries AND heading has list-style power words
- Use "grid" if: items has 4–8 parallel short items (under 8 words each)
- Use "stat" if: section leads with a statistic, percentage, or year
- Use "list" as the default fallback

## Output Format

Respond ONLY with valid JSON, no other text:

{
  "selected": [
    {
      "heading": "exact heading text",
      "template": "list|grid|stat",
      "score": 7,
      "items": ["item 1", "item 2", "item 3"],
      "reason": "one sentence explaining why this section was chosen"
    },
    {
      "heading": "exact heading text", 
      "template": "list|grid|stat",
      "score": 5,
      "items": ["item 1", "item 2"],
      "reason": "one sentence explaining why this section was chosen"
    }
  ],
  "skipped": [
    {
      "heading": "heading that was not selected",
      "score": 2,
      "reason": "why it was skipped"
    }
  ]
}
```

## Usage in Code

```python
import anthropic
import json

def score_sections(article_title, url, sections, max_images=2):
    """
    Use Claude to intelligently score and select article sections.
    Falls back to algorithmic scoring if API unavailable.
    """
    client = anthropic.Anthropic()
    
    prompt = SECTION_SCORER_TEMPLATE.format(
        article_title=article_title,
        url=url,
        sections_json=json.dumps(sections, indent=2),
        max_images=max_images
    )
    
    message = client.messages.create(
        model="claude-sonnet-4-5-20250929",
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}]
    )
    
    result = json.loads(message.content[0].text)
    return result["selected"]
```

## Algorithmic Fallback (no API needed)

If you prefer not to use the API for scoring, use this pure Python implementation:

```python
POWER_WORDS = {
    "signs": 3, "symptoms": 3, "benefits": 3, "ways": 3, "tips": 3,
    "steps": 3, "types": 3, "reasons": 3, "treatment": 3, "options": 3,
    "causes": 3, "effects": 3, "warning": 3, "risk": 3, "dangers": 3,
    "how to": 3, "what is": 2, "guide": 2, "facts": 2
}

EXCLUDE_WORDS = [
    "about us", "contact", "related", "you may also", "comments",
    "author", "references", "sources", "read more", "subscribe"
]

def score_section(section):
    heading_lower = section["heading"].lower()
    
    # Exclusion check
    if any(ex in heading_lower for ex in EXCLUDE_WORDS):
        return -99
    
    score = 0
    
    # Power word check
    for word, pts in POWER_WORDS.items():
        if word in heading_lower:
            score += pts
            break  # Only count highest match
    
    # List items check
    item_count = len(section.get("items", []))
    if 3 <= item_count <= 8:
        score += 2
    
    # Numbers check
    if section.get("has_numbers", False):
        score += 1
    
    # Word count check
    wc = section.get("word_count", 0)
    if 50 <= wc <= 300:
        score += 1
    
    # Position check
    if section.get("position_pct", 100) < 60:
        score += 1
    
    return score

def select_sections(sections, max_images=2):
    scored = [(score_section(s), s) for s in sections]
    scored.sort(key=lambda x: x[0], reverse=True)
    return [s for score, s in scored if score > 0][:max_images]
```
