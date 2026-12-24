/**
 * Google Ads Audit Route
 * GET  /api/google-ads/accounts  — list accessible ad accounts
 * POST /api/google-ads/audit     — run full account audit via Claude AI
 */

const express    = require('express');
const axios      = require('axios');
const { google } = require('googleapis');
const fs         = require('fs');
const path       = require('path');
const Anthropic  = require('@anthropic-ai/sdk');

const router = express.Router();

// In-memory store for the last audit (single-user tool)
let lastAuditContext = null;

const CLIENT_SECRET_FILE = path.join(
  __dirname, '..',
  'client_secret_739410604544-elf35ij3v0riujg6kgb258g2vefctent.apps.googleusercontent.com.json'
);
const REDIRECT_URI = 'http://localhost:4000/api/google-ads/oauth2callback';
const ADS_BASE     = 'https://googleads.googleapis.com/v20';

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getAccessToken() {
  const secret       = JSON.parse(fs.readFileSync(CLIENT_SECRET_FILE)).web;
  const oauth2Client = new google.auth.OAuth2(secret.client_id, secret.client_secret, REDIRECT_URI);
  oauth2Client.setCredentials({ refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN });
  const { token } = await oauth2Client.getAccessToken();
  return token;
}

function adsHeaders(token, loginCustomerId = null) {
  const h = {
    'Authorization':  `Bearer ${token}`,
    'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN,
    'Content-Type':   'application/json',
  };
  if (loginCustomerId) h['login-customer-id'] = loginCustomerId;
  return h;
}

function micros(val) {
  return val ? (val / 1e6).toFixed(2) : '0.00';
}

function pct(val) {
  return val != null ? (val * 100).toFixed(2) + '%' : null;
}

// ── GET /accounts ─────────────────────────────────────────────────────────────

router.get('/accounts', async (req, res) => {
  if (!process.env.GOOGLE_ADS_REFRESH_TOKEN) {
    return res.status(401).json({ error: 'Not authenticated. Visit /api/google-ads/auth first.' });
  }

  try {
    const token = await getAccessToken();

    // List all accessible customer resource names
    const listResp = await axios.get(`${ADS_BASE}/customers:listAccessibleCustomers`, {
      headers: adsHeaders(token),
    });

    const resourceNames = listResp.data.resourceNames || [];
    if (!resourceNames.length) return res.json({ accounts: [] });

    const customerIds = resourceNames.map(rn => rn.replace('customers/', '').replace(/-/g, ''));

    // Step 1: identify which accessible accounts are MCCs
    const topLevelAccounts = await Promise.all(
      customerIds.map(async cid => {
        try {
          const r = await axios.post(
            `${ADS_BASE}/customers/${cid}/googleAds:search`,
            { query: 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager, customer.status FROM customer LIMIT 1' },
            { headers: adsHeaders(token, cid) }
          );
          const c = r.data.results?.[0]?.customer;
          return { id: cid, name: c?.descriptiveName || null, currency: c?.currencyCode || 'USD', isManager: c?.manager || false, status: c?.status || 'UNKNOWN' };
        } catch { return { id: cid, name: null, isManager: false, status: 'UNKNOWN', currency: 'USD' }; }
      })
    );

    const mccAccounts = topLevelAccounts.filter(a => a.isManager && a.name);

    // Step 2: for each MCC, query customer_client to get named sub-accounts
    const subAccountMap = {};
    for (const mcc of mccAccounts) {
      try {
        const r = await axios.post(
          `${ADS_BASE}/customers/${mcc.id}/googleAds:search`,
          { query: 'SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level = 1' },
          { headers: adsHeaders(token, mcc.id) }
        );
        (r.data.results || []).forEach(row => {
          const cc = row.customerClient;
          if (cc?.id) subAccountMap[String(cc.id)] = {
            id: String(cc.id), name: cc.descriptiveName || null,
            currency: cc.currencyCode || 'USD', isManager: cc.manager || false,
            status: cc.status || 'ENABLED', mccId: mcc.id,
          };
        });
      } catch { /* skip */ }
    }

    // Step 3: merge — prefer sub-account map names over top-level results
    const accounts = topLevelAccounts.map(a => {
      const sub = subAccountMap[a.id];
      return {
        id:        a.id,
        name:      a.name || sub?.name || `Account ${a.id}`,
        currency:  a.currency || sub?.currency || 'USD',
        isManager: a.isManager || sub?.isManager || false,
        status:    a.status !== 'UNKNOWN' ? a.status : (sub?.status || 'UNKNOWN'),
        mccId:     sub?.mccId || null,
      };
    });

    // Also add any sub-accounts from MCC not in the top-level list
    Object.values(subAccountMap).forEach(sub => {
      if (!accounts.find(a => a.id === sub.id)) {
        accounts.push({ ...sub });
      }
    });

    // Sort: ENABLED first, then by name; filter out UNKNOWN nameless accounts
    const sorted = accounts
      .filter(a => !(a.status === 'UNKNOWN' && a.name.startsWith('Account ')))
      .sort((a, b) => {
        const statusOrder = { ENABLED: 0, PAUSED: 1, CANCELED: 2, CLOSED: 3 };
        const sa = statusOrder[a.status] ?? 9;
        const sb = statusOrder[b.status] ?? 9;
        if (sa !== sb) return sa - sb;
        return (a.name || '').localeCompare(b.name || '');
      });

    res.json({ accounts: sorted });
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    console.error('Google Ads /accounts error:', msg);
    res.status(500).json({ error: msg });
  }
});

// ── POST /extract ─────────────────────────────────────────────────────────────

router.post('/extract', async (req, res) => {
  const { description } = req.body;
  if (!description || description.trim().length < 50) {
    return res.status(400).json({ error: 'Description too short' });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set' });
  }

  const prompt = `You are a business context extractor for a Google Ads audit tool.

Given the business description below, extract structured facts. Return ONLY a JSON object with no preamble, no markdown fences, no explanation.

If a fact cannot be confidently extracted, return null for that field. Do not guess.

Business description:
"""
${description.trim()}
"""

Return this exact JSON structure:
{
  "business_name": "string or null",
  "physical_location": { "city": "string or null", "state_or_region": "string or null", "country": "string or null" },
  "service_area": { "scope": "local or regional or national or international or null", "geographic_markets": [] },
  "industry_classification": { "primary": "one of the 19 options", "confidence": "high or medium or low" },
  "primary_services": [],
  "target_customers": "string or null",
  "specializations": [],
  "extraction_notes": "string or null"
}

Industry options (use exact strings): "Healthcare — Addiction Treatment", "Healthcare — Mental Health", "Healthcare — Medical / Dental", "Legal Services", "Home Services", "Local Services", "Ecommerce — Physical Goods", "Ecommerce — Digital Goods / Software", "B2B SaaS", "Education — Higher Ed / Universities", "Education — Online Courses / Training", "Financial Services", "Insurance", "Real Estate", "Automotive", "Travel & Hospitality", "Professional Services", "Nonprofit", "Other"`;

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const message   = await anthropic.messages.create({
      model:    'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    });
    const extracted = JSON.parse(message.content[0].text.trim());
    res.json({ success: true, extracted });
  } catch (err) {
    console.error('Extract error:', err.message);
    res.status(500).json({ error: err.message, fallback: true });
  }
});

// ── POST /audit ───────────────────────────────────────────────────────────────

function parseAuditJson(raw) {
  let text = raw.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  const start = text.indexOf('{');
  const end   = text.lastIndexOf('}');
  if (start !== -1 && end !== -1) text = text.slice(start, end + 1);

  // Attempt 1: direct parse
  try { return JSON.parse(text); } catch (_) {}

  // Attempt 2: remove trailing commas before ] or }
  const step1 = text.replace(/,(\s*[}\]])/g, '$1');
  try { return JSON.parse(step1); } catch (_) {}

  // Attempt 3: fix unescaped newlines/tabs inside string values + trailing commas
  const step2 = step1.replace(/"((?:[^"\\]|\\.)*)"/gs, (_, inner) =>
    `"${inner.replace(/\n/g, ' ').replace(/\r/g, ' ').replace(/\t/g, ' ')}"`
  );
  try { return JSON.parse(step2); } catch (_) {}

  // Attempt 4: replace literal [...] placeholders Claude sometimes emits
  const step3 = step2.replace(/:\s*\[\.\.\.]/g, ': []');
  try { return JSON.parse(step3); } catch (_) {}

  // Attempt 5: add missing commas between adjacent objects/arrays
  const step4 = step3.replace(/([}\]])\s*\n(\s*)([{[])/g, '$1,\n$2$3');
  try { return JSON.parse(step4); } catch (_) {}

  // Final: will throw with the underlying error if still broken
  return JSON.parse(step4);
}

function buildBusinessContextBlock(bc) {
  if (!bc) return '';
  const ex  = bc.extracted || {};
  const loc = ex.physical_location || {};
  const sa  = ex.service_area || {};
  const lines = ['Business context (extracted and confirmed):'];
  if (bc.extracted?.business_name || bc.businessName) lines.push(`- Business name: ${bc.extracted?.business_name || bc.businessName}`);
  if (bc.industry)                   lines.push(`- Industry: ${bc.industry}`);
  if (loc.city)                      lines.push(`- Physical location: ${[loc.city, loc.state_or_region, loc.country].filter(Boolean).join(', ')}`);
  if (sa.scope)                      lines.push(`- Service area scope: ${sa.scope}`);
  if (sa.geographic_markets?.length) lines.push(`- Geographic markets: ${sa.geographic_markets.join(', ')}`);
  if (ex.primary_services?.length)   lines.push(`- Primary services: ${ex.primary_services.join(', ')}`);
  if (ex.specializations?.length)    lines.push(`- Specializations: ${ex.specializations.join(', ')}`);
  if (ex.target_customers)           lines.push(`- Target customers: ${ex.target_customers}`);
  if (bc.exclusions)                 lines.push(`- Services NOT offered: ${bc.exclusions}`);
  if (bc.budget)                     lines.push(`- Monthly ad budget: $${Number(bc.budget).toLocaleString()}`);
  if (bc.disambiguationAnswers)      lines.push(`- Additional context: ${bc.disambiguationAnswers}`);
  if (bc.description)                lines.push(`\nOriginal description:\n"""\n${bc.description}\n"""`);
  return lines.join('\n');
}

router.post('/audit', async (req, res) => {
  const { customerId, businessContext, loginCustomerId } = req.body;
  if (!customerId) return res.status(400).json({ error: 'customerId is required' });
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set in .env' });
  }

  try {
    const token   = await getAccessToken();
    const headers = adsHeaders(token, loginCustomerId || customerId);

    const search     = (query) =>
      axios.post(`${ADS_BASE}/customers/${customerId}/googleAds:search`, { query }, { headers })
        .then(r => r.data.results || []);
    const safeSearch = (query) => search(query).catch(() => []);

    // ── Fetch all data in parallel ────────────────────────────────────────────
    const [
      campaigns, posKeywords, negCampaignKw, negAdGroupKw, adGroups,
      searchTermsRaw, cityRaw, scheduleRaw,
      adsRaw, landingRaw, pmaxCampaignsRaw, pmaxAssetsRaw,
    ] = await Promise.all([

      // 1. All campaigns (Search + Shopping + PMax + Display)
      search(`SELECT
        campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
        campaign_budget.amount_micros,
        metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.ctr, metrics.average_cpc,
        metrics.search_impression_share, metrics.search_budget_lost_impression_share
        FROM campaign
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'`),

      // 2. Positive keywords
      search(`SELECT
        ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
        ad_group_criterion.status, ad_group_criterion.quality_info.quality_score,
        campaign.name, ad_group.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.average_cpc, metrics.ctr
        FROM keyword_view
        WHERE ad_group_criterion.negative = false
          AND segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        ORDER BY metrics.cost_micros DESC
        LIMIT 200`),

      // 3. Campaign-level negative keywords
      search(`SELECT
        campaign_criterion.keyword.text, campaign_criterion.keyword.match_type,
        campaign.name
        FROM campaign_criterion
        WHERE campaign_criterion.type = 'KEYWORD'
          AND campaign_criterion.negative = true`),

      // 4. Ad group-level negative keywords
      search(`SELECT
        ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
        ad_group.name, campaign.name
        FROM ad_group_criterion
        WHERE ad_group_criterion.type = 'KEYWORD'
          AND ad_group_criterion.negative = true`),

      // 5. Ad groups
      search(`SELECT
        ad_group.id, ad_group.name, ad_group.status, campaign.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
        FROM ad_group
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        ORDER BY metrics.cost_micros DESC
        LIMIT 100`),

      // 6. Search terms
      safeSearch(`SELECT
        search_term_view.search_term, search_term_view.status,
        campaign.name, ad_group.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.ctr
        FROM search_term_view
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        ORDER BY metrics.cost_micros DESC
        LIMIT 100`),

      // 7. City-level location performance
      safeSearch(`SELECT
        segments.geo_target_city,
        segments.geo_target_region,
        campaign.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.ctr
        FROM user_location_view
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        ORDER BY metrics.cost_micros DESC
        LIMIT 100`),

      // 8. Schedule (day of week breakdown)
      safeSearch(`SELECT
        segments.day_of_week, campaign.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
        FROM campaign
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        ORDER BY metrics.cost_micros DESC
        LIMIT 200`),

      // 9. Ads & assets (RSA / ETA)
      safeSearch(`SELECT
        ad_group_ad.ad.id, ad_group_ad.ad.type,
        ad_group_ad.status, ad_group_ad.ad_strength,
        ad_group_ad.policy_summary.approval_status,
        campaign.name, ad_group.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
        FROM ad_group_ad
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
          AND campaign.advertising_channel_type != 'PERFORMANCE_MAX'
        ORDER BY metrics.cost_micros DESC
        LIMIT 50`),

      // 10. Landing pages
      safeSearch(`SELECT
        landing_page_view.unexpanded_final_url,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions,
        metrics.mobile_friendly_clicks_percentage
        FROM landing_page_view
        WHERE segments.date DURING LAST_30_DAYS
        ORDER BY metrics.cost_micros DESC
        LIMIT 30`),

      // 11. Performance Max campaigns
      safeSearch(`SELECT
        campaign.id, campaign.name, campaign.status,
        campaign_budget.amount_micros,
        metrics.impressions, metrics.clicks, metrics.cost_micros,
        metrics.conversions, metrics.ctr, metrics.average_cpc
        FROM campaign
        WHERE campaign.advertising_channel_type = 'PERFORMANCE_MAX'
          AND segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'`),

      // 12. Performance Max asset groups
      safeSearch(`SELECT
        asset_group.id, asset_group.name, asset_group.status, asset_group.ad_strength,
        campaign.name,
        metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
        FROM asset_group
        WHERE segments.date DURING LAST_30_DAYS
          AND campaign.status != 'REMOVED'
        LIMIT 20`),
    ]);

    // ── Resolve city & region names from geoTargetConstants ──────────────────
    const geoSegments = [
      ...cityRaw.map(r => r.segments?.geoTargetCity),
      ...cityRaw.map(r => r.segments?.geoTargetRegion),
    ].filter(Boolean);
    const uniqueGeoRNs = [...new Set(geoSegments)].slice(0, 60);
    const geoNameMap = {};
    await Promise.all(uniqueGeoRNs.map(async rn => {
      const id = rn.replace('geoTargetConstants/', '');
      try {
        const r = await axios.get(`${ADS_BASE}/geoTargetConstants/${id}`, {
          headers: { 'Authorization': `Bearer ${token}`, 'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN },
        });
        geoNameMap[rn] = r.data.name || `Location ${id}`;
      } catch { geoNameMap[rn] = null; }
    }));

    // ── Shape all data ────────────────────────────────────────────────────────
    const auditData = {
      campaigns: campaigns.map(r => ({
        name:             r.campaign?.name,
        status:           r.campaign?.status,
        type:             r.campaign?.advertisingChannelType,
        daily_budget:     micros(r.campaignBudget?.amountMicros),
        impressions:      Number(r.metrics?.impressions || 0),
        clicks:           Number(r.metrics?.clicks || 0),
        cost:             micros(r.metrics?.costMicros),
        conversions:      Number(r.metrics?.conversions || 0).toFixed(1),
        ctr:              pct(r.metrics?.ctr),
        avg_cpc:          micros(r.metrics?.averageCpc),
        impression_share: pct(r.metrics?.searchImpressionShare),
        lost_is_budget:   pct(r.metrics?.searchBudgetLostImpressionShare),
      })),

      positive_keywords: posKeywords.map(r => ({
        keyword:       r.adGroupCriterion?.keyword?.text,
        match_type:    r.adGroupCriterion?.keyword?.matchType,
        quality_score: r.adGroupCriterion?.qualityInfo?.qualityScore || null,
        status:        r.adGroupCriterion?.status,
        campaign:      r.campaign?.name,
        ad_group:      r.adGroup?.name,
        impressions:   r.metrics?.impressions || 0,
        clicks:        r.metrics?.clicks || 0,
        cost:          micros(r.metrics?.costMicros),
        conversions:   Number(r.metrics?.conversions || 0).toFixed(1),
        avg_cpc:       micros(r.metrics?.averageCpc),
        ctr:           pct(r.metrics?.ctr),
      })),

      negative_keywords: {
        campaign_level: negCampaignKw.map(r => ({
          keyword:    r.campaignCriterion?.keyword?.text,
          match_type: r.campaignCriterion?.keyword?.matchType,
          campaign:   r.campaign?.name,
        })),
        ad_group_level: negAdGroupKw.map(r => ({
          keyword:    r.adGroupCriterion?.keyword?.text,
          match_type: r.adGroupCriterion?.keyword?.matchType,
          ad_group:   r.adGroup?.name,
          campaign:   r.campaign?.name,
        })),
      },

      ad_groups: adGroups.map(r => ({
        name:        r.adGroup?.name,
        status:      r.adGroup?.status,
        campaign:    r.campaign?.name,
        impressions: r.metrics?.impressions || 0,
        clicks:      Number(r.metrics?.clicks || 0),
        cost:        micros(r.metrics?.costMicros),
        conversions: Number(r.metrics?.conversions || 0).toFixed(1),
      })),

      search_terms: searchTermsRaw.map(r => ({
        term:        r.searchTermView?.searchTerm,
        status:      r.searchTermView?.status,
        campaign:    r.campaign?.name,
        ad_group:    r.adGroup?.name,
        impressions: r.metrics?.impressions || 0,
        clicks:      r.metrics?.clicks || 0,
        cost:        micros(r.metrics?.costMicros),
        conversions: Number(r.metrics?.conversions || 0).toFixed(1),
        ctr:         pct(r.metrics?.ctr),
      })),

      location: cityRaw.map(r => {
        const cityRN   = r.segments?.geoTargetCity;
        const regionRN = r.segments?.geoTargetRegion;
        const city     = cityRN   ? (geoNameMap[cityRN]   || null) : null;
        const region   = regionRN ? (geoNameMap[regionRN] || null) : null;
        const cost     = micros(r.metrics?.costMicros);
        const convs    = Number(r.metrics?.conversions || 0);
        return {
          city:        city || 'Unknown',
          region:      region || null,
          campaign:    r.campaign?.name,
          impressions: Number(r.metrics?.impressions || 0),
          clicks:      Number(r.metrics?.clicks || 0),
          cost,
          conversions: convs.toFixed(1),
          cpa:         convs > 0 ? (parseFloat(cost) / convs).toFixed(2) : null,
          ctr:         pct(r.metrics?.ctr),
        };
      }),

      schedule: scheduleRaw.map(r => ({
        day:         r.segments?.dayOfWeek,
        campaign:    r.campaign?.name,
        impressions: r.metrics?.impressions || 0,
        clicks:      r.metrics?.clicks || 0,
        cost:        micros(r.metrics?.costMicros),
        conversions: Number(r.metrics?.conversions || 0).toFixed(1),
      })),

      ads: adsRaw.map(r => ({
        type:            r.adGroupAd?.ad?.type,
        status:          r.adGroupAd?.status,
        ad_strength:     r.adGroupAd?.adStrength,
        approval_status: r.adGroupAd?.policySummary?.approvalStatus,
        campaign:        r.campaign?.name,
        ad_group:        r.adGroup?.name,
        impressions:     r.metrics?.impressions || 0,
        clicks:          r.metrics?.clicks || 0,
        cost:            micros(r.metrics?.costMicros),
        conversions:     Number(r.metrics?.conversions || 0).toFixed(1),
      })),

      landing_pages: landingRaw.map(r => ({
        url:                   r.landingPageView?.unexpandedFinalUrl,
        impressions:           r.metrics?.impressions || 0,
        clicks:                r.metrics?.clicks || 0,
        cost:                  micros(r.metrics?.costMicros),
        conversions:           Number(r.metrics?.conversions || 0).toFixed(1),
        mobile_friendly_pct:   r.metrics?.mobileFriendlyClicksPercentage != null
                                 ? pct(r.metrics.mobileFriendlyClicksPercentage) : null,
      })),

      performance_max: {
        campaigns: pmaxCampaignsRaw.map(r => ({
          name:        r.campaign?.name,
          status:      r.campaign?.status,
          daily_budget:micros(r.campaignBudget?.amountMicros),
          impressions: Number(r.metrics?.impressions || 0),
          clicks:      Number(r.metrics?.clicks || 0),
          cost:        micros(r.metrics?.costMicros),
          conversions: Number(r.metrics?.conversions || 0).toFixed(1),
          ctr:         pct(r.metrics?.ctr),
          avg_cpc:     micros(r.metrics?.averageCpc),
        })),
        asset_groups: pmaxAssetsRaw.map(r => ({
          name:        r.assetGroup?.name,
          status:      r.assetGroup?.status,
          ad_strength: r.assetGroup?.adStrength,
          campaign:    r.campaign?.name,
          impressions: r.metrics?.impressions || 0,
          clicks:      r.metrics?.clicks || 0,
          cost:        micros(r.metrics?.costMicros),
          conversions: Number(r.metrics?.conversions || 0).toFixed(1),
        })),
      },

    };

    const totalSpend       = auditData.campaigns.reduce((s, c) => s + parseFloat(c.cost), 0);
    const totalConversions = auditData.campaigns.reduce((s, c) => s + parseFloat(c.conversions), 0);
    const totalClicks      = auditData.campaigns.reduce((s, c) => s + c.clicks, 0);
    const cpa              = totalConversions > 0 ? (totalSpend / totalConversions).toFixed(2) : 'N/A';
    const wastedKeywords   = auditData.positive_keywords.filter(k => parseFloat(k.cost) > 0 && parseFloat(k.conversions) === 0);
    const lowQsKeywords    = auditData.positive_keywords.filter(k => k.quality_score && k.quality_score <= 4);
    const pmaxCount        = auditData.performance_max.campaigns.length;

    const businessBlock = buildBusinessContextBlock(businessContext);

    const prompt = `You are a Google Ads expert auditor. Analyze this account and return ONLY valid JSON. No markdown, no preamble, nothing outside the JSON object.

${businessBlock}

== ACCOUNT SUMMARY (last 30 days) ==
Total Spend: $${totalSpend.toFixed(2)}
Total Clicks: ${totalClicks}
Total Conversions: ${totalConversions.toFixed(1)}
CPA: $${cpa}
Active Campaigns: ${auditData.campaigns.filter(c => c.status === 'ENABLED').length}
PMax Campaigns: ${pmaxCount}
Total Keywords: ${auditData.positive_keywords.length}
Negative Keywords: ${auditData.negative_keywords.campaign_level.length} campaign-level, ${auditData.negative_keywords.ad_group_level.length} ad group-level
Search Terms (sample): ${auditData.search_terms.length}
Cities tracked: ${auditData.location.filter(l => l.city !== 'Unknown').length}

== CAMPAIGNS ==
${JSON.stringify(auditData.campaigns, null, 2)}

== PERFORMANCE MAX ==
Campaigns: ${JSON.stringify(auditData.performance_max.campaigns, null, 2)}
Asset Groups: ${JSON.stringify(auditData.performance_max.asset_groups, null, 2)}

== TOP KEYWORDS BY SPEND ==
${JSON.stringify(auditData.positive_keywords.slice(0, 40), null, 2)}

== WASTED SPEND KEYWORDS (spend, zero conversions) ==
${JSON.stringify(wastedKeywords.slice(0, 20), null, 2)}

== LOW QUALITY SCORE KEYWORDS (QS ≤ 4) ==
${JSON.stringify(lowQsKeywords.slice(0, 15), null, 2)}

== NEGATIVE KEYWORDS ==
Campaign-level (${auditData.negative_keywords.campaign_level.length} total): ${JSON.stringify(auditData.negative_keywords.campaign_level.slice(0, 25), null, 2)}
Ad Group-level (${auditData.negative_keywords.ad_group_level.length} total): ${JSON.stringify(auditData.negative_keywords.ad_group_level.slice(0, 25), null, 2)}

== SEARCH TERMS (top by spend) ==
${JSON.stringify(auditData.search_terms.slice(0, 30), null, 2)}

== ADS & ASSETS ==
${JSON.stringify(auditData.ads.slice(0, 20), null, 2)}

== LANDING PAGES ==
${JSON.stringify(auditData.landing_pages.slice(0, 20), null, 2)}

== LOCATION PERFORMANCE (by city, last 30 days) ==
${JSON.stringify(auditData.location.slice(0, 50), null, 2)}

== SCHEDULE (day of week) ==
${JSON.stringify(auditData.schedule.slice(0, 50), null, 2)}

== AD GROUPS ==
${JSON.stringify(auditData.ad_groups.slice(0, 20), null, 2)}

Return this exact JSON (ONLY JSON, nothing else):

{
  "at_a_glance": {
    "grade": "A or B or C or D or F",
    "verdict": "One sentence with specific numbers summarizing account health",
    "health_snapshot": [
      { "metric": "Total Spend (30d)", "value": "$X,XXX", "benchmark": "~$X,XXX monthly budget", "status": "red or yellow or green", "label": "status label" },
      { "metric": "Conversions", "value": "X", "benchmark": "industry benchmark", "status": "...", "label": "..." },
      { "metric": "CPA", "value": "$X.XX", "benchmark": "vertical range", "status": "...", "label": "..." },
      { "metric": "CTR", "value": "X.X%", "benchmark": "2-5% typical", "status": "...", "label": "..." },
      { "metric": "Avg CPC", "value": "$X.XX", "benchmark": "vertical range", "status": "...", "label": "..." },
      { "metric": "Wasted Spend KWs", "value": "X keywords", "benchmark": "0 ideal", "status": "...", "label": "..." }
    ],
    "top_priorities": [
      {
        "severity": "critical or important or improvement",
        "problem": "One-line problem with specific data",
        "action": "1-2 sentence action",
        "estimated_impact": "~$X/mo or null",
        "section_ref": "campaign_health or performance_max or search_terms or keywords or negative_keywords or ads_assets or landing_pages or location or schedule"
      }
    ]
  },
  "grade_rubric": {
    "campaign_health":     { "score": "A-F", "note": "one line" },
    "keyword_strategy":    { "score": "A-F", "note": "..." },
    "negative_keywords":   { "score": "A-F", "note": "..." },
    "ad_structure":        { "score": "A-F", "note": "..." },
    "budget_efficiency":   { "score": "A-F", "note": "..." },
    "match_type_strategy": { "score": "A-F", "note": "..." }
  },
  "sections": {
    "campaign_health":   { "skip": false, "summary": "...", "findings": [ { "severity": "critical or important or improvement", "title": "...", "evidence": "...", "action": "...", "confidence": "High or Medium or Low" } ] },
    "performance_max":   { "skip": ${pmaxCount === 0}, "summary": "...", "findings": [...] },
    "search_terms":      { "skip": false, "summary": "...", "findings": [...] },
    "keywords":          { "skip": false, "summary": "...", "findings": [...] },
    "negative_keywords": { "skip": false, "summary": "...", "findings": [...] },
    "ads_assets":        { "skip": false, "summary": "...", "findings": [...] },
    "landing_pages":     { "skip": false, "summary": "...", "findings": [...] },
    "location":          { "skip": ${auditData.location.length === 0}, "summary": "...", "findings": [...] },
    "schedule":          { "skip": false, "summary": "...", "findings": [...] }
  }
}

HARD RULES:
- Return ONLY the JSON object. No text before or after.
- health_snapshot must have exactly 6 tiles.
- top_priorities must have exactly 3 items ordered by severity (critical first).
- sections must have exactly these 9 keys: campaign_health, performance_max, search_terms, keywords, negative_keywords, ads_assets, landing_pages, location, schedule.
- If a section has no issues or no data, set "skip": true and omit "findings".
- Use specific campaign names, keyword text, city names, and dollar amounts — never vague language.
- ALL string values must stay on a single line. No literal newlines inside strings. No unescaped double-quotes.
${businessContext?.exclusions ? `- Negative keyword findings MUST include suggestions targeting: ${businessContext.exclusions}` : ''}
${businessContext?.budget ? `- Budget findings must use absolute dollars against the $${businessContext.budget}/mo stated budget.` : ''}
- location findings MUST name specific cities, their clicks, conversions, CPA, and flag cities outside the confirmed service area or cities with high spend and zero conversions.
- search_terms findings must flag irrelevant queries and suggest specific negatives.
- schedule findings must identify specific days with poor performance.`;

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const message   = await anthropic.messages.create({
      model:      'claude-opus-4-6',
      max_tokens: 8000,
      messages:   [{ role: 'user', content: prompt }],
    });

    let report;
    try {
      report = parseAuditJson(message.content[0].text);
    } catch (parseErr) {
      throw new Error(`Audit JSON parse failed: ${parseErr.message}`);
    }

    const summary = {
      totalSpend:       totalSpend.toFixed(2),
      totalConversions: totalConversions.toFixed(1),
      totalClicks,
      cpa,
      campaignCount:    auditData.campaigns.length,
      keywordCount:     auditData.positive_keywords.length,
      negativeCount:    auditData.negative_keywords.campaign_level.length + auditData.negative_keywords.ad_group_level.length,
      wastedCount:      wastedKeywords.length,
      lowQsCount:       lowQsKeywords.length,
      adGroupCount:     auditData.ad_groups.length,
    };

    // Store for chat context
    lastAuditContext = { report, rawData: auditData, summary, businessContext };

    res.json({ success: true, report, summary, rawData: auditData });

  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    console.error('Google Ads /audit error:', msg);
    res.status(500).json({ error: msg });
  }
});

// ── POST /chat ────────────────────────────────────────────────────────────────

router.post('/chat', async (req, res) => {
  const { question, history = [] } = req.body;
  if (!question?.trim()) return res.status(400).json({ error: 'question is required' });
  if (!lastAuditContext)  return res.status(400).json({ error: 'No audit data found. Run an audit first.' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set' });

  const { report, rawData, summary, businessContext: bc } = lastAuditContext;
  const atg = report?.at_a_glance || {};

  // Compact helpers — strip indentation and keep only needed fields to stay under token limits
  const c = JSON.stringify; // compact (no indentation)

  const kwFields  = k => ({ kw: k.keyword, match: k.match_type, cost: k.cost, conv: k.conversions, qs: k.quality_score, ctr: k.ctr, campaign: k.campaign });
  const stFields  = s => ({ term: s.term, status: s.status, cost: s.cost, clicks: s.clicks, conv: s.conversions, ctr: s.ctr });
  const locFields = l => ({ city: l.city, region: l.region, clicks: l.clicks, cost: l.cost, conv: l.conversions, cpa: l.cpa });
  const negFields = n => ({ kw: n.keyword, match: n.match_type, campaign: n.campaign });

  const system = `You are a Google Ads expert assistant. Answer questions using specific numbers, keyword names, city names, and campaign names from the data. Be concise and actionable.

GRADE: ${atg.grade} | ${atg.verdict}
Spend: $${summary.totalSpend} | Clicks: ${summary.totalClicks} | Conv: ${summary.totalConversions} | CPA: $${summary.cpa}
Keywords: ${summary.keywordCount} | Negatives: ${summary.negativeCount} | Wasted-spend KWs: ${summary.wastedCount} | Low-QS KWs: ${summary.lowQsCount}
${bc?.industry ? `Industry: ${bc.industry}` : ''}${bc?.budget ? ` | Budget: $${Number(bc.budget).toLocaleString()}/mo` : ''}

CAMPAIGNS: ${c(rawData.campaigns.map(k => ({ name: k.name, status: k.status, cost: k.cost, clicks: k.clicks, conv: k.conversions, ctr: k.ctr, cpa: k.avg_cpc })))}

TOP KEYWORDS BY SPEND (top 40): ${c(rawData.positive_keywords.slice(0, 40).map(kwFields))}

NEGATIVE KEYWORDS — campaign-level (${rawData.negative_keywords.campaign_level.length}): ${c(rawData.negative_keywords.campaign_level.map(negFields))}
NEGATIVE KEYWORDS — ad-group-level (${rawData.negative_keywords.ad_group_level.length}): ${c(rawData.negative_keywords.ad_group_level.map(negFields))}

SEARCH TERMS top 30: ${c(rawData.search_terms.slice(0, 30).map(stFields))}

LOCATION PERFORMANCE top 30 cities: ${c(rawData.location.slice(0, 30).map(locFields))}

SCHEDULE (day of week): ${c([...new Map(rawData.schedule.map(s => [s.day, s])).values()].map(s => ({ day: s.day, cost: s.cost, clicks: s.clicks, conv: s.conversions })))}

AD GROUPS top 20: ${c(rawData.ad_groups.slice(0, 20).map(g => ({ name: g.name, campaign: g.campaign, cost: g.cost, conv: g.conversions })))}

LANDING PAGES: ${c(rawData.landing_pages.slice(0, 10).map(l => ({ url: l.url, cost: l.cost, conv: l.conversions })))}`;

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const messages  = [
      ...history.slice(-10).map(h => ({ role: h.role, content: h.content })),
      { role: 'user', content: question.trim() },
    ];

    const response = await anthropic.messages.create({
      model:      'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system,
      messages,
    });

    res.json({ answer: response.content[0].text });
  } catch (err) {
    console.error('Chat error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
