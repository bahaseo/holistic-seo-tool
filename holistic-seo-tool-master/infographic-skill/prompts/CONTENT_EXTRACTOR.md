# Content Extractor Prompt
# Use this when the article content is available as raw text/HTML
# and you want Claude to extract structured section data from it.

---

## Prompt Template

```
You are extracting structured content from an article for infographic generation.

Article URL: {url}
Raw Content:
---
{raw_content}
---

## Your Task

Extract all meaningful content sections from this article. 
Ignore navigation, headers, footers, ads, author bios, and unrelated sidebars.

For each section, extract:
1. The heading (H2 or H3 text)
2. Up to 8 key list items or bullet points from that section
3. The approximate word count of the section body
4. Whether the section contains numeric data (percentages, years, counts)
5. The position in the article as a percentage (0 = top, 100 = bottom)

Keep list items SHORT (under 12 words each). If items are longer, summarize them.
Strip HTML tags from all text.

## Output Format

Respond ONLY with valid JSON, no other text:

{
  "title": "article title",
  "sections": [
    {
      "heading": "Section Heading Text",
      "items": [
        "First list item or key point",
        "Second list item or key point",
        "Third list item or key point"
      ],
      "word_count": 150,
      "has_numbers": false,
      "position_pct": 25
    }
  ]
}
```

## Usage in Code

```python
import anthropic
import json

def extract_content(url, raw_html):
    """
    Use Claude to extract structured section data from raw article HTML.
    """
    from bs4 import BeautifulSoup
    
    # Pre-process: strip to text to reduce token usage
    soup = BeautifulSoup(raw_html, 'lxml')
    
    # Remove noise elements
    for tag in soup.find_all(['nav', 'footer', 'header', 'aside', 
                               'script', 'style', 'noscript']):
        tag.decompose()
    
    # Get clean text (cheaper to send to Claude)
    text = soup.get_text(separator='\n', strip=True)
    # Truncate to 6000 chars to stay within token budget
    text = text[:6000]
    
    client = anthropic.Anthropic()
    
    prompt = CONTENT_EXTRACTOR_TEMPLATE.format(
        url=url,
        raw_content=text
    )
    
    message = client.messages.create(
        model="claude-haiku-4-5-20251001",  # Use Haiku — cheaper for extraction
        max_tokens=2048,
        messages=[{"role": "user", "content": prompt}]
    )
    
    result = json.loads(message.content[0].text)
    return result
```

## Pure Python Fallback (no API needed)

For faster and cheaper extraction without Claude API:

```python
import re
from bs4 import BeautifulSoup

def extract_sections_algorithmically(html, url):
    """
    Extract sections using BeautifulSoup without Claude API.
    Less intelligent but works for well-structured articles.
    """
    soup = BeautifulSoup(html, 'lxml')
    
    # Remove noise
    for tag in soup.find_all(['nav', 'footer', 'header', 'aside', 
                               'script', 'style', 'noscript']):
        tag.decompose()
    
    # Find title
    title = ""
    h1 = soup.find('h1')
    if h1:
        title = h1.get_text(strip=True)
    else:
        title_tag = soup.find('title')
        if title_tag:
            title = title_tag.get_text(strip=True).split('|')[0].strip()
    
    sections = []
    headings = soup.find_all(['h2', 'h3'])
    total = len(headings)
    
    for idx, heading in enumerate(headings):
        heading_text = heading.get_text(strip=True)
        if not heading_text or len(heading_text) < 5:
            continue
        
        # Get content between this heading and the next
        items = []
        words = []
        has_numbers = False
        
        sibling = heading.find_next_sibling()
        while sibling and sibling.name not in ['h2', 'h3']:
            # Collect list items
            for li in sibling.find_all('li'):
                text = li.get_text(strip=True)
                if text and len(text) > 5:
                    # Truncate long items
                    if len(text) > 80:
                        text = text[:77] + "..."
                    items.append(text)
            
            # Check for strong/b tags as pseudo-list items
            if not items:
                for strong in sibling.find_all(['strong', 'b']):
                    text = strong.get_text(strip=True)
                    if text and len(text) > 5:
                        items.append(text)
            
            # Collect word count
            text = sibling.get_text(strip=True)
            words.extend(text.split())
            
            # Check for numbers
            if re.search(r'\d+%|\d{4}|\d+ (people|patients|cases)', text):
                has_numbers = True
            
            sibling = sibling.find_next_sibling()
        
        sections.append({
            "heading": heading_text,
            "items": items[:8],  # Max 8 items
            "word_count": len(words),
            "has_numbers": has_numbers,
            "position_pct": round((idx / max(total, 1)) * 100)
        })
    
    return {"title": title, "sections": sections}
```
