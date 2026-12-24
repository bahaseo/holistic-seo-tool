# SEO Rank Tracker

A web-based SEO rank tracking tool that checks keyword rankings across Google, Bing, and Google Maps using the DataForSEO API.

## Features

- **Google SERP Rank Checker** — Check organic Google rankings for any keyword, location, and domain
- **Bing SERP Rank Checker** — Check organic Bing rankings for any keyword, location, and domain
- **Google Maps Rank Checker** — Check local pack rankings for a business name and location
- Displays top 5 results with target domain/business highlighting
- Clean sidebar navigation for switching between tools

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure API credentials

Copy the example env file and add your DataForSEO credentials:

```bash
cp .env.example .env
```

Edit `.env` with your DataForSEO login and password. Sign up at [dataforseo.com](https://dataforseo.com) if you don't have an account.

### 3. Start the server

```bash
# Development (auto-reload)
npm run dev

# Production
npm start
```

Open `http://localhost:3000` in your browser.

## API Reference

| Endpoint | Method | Body |
|---|---|---|
| `/api/google-serp` | POST | `{ keyword, location, domain }` |
| `/api/bing-serp` | POST | `{ keyword, location, domain }` |
| `/api/google-maps` | POST | `{ businessName, location }` |

## Tech Stack

- Node.js + Express
- Vanilla HTML/CSS/JS (no framework dependencies)
- DataForSEO API v3
