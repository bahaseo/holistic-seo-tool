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

const REDIRECT_URI = 'http://localhost:3000/api/google-analytics/oauth2callback';

const SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
];

// In-memory token store (keyed by state)
const tokenStore = {};

function createOAuthClient() {
  return new google.auth.OAuth2(client_id, client_secret, REDIRECT_URI);
}

// Step 1: Generate auth URL
router.get('/auth-url', (req, res) => {
  const oauth2Client = createOAuthClient();
  const state = Math.random().toString(36).substring(2, 15);
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    state,
    prompt: 'select_account consent',
  });
  res.json({ url, state });
});

// Step 2: OAuth2 callback
router.get('/oauth2callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.send(`
      <script>
        window.opener.postMessage({ type: 'ga-auth-error', error: '${error}' }, '*');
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
        window.opener.postMessage({ type: 'ga-auth-success', state: '${state}' }, '*');
        window.close();
      </script>
    `);
  } catch (err) {
    console.error('GA OAuth callback error:', err.message);
    res.send(`
      <script>
        window.opener.postMessage({ type: 'ga-auth-error', error: 'token_exchange_failed' }, '*');
        window.close();
      </script>
    `);
  }
});

// Step 3: List GA4 properties via Admin API
router.post('/properties', async (req, res) => {
  const { state } = req.body;
  const tokens = tokenStore[state];
  if (!tokens) return res.status(401).json({ error: 'Not authenticated. Please sign in again.' });

  try {
    const oauth2Client = createOAuthClient();
    oauth2Client.setCredentials(tokens);

    const analyticsAdmin = google.analyticsadmin({ version: 'v1beta', auth: oauth2Client });
    const response = await analyticsAdmin.accountSummaries.list({ pageSize: 200 });

    const properties = [];
    for (const account of (response.data.accountSummaries || [])) {
      for (const prop of (account.propertySummaries || [])) {
        properties.push({
          propertyId: prop.property.replace('properties/', ''),
          displayName: prop.displayName,
          accountName: account.displayName,
        });
      }
    }

    res.json({ properties });
  } catch (err) {
    console.error('GA properties error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Helper: compute date range strings
function computeDateRange(rangeKey) {
  const today = new Date();
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() - 1); // Yesterday (GA data is delayed)

  let startDate;
  switch (rangeKey) {
    case '30d':
      startDate = new Date(endDate);
      startDate.setDate(startDate.getDate() - 29);
      break;
    case '90d':
      startDate = new Date(endDate);
      startDate.setDate(startDate.getDate() - 89);
      break;
    case '6m':
      startDate = new Date(endDate);
      startDate.setMonth(startDate.getMonth() - 6);
      break;
    case '12m':
      startDate = new Date(endDate);
      startDate.setMonth(startDate.getMonth() - 12);
      break;
    default:
      startDate = new Date(endDate);
      startDate.setDate(startDate.getDate() - 29);
  }

  return {
    startDate: startDate.toISOString().split('T')[0],
    endDate: endDate.toISOString().split('T')[0],
  };
}

// Compute the previous period of same length
function computePreviousPeriod(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const daysDiff = Math.round((end - start) / (1000 * 60 * 60 * 24));

  const prevEnd = new Date(start);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - daysDiff);

  return {
    startDate: prevStart.toISOString().split('T')[0],
    endDate: prevEnd.toISOString().split('T')[0],
  };
}

// Format date as YYYY-MM-DD
function fmtDate(d) {
  return d.toISOString().split('T')[0];
}

// Step 4: Fetch analytics data
router.post('/report', async (req, res) => {
  const { state, propertyId, dateRange, compare } = req.body;

  if (!state || !propertyId || !dateRange) {
    return res.status(400).json({ error: 'Missing required fields: state, propertyId, dateRange' });
  }

  const tokens = tokenStore[state];
  if (!tokens) return res.status(401).json({ error: 'Not authenticated. Please sign in again.' });

  try {
    const oauth2Client = createOAuthClient();
    oauth2Client.setCredentials(tokens);

    const analyticsData = google.analyticsdata({ version: 'v1beta', auth: oauth2Client });
    const property = `properties/${propertyId}`;

    const { startDate, endDate } = computeDateRange(dateRange);
    const prev = compare ? computePreviousPeriod(startDate, endDate) : null;

    // Build date ranges array
    const dateRanges = [{ startDate, endDate }];
    if (prev) {
      dateRanges.push({ startDate: prev.startDate, endDate: prev.endDate });
    }

    // ── 1. Scorecards: Sessions, Total Users, New Users ──
    const scorecardsReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'newUsers' },
          { name: 'bounceRate' },
          { name: 'averageSessionDuration' },
          { name: 'screenPageViews' },
        ],
      },
    });

    // ── 2. Organic traffic (filter sessionDefaultChannelGroup == Organic Search) ──
    const organicReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [{ name: 'sessions' }],
        dimensionFilter: {
          filter: {
            fieldName: 'sessionDefaultChannelGroup',
            stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
          },
        },
      },
    });

    // ── 3. Social traffic ──
    const socialReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [{ name: 'sessions' }],
        dimensionFilter: {
          filter: {
            fieldName: 'sessionDefaultChannelGroup',
            stringFilter: { matchType: 'EXACT', value: 'Organic Social' },
          },
        },
      },
    });

    // ── 4. AI traffic (chatgpt, claude, gemini, perplexity, grok, copilot) ──
    const aiReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        metrics: [{ name: 'sessions' }],
        dimensionFilter: {
          orGroup: {
            expressions: [
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'chatgpt', caseSensitive: false } } },
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'claude', caseSensitive: false } } },
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'gemini', caseSensitive: false } } },
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'perplexity', caseSensitive: false } } },
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'grok', caseSensitive: false } } },
              { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'CONTAINS', value: 'copilot', caseSensitive: false } } },
            ],
          },
        },
      },
    });

    // ── 5. Traffic Acquisition by Channel Group ──
    const channelReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'bounceRate' },
          { name: 'averageSessionDuration' },
          { name: 'conversions' },
        ],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 15,
      },
    });

    // ── 6. Referral Traffic ──
    const referralReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: 'sessionSource' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'bounceRate' },
        ],
        dimensionFilter: {
          filter: {
            fieldName: 'sessionDefaultChannelGroup',
            stringFilter: { matchType: 'EXACT', value: 'Referral' },
          },
        },
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 15,
      },
    });

    // ── 7. City breakdown ──
    const cityReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: 'city' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
        ],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 20,
      },
    });

    // ── 8. Sessions over time (for line chart) ──
    const timeSeriesReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: 'date' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
        ],
        orderBys: [{ dimension: { dimensionName: 'date' } }],
        limit: 400,
      },
    });

    // ── 9. Top Landing Pages ──
    const landingPagesReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: 'landingPagePlusQueryString' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'bounceRate' },
          { name: 'averageSessionDuration' },
        ],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 20,
      },
    });

    // ── 10. Device Category ──
    const deviceReq = analyticsData.properties.runReport({
      property,
      requestBody: {
        dateRanges,
        dimensions: [{ name: 'deviceCategory' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
        ],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
      },
    });

    // Execute all requests in parallel
    const [
      scorecardsRes,
      organicRes,
      socialRes,
      aiRes,
      channelRes,
      referralRes,
      cityRes,
      timeSeriesRes,
      landingPagesRes,
      deviceRes,
    ] = await Promise.all([
      scorecardsReq,
      organicReq,
      socialReq,
      aiReq,
      channelReq,
      referralReq,
      cityReq,
      timeSeriesReq,
      landingPagesReq,
      deviceReq,
    ]);

    // GA4 Data API with multiple date ranges:
    // - metricHeaders: lists each metric once (count = requested metrics)
    // - metricValues per row: flat array of length (metricsRequested * numDateRanges)
    //   ordered as [range0_m0, range0_m1, ..., range1_m0, range1_m1, ...]
    const numDateRanges = dateRanges.length;

    // Helper: extract metric values from a no-dimension (scalar) report
    function extractScalar(report, metricIndex, rangeIndex = 0) {
      const rows = report.data.rows || [];
      if (rows.length === 0) return 0;
      const headers = report.data.metricHeaders || [];
      const metricsPerRange = headers.length;
      const vals = rows[0].metricValues || [];
      // If the values array is larger than headers, it contains multiple ranges
      const actualMetricsPerRange = vals.length > metricsPerRange
        ? Math.floor(vals.length / numDateRanges)
        : metricsPerRange;
      const idx = rangeIndex * actualMetricsPerRange + metricIndex;
      if (idx >= vals.length) return 0;
      return parseFloat(vals[idx]?.value || '0');
    }

    // Helper: extract rows with dimensions (for a specific date range)
    function extractDimensionReport(report, rangeIndex = 0) {
      const rows = report.data.rows || [];
      if (rows.length === 0) return [];
      const headers = report.data.metricHeaders || [];
      const metricsPerRange = headers.length;
      // Determine actual metrics per range from first row
      const firstRowVals = rows[0].metricValues || [];
      const actualMetricsPerRange = firstRowVals.length > metricsPerRange
        ? Math.floor(firstRowVals.length / numDateRanges)
        : metricsPerRange;

      // Deduplicate by dimension key, picking the correct range slice
      const map = new Map();
      for (const row of rows) {
        const dims = (row.dimensionValues || []).map(d => d.value);
        const key = dims.join('|||');
        const offset = rangeIndex * actualMetricsPerRange;
        const allVals = row.metricValues || [];
        const metrics = allVals.slice(offset, offset + actualMetricsPerRange).map(m => parseFloat(m.value || '0'));
        if (!map.has(key)) {
          map.set(key, { dims, metrics });
        }
      }
      return Array.from(map.values());
    }

    // Build response
    const scorecards = {
      sessions: extractScalar(scorecardsRes, 0, 0),
      totalUsers: extractScalar(scorecardsRes, 1, 0),
      newUsers: extractScalar(scorecardsRes, 2, 0),
      bounceRate: extractScalar(scorecardsRes, 3, 0),
      avgSessionDuration: extractScalar(scorecardsRes, 4, 0),
      pageViews: extractScalar(scorecardsRes, 5, 0),
      organicSessions: extractScalar(organicRes, 0, 0),
      socialSessions: extractScalar(socialRes, 0, 0),
      aiSessions: extractScalar(aiRes, 0, 0),
    };

    let prevScorecards = null;
    if (compare) {
      prevScorecards = {
        sessions: extractScalar(scorecardsRes, 0, 1),
        totalUsers: extractScalar(scorecardsRes, 1, 1),
        newUsers: extractScalar(scorecardsRes, 2, 1),
        bounceRate: extractScalar(scorecardsRes, 3, 1),
        avgSessionDuration: extractScalar(scorecardsRes, 4, 1),
        pageViews: extractScalar(scorecardsRes, 5, 1),
        organicSessions: extractScalar(organicRes, 0, 1),
        socialSessions: extractScalar(socialRes, 0, 1),
        aiSessions: extractScalar(aiRes, 0, 1),
      };
    }

    // Channel breakdown
    const channelData = extractDimensionReport(channelRes, 0);
    const channelPrev = compare ? extractDimensionReport(channelRes, 1) : null;

    // Referral
    const referralData = extractDimensionReport(referralRes, 0);

    // City
    const cityData = extractDimensionReport(cityRes, 0);

    // Time series
    const timeSeriesData = extractDimensionReport(timeSeriesRes, 0);

    // Landing pages
    const landingPagesData = extractDimensionReport(landingPagesRes, 0);

    // Device
    const deviceData = extractDimensionReport(deviceRes, 0);

    res.json({
      propertyId,
      dateRange: { startDate, endDate },
      previousPeriod: prev,
      scorecards,
      prevScorecards,
      channels: channelData.map(r => ({
        channel: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
        bounceRate: r.metrics[2],
        avgDuration: r.metrics[3],
        conversions: r.metrics[4],
      })),
      channelsPrev: channelPrev ? channelPrev.map(r => ({
        channel: r.dims[0],
        sessions: r.metrics[0],
      })) : null,
      referrals: referralData.map(r => ({
        source: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
        bounceRate: r.metrics[2],
      })),
      cities: cityData.map(r => ({
        city: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
      })),
      timeSeries: timeSeriesData.map(r => ({
        date: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
      })),
      landingPages: landingPagesData.map(r => ({
        page: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
        bounceRate: r.metrics[2],
        avgDuration: r.metrics[3],
      })),
      devices: deviceData.map(r => ({
        device: r.dims[0],
        sessions: r.metrics[0],
        users: r.metrics[1],
      })),
    });
  } catch (err) {
    console.error('GA report error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
