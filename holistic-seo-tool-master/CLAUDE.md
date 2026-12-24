# SEO Rank Tracker

## Project Overview
Multi-functional SEO rank tracking tool with a web-based interface. Uses DataForSEO API for all search engine data.

## Architecture
- **Backend**: Node.js + Express (server.js)
- **Frontend**: Vanilla HTML/CSS/JS served as static files from /public
- **API Layer**: Route modules in /routes, one per feature

## Directory Structure
```
seo-tool/
├── server.js              # Express server entry point
├── routes/
│   ├── google-serp.js     # Google organic rank checker
│   ├── bing-serp.js       # Bing organic rank checker
│   └── google-maps.js     # Google Maps/local rank checker
├── public/
│   ├── index.html         # Single-page app shell with sidebar
│   ├── css/style.css      # All styles
│   └── js/app.js          # Frontend logic and API calls
├── .env                   # API credentials (not committed)
└── package.json
```

## API Integration
All routes call DataForSEO REST API v3 using Basic Auth (base64-encoded login:password).

### Endpoints Used
- Google SERP: `POST https://api.dataforseo.com/v3/serp/google/organic/live/advanced`
- Bing SERP: `POST https://api.dataforseo.com/v3/serp/bing/organic/live/advanced`
- Google Maps: `POST https://api.dataforseo.com/v3/serp/google/maps/live/advanced`

## Commands
- `npm install` — install dependencies
- `npm run dev` — start with hot reload (nodemon)
- `npm start` — production start

## Planned Features
- People Also Asked extraction
- Autocomplete suggestions
- Related search terms
- Content optimization scoring

## Infographic Generator

Skill lives in `infographic-skill/`. Full docs: `infographic-skill/SKILL.md`

When generating infographics, run from the `infographic-skill/` directory:
```
python generate.py --url "[URL]" --brand config/brand.json --output ../infographic-output --format png
```

If the URL returns a 403, use `--text` with pasted article content instead.

To add a new client brand: copy `infographic-skill/config/brand.json`, update colors/logo/url, pass `--brand config/brand-newclient.json`.

Font paths are set for **Windows** in `brand.json` (Arial/Georgia). Update for Linux/Mac if needed.

The Express API route is `routes/infographic.js`:
- `POST /api/infographic/generate` — generate from URL
- `POST /api/infographic/generate-text` — generate from pasted text
- Generated images served at `/infographic-output/`

Python deps required: `pip install requests beautifulsoup4 pillow lxml`
