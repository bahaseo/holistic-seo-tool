require('dotenv').config({ path: require('path').join(__dirname, '.env'), override: true });
const express = require('express');
const cors = require('cors');
const path = require('path');

const serpCheckerRoutes = require('./routes/serp-checker');
const locationsRoutes = require('./routes/locations');
const gmbAuditRoutes = require('./routes/gmb-audit');
const contentBriefRoutes = require('./routes/content-brief');
const infographicRoutes = require('./routes/infographic');
const contentAuditRoutes = require('./routes/content-audit');
const keywordCannibalism = require('./routes/keyword-cannibalism');
const googleAnalytics = require('./routes/google-analytics');
const contentFreshness = require('./routes/content-freshness');
const siteAudit = require('./routes/site-audit');
const sfSiteAudit = require('./routes/sf-site-audit');
const googleAdsAuth = require('./routes/google-ads-auth');
const googleAds     = require('./routes/google-ads');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// Serve generated infographic images
app.use('/infographic-output', express.static(path.join(__dirname, 'infographic-output')));

// API routes
app.use('/api/serp-checker', serpCheckerRoutes);
app.use('/api/locations', locationsRoutes);
app.use('/api/gmb-audit', gmbAuditRoutes);
app.use('/api/content-brief', contentBriefRoutes);
app.use('/api/infographic', infographicRoutes);
app.use('/api/content-audit', contentAuditRoutes);
app.use('/api/keyword-cannibalism', keywordCannibalism);
app.use('/api/google-analytics', googleAnalytics);
app.use('/api/content-freshness', contentFreshness);
app.use('/api/site-audit', siteAudit);
app.use('/api/sf-site-audit', sfSiteAudit);
app.use('/api/google-ads', googleAdsAuth);
app.use('/api/google-ads', googleAds);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
