const express = require('express');
const router = express.Router();
const { google } = require('googleapis');
const path = require('path');

const CLIENT_SECRET_PATH = path.join(
  __dirname,
  '..',
  'client_secret_739410604544-elf35ij3v0riujg6kgb258g2vefctent.apps.googleusercontent.com.json'
);

const credentials = require(CLIENT_SECRET_PATH);
const { client_id, client_secret } = credentials.web;

// Redirect URI must match what is registered in Google Cloud Console
const REDIRECT_URI = 'http://localhost:3000/api/keyword-cannibalism/oauth2callback';

const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];

// In-memory token store (keyed by state)
const tokenStore = {};

function createOAuthClient() {
  return new google.auth.OAuth2(client_id, client_secret, REDIRECT_URI);
}

// Step 1: Generate auth URL
router.get('/auth-url', (req, res) => {
  const oauth2Client = createOAuthClient();
  // Use a simple state token
  const state = Math.random().toString(36).substring(2, 15);
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    state,
    prompt: 'select_account consent',
  });
  res.json({ url, state });
});

// Step 2: OAuth2 callback — exchange code for tokens
router.get('/oauth2callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.send(`
      <script>
        window.opener.postMessage({ type: 'gsc-auth-error', error: '${error}' }, '*');
        window.close();
      </script>
    `);
  }

  try {
    const oauth2Client = createOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    tokenStore[state] = tokens;

    res.send(`
      <script>
        window.opener.postMessage({ type: 'gsc-auth-success', state: '${state}' }, '*');
        window.close();
      </script>
    `);
  } catch (err) {
    console.error('OAuth callback error:', err.message);
    res.send(`
      <script>
        window.opener.postMessage({ type: 'gsc-auth-error', error: 'token_exchange_failed' }, '*');
        window.close();
      </script>
    `);
  }
});

// Step 3: Get list of GSC properties
router.post('/properties', async (req, res) => {
  const { state } = req.body;
  const tokens = tokenStore[state];
  if (!tokens) return res.status(401).json({ error: 'Not authenticated. Please sign in again.' });

  try {
    const oauth2Client = createOAuthClient();
    oauth2Client.setCredentials(tokens);

    const sc = google.searchconsole({ version: 'v1', auth: oauth2Client });
    const response = await sc.sites.list();
    const sites = (response.data.siteEntry || []).map(s => ({
      url: s.siteUrl,
      permissionLevel: s.permissionLevel,
    }));

    res.json({ sites });
  } catch (err) {
    console.error('Properties error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Normalize a URL: strip utm/tracking params, page params, fbclid, etc.
// Merge fragment (#) with base URL by stripping the fragment (treat as same page)
function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);

    // Strip fragment — example.com/article#section → example.com/article
    u.hash = '';

    // Remove known noise params
    const paramsToRemove = [
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
      'fbclid', 'gclid', 'msclkid', 'ref', '_ga', 'page',
    ];
    for (const p of paramsToRemove) {
      u.searchParams.delete(p);
    }

    // If any query params remain after cleanup, keep them; otherwise strip ?
    let result = u.origin + u.pathname;
    const remaining = u.searchParams.toString();
    if (remaining) result += '?' + remaining;

    // Remove trailing slash for consistency (but preserve root /)
    if (result.endsWith('/') && result !== u.origin + '/') {
      result = result.replace(/\/$/, '');
    }

    return result;
  } catch {
    return null;
  }
}

// Should we completely ignore this URL?
function shouldIgnoreUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const params = u.searchParams;

    // Ignore pagination pages — any URL with /page/ in the path (fix #6)
    if (/\/page\//i.test(u.pathname)) return true;

    // Ignore if it has tracking/noise params
    const ignoredParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'msclkid', 'page', '_ga'];
    for (const p of ignoredParams) {
      if (params.has(p)) return true;
    }

    // Ignore if there's any query string at all (the ? rule)
    if (u.search) return true;

    return false;
  } catch {
    return true;
  }
}

// Determine if the gap between the top URL and others is too large to be true cannibalism (fix #2)
// Logic: the 2nd-highest URL must have at least 15% of the top URL's impressions
function hasSignificantCompetition(sortedUrls) {
  if (sortedUrls.length < 2) return false;
  const topImpressions = sortedUrls[0][1].impressions;
  if (topImpressions === 0) return false;
  // At least one other URL must have >= 15% of the top URL's impressions
  for (let i = 1; i < sortedUrls.length; i++) {
    const ratio = sortedUrls[i][1].impressions / topImpressions;
    if (ratio >= 0.15) return true;
  }
  return false;
}

// Step 4: Run cannibalism analysis
router.post('/analyze', async (req, res) => {
  const { state, siteUrl, dateRange } = req.body;

  if (!state || !siteUrl || !dateRange) {
    return res.status(400).json({ error: 'Missing required fields: state, siteUrl, dateRange' });
  }

  const tokens = tokenStore[state];
  if (!tokens) return res.status(401).json({ error: 'Not authenticated. Please sign in again.' });

  // Date ranges
  const today = new Date();
  const endDate = today.toISOString().split('T')[0];
  let startDate;
  if (dateRange === '3m') {
    const d = new Date(today); d.setMonth(d.getMonth() - 3);
    startDate = d.toISOString().split('T')[0];
  } else if (dateRange === '6m') {
    const d = new Date(today); d.setMonth(d.getMonth() - 6);
    startDate = d.toISOString().split('T')[0];
  } else {
    const d = new Date(today); d.setMonth(d.getMonth() - 12);
    startDate = d.toISOString().split('T')[0];
  }

  try {
    const oauth2Client = createOAuthClient();
    oauth2Client.setCredentials(tokens);
    const sc = google.searchconsole({ version: 'v1', auth: oauth2Client });

    // Fetch query+page data in pages (max 25k rows per request)
    const allRows = [];
    let startRow = 0;
    const ROW_LIMIT = 25000;

    while (true) {
      const response = await sc.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate,
          endDate,
          dimensions: ['query', 'page'],
          rowLimit: ROW_LIMIT,
          startRow,
          dataState: 'all',
        },
      });

      const rows = response.data.rows || [];
      allRows.push(...rows);

      if (rows.length < ROW_LIMIT) break;
      startRow += ROW_LIMIT;
      // Safety cap at 200k rows
      if (startRow >= 200000) break;
    }

    // Group by query → map of normalizedUrl → { clicks, impressions }
    // queryMap[query][normalizedUrl] = { clicks, impressions }
    const queryMap = {};

    for (const row of allRows) {
      const [query, pageUrl] = row.keys;
      const clicks = row.clicks || 0;
      const impressions = row.impressions || 0;

      // Skip low-volume queries (< 250 impressions across all pages will be filtered later)
      const normUrl = normalizeUrl(pageUrl);
      if (!normUrl) continue;

      // Skip URLs with unwanted params
      if (shouldIgnoreUrl(pageUrl)) continue;

      if (!queryMap[query]) queryMap[query] = {};
      if (!queryMap[query][normUrl]) {
        queryMap[query][normUrl] = { clicks: 0, impressions: 0 };
      }
      queryMap[query][normUrl].clicks += clicks;
      queryMap[query][normUrl].impressions += impressions;
    }

    // Find cannibalism: queries where more than one URL genuinely competes
    const cannibalism = [];

    for (const [query, urlMap] of Object.entries(queryMap)) {
      // Fix #1: Only count URLs that individually have >= 250 impressions
      const qualifiedUrls = Object.entries(urlMap).filter(
        ([, metrics]) => metrics.impressions >= 250
      );

      // Need at least 2 URLs each with >= 250 impressions
      if (qualifiedUrls.length < 2) continue;

      // Fix #5: If more than 5 URLs qualify, skip — likely a site-wide/navigational query
      if (qualifiedUrls.length > 5) continue;

      // Sort by impressions desc, then clicks desc
      qualifiedUrls.sort((a, b) => {
        if (b[1].impressions !== a[1].impressions) return b[1].impressions - a[1].impressions;
        return b[1].clicks - a[1].clicks;
      });

      // Fix #2: Check that competition is significant (2nd URL >= 15% of top URL impressions)
      if (!hasSignificantCompetition(qualifiedUrls)) continue;

      const totalImpressions = qualifiedUrls.reduce((sum, [, m]) => sum + m.impressions, 0);
      const totalClicks = qualifiedUrls.reduce((sum, [, m]) => sum + m.clicks, 0);

      cannibalism.push({
        query,
        totalImpressions,
        totalClicks,
        urls: qualifiedUrls.map(([url, metrics]) => ({
          url,
          clicks: metrics.clicks,
          impressions: metrics.impressions,
        })),
      });
    }

    // Sort by total impressions desc
    cannibalism.sort((a, b) => b.totalImpressions - a.totalImpressions);

    res.json({
      siteUrl,
      dateRange: { startDate, endDate },
      totalQueriesAnalyzed: Object.keys(queryMap).length,
      cannibalisedCount: cannibalism.length,
      results: cannibalism,
    });
  } catch (err) {
    console.error('Cannibalism analyze error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
