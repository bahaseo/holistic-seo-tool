/**
 * SF Site Audit Route
 * Spawns the Python/Flask site_audit_app.py as a sidecar process
 * and proxies /api/sf-site-audit/* requests to it.
 *
 * Google enrichment uses a stored OAuth refresh token — no per-user login needed.
 * One-time setup:
 *   node scripts/setup-sf-auth.js
 * This opens a browser, you sign in once, and the refresh token is saved to .env.
 *
 * Endpoints provided:
 *   GET  /properties            — list all GSC sites + GA4 properties
 *   POST /enrich                — per-URL GSC + GA4 + Ahrefs enrichment
 *   POST /ahrefs-inject         — inject Ahrefs backlink data (called by Claude MCP)
 *   GET  /ahrefs-check/:siteUrl — check if Ahrefs data exists
 */

const express    = require('express');
const router     = express.Router();
const { spawn }  = require('child_process');
const axios      = require('axios');
const path       = require('path');
const fs         = require('fs');
const { google } = require('googleapis');

// ── Flask sidecar config ──────────────────────────────────────────────────────

const SKILL_DIR        = path.join(__dirname, '..', 'site-audit-skill');
const FLASK_PORT       = 5001;
const FLASK_BASE       = `http://127.0.0.1:${FLASK_PORT}`;
const START_TIMEOUT_MS = 30000;
const AUDIT_TIMEOUT_MS = 3600000; // 1 h

let flaskProc  = null;
let flaskReady = false;

// ── Google OAuth config ───────────────────────────────────────────────────────

const CLIENT_SECRET_FILE = path.join(
  __dirname, '..',
  'client_secret_739410604544-elf35ij3v0riujg6kgb258g2vefctent.apps.googleusercontent.com.json'
);
const REDIRECT_URI = 'http://localhost:3000/api/google-analytics/oauth2callback';

// Ahrefs data store: domainKey → injected data
const ahrefsStore = {};

/**
 * Returns an OAuth2 client pre-loaded with the stored refresh token.
 * The googleapis library auto-refreshes the access token as needed.
 * Throws a descriptive error if setup hasn't been run yet.
 */
function getOAuthClient() {
  const refreshToken = process.env.SF_AUDIT_REFRESH_TOKEN;
  if (!refreshToken) {
    throw new Error(
      'Google enrichment not set up. Run: node scripts/setup-sf-auth.js — ' +
      'sign in once and the refresh token will be saved automatically.'
    );
  }
  let clientSecretData;
  try {
    clientSecretData = JSON.parse(fs.readFileSync(CLIENT_SECRET_FILE)).web;
  } catch {
    throw new Error(`Client secret file not found: ${CLIENT_SECRET_FILE}`);
  }
  const client = new google.auth.OAuth2(
    clientSecretData.client_id,
    clientSecretData.client_secret,
    REDIRECT_URI
  );
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

// ── Flask helpers ─────────────────────────────────────────────────────────────

async function pollHealth(deadline) {
  while (Date.now() < deadline) {
    try {
      await axios.get(`${FLASK_BASE}/health`, { timeout: 1500 });
      return true;
    } catch {
      await new Promise(r => setTimeout(r, 600));
    }
  }
  return false;
}

async function ensureFlask() {
  if (flaskReady && flaskProc && !flaskProc.killed) return true;

  if (flaskProc && !flaskProc.killed) {
    flaskProc.kill();
    flaskProc  = null;
    flaskReady = false;
  }

  console.log('[sf-audit] Starting Flask sidecar…');

  flaskProc = spawn('python', ['site_audit_app.py'], {
    cwd: SKILL_DIR,
    env: { ...process.env, SF_AUDIT_PORT: String(FLASK_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  flaskProc.stdout.on('data', d => console.log('[sf-audit-py]', d.toString().trim()));
  flaskProc.stderr.on('data', d => console.error('[sf-audit-py]', d.toString().trim()));
  flaskProc.on('exit', (code) => {
    console.log(`[sf-audit] Flask exited (code ${code})`);
    flaskReady = false;
    flaskProc  = null;
  });

  flaskReady = await pollHealth(Date.now() + START_TIMEOUT_MS);
  if (!flaskReady) { flaskProc?.kill(); flaskProc = null; }
  return flaskReady;
}

process.on('exit',    () => { flaskProc?.kill(); });
process.on('SIGTERM', () => { flaskProc?.kill(); process.exit(0); });
process.on('SIGINT',  () => { flaskProc?.kill(); process.exit(0); });

// ═══════════════════════════════════════════════════════════════════════════════
// FLASK PROXY ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/sf-site-audit/audit
router.post('/audit', async (req, res) => {
  const ready = await ensureFlask();
  if (!ready) {
    return res.status(503).json({
      error: 'Could not start the Screaming Frog audit service. ' +
             'Make sure Python and Flask are installed (pip install -r site-audit-skill/requirements.txt).'
    });
  }
  try {
    const response = await axios.post(`${FLASK_BASE}/api/audit`, req.body, { timeout: AUDIT_TIMEOUT_MS });
    res.json(response.data);
  } catch (err) {
    const msg = err.response?.data?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg });
  }
});

// POST /api/sf-site-audit/generate-tasks
router.post('/generate-tasks', async (req, res) => {
  if (!flaskReady || !flaskProc) {
    return res.status(400).json({ error: 'No active audit session — run an audit first.' });
  }
  try {
    const response = await axios.post(`${FLASK_BASE}/api/generate-tasks`, req.body, { timeout: 120000 });
    res.json(response.data);
  } catch (err) {
    const msg = err.response?.data?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg });
  }
});

// GET /api/sf-site-audit/slack/destinations
router.get('/slack/destinations', async (req, res) => {
  if (!flaskReady || !flaskProc) {
    return res.status(400).json({ error: 'No active audit session.' });
  }
  try {
    const response = await axios.get(`${FLASK_BASE}/api/slack/destinations`, { timeout: 15000 });
    res.json(response.data);
  } catch (err) {
    const msg = err.response?.data?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg });
  }
});

// POST /api/sf-site-audit/slack/send-report
router.post('/slack/send-report', async (req, res) => {
  if (!flaskReady || !flaskProc) {
    return res.status(400).json({ error: 'No active audit session.' });
  }
  try {
    const response = await axios.post(`${FLASK_BASE}/api/slack/send-report`, req.body, { timeout: 30000 });
    res.json(response.data);
  } catch (err) {
    const msg = err.response?.data?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// GOOGLE PROPERTIES  — lists all GSC sites + GA4 properties
// ═══════════════════════════════════════════════════════════════════════════════

// GET /api/sf-site-audit/properties
router.get('/properties', async (req, res) => {
  try {
    const authClient = getOAuthClient();

    const analyticsAdmin = google.analyticsadmin({ version: 'v1beta', auth: authClient });
    const sc             = google.searchconsole({ version: 'v1', auth: authClient });

    const [gaResp, gscResp] = await Promise.all([
      analyticsAdmin.accountSummaries.list({ pageSize: 200 }),
      sc.sites.list(),
    ]);

    const ga4Properties = [];
    for (const account of (gaResp.data.accountSummaries || [])) {
      for (const prop of (account.propertySummaries || [])) {
        ga4Properties.push({
          propertyId:   prop.property.replace('properties/', ''),
          displayName:  prop.displayName,
          accountName:  account.displayName,
        });
      }
    }

    const gscSites = (gscResp.data.siteEntry || []).map(s => ({
      url:             s.siteUrl,
      permissionLevel: s.permissionLevel,
    }));

    res.json({ ga4Properties, gscSites });
  } catch (err) {
    console.error('[sf-audit] properties error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// ENRICHMENT  — per-URL GSC + GA4 + Ahrefs data
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/sf-site-audit/enrich
// Body: { gscSiteUrl, ga4PropertyId, urls: [fullUrls…] }
router.post('/enrich', async (req, res) => {
  const { gscSiteUrl, ga4PropertyId, urls } = req.body;

  if (!gscSiteUrl || !ga4PropertyId || !Array.isArray(urls) || urls.length === 0) {
    return res.status(400).json({ error: 'Missing: gscSiteUrl, ga4PropertyId, urls[]' });
  }

  try {
    const authClient    = getOAuthClient();
    const sc            = google.searchconsole({ version: 'v1', auth: authClient });
    const analyticsData = google.analyticsdata({ version: 'v1beta', auth: authClient });
    const property      = `properties/${ga4PropertyId}`;

    // 12-month date range (data delayed 1 day)
    const endDate   = new Date();
    endDate.setDate(endDate.getDate() - 1);
    const startDate = new Date(endDate);
    startDate.setMonth(startDate.getMonth() - 12);
    const startStr = startDate.toISOString().split('T')[0];
    const endStr   = endDate.toISOString().split('T')[0];

    // ── 1. GSC: clicks + impressions per page, 12 months ─────────────────────
    const gscPagesReq = sc.searchanalytics.query({
      siteUrl: gscSiteUrl,
      requestBody: {
        startDate: startStr,
        endDate:   endStr,
        dimensions: ['page'],
        rowLimit:   25000,
        dataState:  'all',
      },
    });

    // ── 2. GA4: sessions + users + avgDuration per pagePath ───────────────────
    const ga4PagesReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges: [{ startDate: startStr, endDate: endStr }],
        dimensions: [{ name: 'pagePath' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'averageSessionDuration' },
        ],
        limit: 25000,
      },
    });

    // ── 3. GA4: per-source sessions (ChatGPT / Claude / Gemini / Bing / Yahoo / DuckDuckGo)
    const ga4SourcesReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges: [{ startDate: startStr, endDate: endStr }],
        dimensions: [{ name: 'pagePath' }, { name: 'sessionSource' }],
        metrics:    [{ name: 'sessions' }],
        dimensionFilter: {
          orGroup: {
            expressions: [
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'chatgpt',    caseSensitive: false } } },
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'claude',     caseSensitive: false } } },
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'gemini',     caseSensitive: false } } },
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'bing',       caseSensitive: false } } },
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'yahoo',      caseSensitive: false } } },
              { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'CONTAINS', value: 'duckduckgo', caseSensitive: false } } },
            ],
          },
        },
        limit: 25000,
      },
    });

    // Fire all three API calls in parallel
    const [gscRes, ga4Res, ga4SrcRes] = await Promise.all([gscPagesReq, ga4PagesReq, ga4SourcesReq]);

    // ── 4. URL Inspection (indexed status + last crawl date) ──────────────────
    // Limited to first 50 URLs to respect the API quota
    const urlsToInspect = urls.filter(u => u.startsWith('http')).slice(0, 50);
    const inspectionMap = {};

    const BATCH = 5;
    for (let i = 0; i < urlsToInspect.length; i += BATCH) {
      const batch = urlsToInspect.slice(i, i + BATCH);
      await Promise.all(batch.map(async (url) => {
        try {
          const r   = await sc.urlInspection.index.inspect({
            requestBody: { inspectionUrl: url, siteUrl: gscSiteUrl },
          });
          const idx = r.data?.inspectionResult?.indexStatusResult;
          inspectionMap[url] = {
            indexingState: idx?.indexingState || 'UNKNOWN',
            lastCrawlTime: idx?.lastCrawlTime || null,
          };
        } catch {
          inspectionMap[url] = { indexingState: 'UNKNOWN', lastCrawlTime: null };
        }
      }));
      if (i + BATCH < urlsToInspect.length) {
        await new Promise(r => setTimeout(r, 300));
      }
    }

    // ── Build lookup maps ─────────────────────────────────────────────────────

    // GSC: fullUrl → { clicks, impressions, ctr, position }
    const gscMap = {};
    for (const row of (gscRes.data.rows || [])) {
      const url = row.keys[0];
      gscMap[url] = {
        clicks:      row.clicks      || 0,
        impressions: row.impressions || 0,
        ctr:         row.ctr         || 0,
        position:    row.position    || 0,
      };
      // also index trailing-slash variant for matching
      const alt = url.endsWith('/') ? url.slice(0, -1) : url + '/';
      if (!gscMap[alt]) gscMap[alt] = gscMap[url];
    }

    // GA4 pages: pagePath → { sessions, users, avgDuration }
    const ga4Map = {};
    for (const row of (ga4Res.data.rows || [])) {
      const p = row.dimensionValues[0]?.value || '/';
      ga4Map[p] = {
        sessions:    parseFloat(row.metricValues[0]?.value || '0'),
        users:       parseFloat(row.metricValues[1]?.value || '0'),
        avgDuration: parseFloat(row.metricValues[2]?.value || '0'),
      };
    }

    // GA4 sources: pagePath → { chatgpt, claude, gemini, bing, yahoo, duckduckgo }
    const srcMap = {};
    for (const row of (ga4SrcRes.data.rows || [])) {
      const p   = row.dimensionValues[0]?.value || '/';
      const src = (row.dimensionValues[1]?.value || '').toLowerCase();
      const n   = parseFloat(row.metricValues[0]?.value || '0');
      if (!srcMap[p]) srcMap[p] = { chatgpt: 0, claude: 0, gemini: 0, bing: 0, yahoo: 0, duckduckgo: 0 };
      if      (src.includes('chatgpt'))    srcMap[p].chatgpt    += n;
      else if (src.includes('claude'))     srcMap[p].claude     += n;
      else if (src.includes('gemini'))     srcMap[p].gemini     += n;
      else if (src.includes('bing'))       srcMap[p].bing       += n;
      else if (src.includes('yahoo'))      srcMap[p].yahoo      += n;
      else if (src.includes('duckduckgo')) srcMap[p].duckduckgo += n;
    }

    // Ahrefs store lookup
    const domainKey  = gscSiteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
    const ahrefsData = ahrefsStore[domainKey] || null;

    // ── Build per-URL enrichment result ──────────────────────────────────────
    const enriched = urls.map(url => {
      let pagePath = '/';
      try { pagePath = new URL(url).pathname; } catch {}

      const gsc  = gscMap[url] || { clicks: 0, impressions: 0, ctr: 0, position: 0 };
      const ga4  = ga4Map[pagePath] || { sessions: 0, users: 0, avgDuration: 0 };
      const src  = srcMap[pagePath] || { chatgpt: 0, claude: 0, gemini: 0, bing: 0, yahoo: 0, duckduckgo: 0 };
      const insp = inspectionMap[url] || null;

      let daysSinceCrawl = null;
      if (insp?.lastCrawlTime) {
        daysSinceCrawl = Math.floor((Date.now() - new Date(insp.lastCrawlTime).getTime()) / 86400000);
      }

      // Ahrefs backlinks: per-URL preferred, domain-level as fallback
      let backlinks = null;
      if (ahrefsData) {
        backlinks = ahrefsData.urlBacklinks?.[url]
          ?? ahrefsData.urlBacklinks?.[pagePath]
          ?? ahrefsData.backlinks
          ?? null;
      }

      return {
        url,
        gsc,
        ga4,
        sources: src,
        indexingState:  insp?.indexingState || null,
        daysSinceCrawl,
        backlinks,
      };
    });

    res.json({
      enriched,
      dateRange: { startDate: startStr, endDate: endStr },
      hasAhrefs: !!ahrefsData,
    });

  } catch (err) {
    console.error('[sf-audit] enrich error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// AHREFS INJECTION  (Claude fetches via MCP, then POSTs here)
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/sf-site-audit/ahrefs-inject
// Body: { siteUrl, data: { urlBacklinks: { url → count }, backlinks?: number } }
router.post('/ahrefs-inject', (req, res) => {
  const { siteUrl, data } = req.body;
  if (!siteUrl || !data) return res.status(400).json({ error: 'Missing siteUrl or data' });

  const key = siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
  ahrefsStore[key] = { ...data, injectedAt: new Date().toISOString() };
  console.log(`[sf-audit] Ahrefs data injected for ${key}:`, Object.keys(data.urlBacklinks || {}).length, 'URLs');
  res.json({ ok: true, key });
});

// GET /api/sf-site-audit/ahrefs-check/:siteUrl
router.get('/ahrefs-check/:siteUrl', (req, res) => {
  const key  = decodeURIComponent(req.params.siteUrl).replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
  const data = ahrefsStore[key] || null;
  res.json({ key, hasData: !!data, injectedAt: data?.injectedAt || null });
});

module.exports = router;
