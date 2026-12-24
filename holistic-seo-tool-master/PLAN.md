# Content Brief Generator v3 — Implementation Plan

## Summary
Major rewrite: remove YouTube SERP, add Google Trends + AI Mode + URL evaluation, restructure output to 3 sections.

## Data Sources (5 API calls + 1 optional fetch)

### 1. Google SERP — `POST /v3/serp/google/organic/live/advanced`
- Existing, enrich top 10 extraction:
  - Core: title, url, meta description, domain, breadcrumb
  - Signals: rank_absolute, featured_snippet (true/false), rich snippets (FAQ/ratings/price), sitelinks, is_video, is_image
- Keep: PAA, People Also Search For, Autocomplete

### 2. Bing SERP — `POST /v3/serp/bing/organic/live/advanced`
- Fix: use full keyword (currently may be truncating)
- Extract top 10: titles, descriptions, breadcrumbs, related_searches, SERP features

### 3. Google Trends — `POST /v3/keywords_data/google_trends/explore/live`
- Config: location_code=2840, language_name="English", type="web", time_range="past_90_days"
- item_types: ["google_trends_queries_list"] (only 1 keyword allowed)
- Extract: data.top[] and data.rising[] arrays (each has {query, value})

### 4. Google AI Mode — `POST /v3/serp/google/ai_mode/live/advanced`
- Params: keyword, location_code, language_name="English"
- Response: items[0].type="ai_overview" with:
  - `markdown` — full AI response in markdown
  - `items[]` — array of ai_overview_element with text, markdown, links[], references[]
  - `references[]` — top-level array with {type, source, domain, url, title, text}
- Extract: markdown text, all references (domain, url, title, text)

### 5. Google Autocomplete — `POST /v3/serp/google/autocomplete/live/advanced`
- Keep as-is

### 6. URL Evaluation (optional) — server-side fetch + cheerio
- If user provides a URL, crawl it and extract:
  - Title, meta description, H1-H6, word count, internal/external links, keyword usage
- npm install cheerio (new dependency)
- Compare against SERP data to generate optimization suggestions

## Files to Modify

### `package.json` — add cheerio dependency
### `routes/content-brief.js` — complete rewrite
- Remove YouTube SERP + YouTube Autocomplete + Bing Autocomplete calls
- Add Google Trends + Google AI Mode calls
- Add optional URL crawl logic (fetch + cheerio)
- 5 parallel API calls + 1 sequential URL fetch
- Pass all data to generateContentBrief()

### `utils/content-brief.js` — complete rewrite
- Remove YouTube/Bing autocomplete parsing
- Add: parseTrendsQueries(items) — extract top + rising queries
- Add: parseAiMode(items) — extract markdown, references, structure analysis
- Add: parseUrlContent(html) — cheerio-based HTML extraction
- Add: analyzeExistingPage() — compare page vs SERP data
- Add: generateOptimizedArticle() — build article outline with all data
- Enrich parseGoogleItems() — add featured_snippet, rich_snippets, sitelinks, is_video, is_image
- Enrich parseBingItems() — full first page, SERP features
- New output structure: 3 sections

### `public/index.html` — update form
- Add optional URL input field to Content Brief form

### `public/js/app.js` — rewrite render functions
- Section 1: Optimized Article (title, meta, H1-H3, FAQ, internal links, resources)
- Section 2: What Did It Improve (bullet list of improvements — only if URL provided)
- Section 3: Raw SERP Data (collapsible: Google top 10, Bing, PAA, PASF, Trends, AI Overview)

### `public/css/style.css` — add new styles for article output, improvement list

## Output Structure

### If URL provided:
1. **Optimized Article** — SEO title, meta desc, H1/H2/H3 structure, FAQ, internal linking suggestions, recommended resources (from AI Mode references)
2. **What Did It Improve** — bullet list comparing old vs new
3. **Raw SERP Data** — collapsible

### If URL NOT provided:
1. **Full Article Outline** — suggested H1, meta title/desc, sections from PAA+Trends+AI+SERP, FAQ section, internal linking ideas, authority citations from AI Mode
2. *(Section 2 hidden — no comparison)*
3. **Raw SERP Data** — collapsible

## Execution Order
1. Install cheerio
2. Rewrite utils/content-brief.js
3. Rewrite routes/content-brief.js
4. Update public/index.html (add URL field)
5. Rewrite public/js/app.js render functions
6. Update public/css/style.css
7. Test end-to-end
