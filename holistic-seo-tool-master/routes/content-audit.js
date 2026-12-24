const express = require('express');
const axios = require('axios');
const router = express.Router();

// ── CSV parser (no external deps) ─────────────────────────────────────────────
function parseCSV(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lines.length === 0) return [];

  function parseLine(line) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else { inQuotes = !inQuotes; }
      } else if (ch === ',' && !inQuotes) {
        result.push(cur.trim()); cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  const headers = parseLine(lines[0]).map(h => h.replace(/^\uFEFF/, '').trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const values = parseLine(line);
    const row = {};
    headers.forEach((h, idx) => { row[h] = values[idx] !== undefined ? values[idx] : ''; });
    rows.push(row);
  }
  return rows;
}

// ── Sitemap fetcher ────────────────────────────────────────────────────────────
async function fetchSitemapUrls(sitemapUrl) {
  try {
    const response = await axios.get(sitemapUrl, {
      timeout: 15000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SEOTool/1.0)' },
    });
    const xml = response.data;

    // Detect sitemap index vs regular sitemap
    const isSitemapIndex = xml.includes('<sitemapindex');

    if (isSitemapIndex) {
      // Extract child sitemap URLs
      const locMatches = [...xml.matchAll(/<sitemap>[\s\S]*?<loc>(.*?)<\/loc>/gi)];
      const childUrls = locMatches.map(m => m[1].trim());

      // Find post-related sitemaps (blog/post/article/news)
      const postSitemaps = childUrls.filter(u =>
        /post|blog|article|news|categor/i.test(u)
      );

      // Fetch all post sitemaps and collect URLs
      const blogUrls = new Set();
      const allUrls = new Set();

      for (const childUrl of childUrls) {
        try {
          const childRes = await axios.get(childUrl, {
            timeout: 10000,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SEOTool/1.0)' },
          });
          const childXml = childRes.data;
          const urlMatches = [...childXml.matchAll(/<url>[\s\S]*?<loc>(.*?)<\/loc>/gi)];
          const urls = urlMatches.map(m => m[1].trim());
          urls.forEach(u => allUrls.add(u));

          if (/post|blog|article|news/i.test(childUrl)) {
            urls.forEach(u => blogUrls.add(u));
          }
        } catch (_) { /* skip failed child sitemaps */ }
      }

      return { blogUrls: [...blogUrls], allUrls: [...allUrls] };
    } else {
      // Regular sitemap — check if it's a post sitemap by URL
      const isPostSitemap = /post|blog|article|news/i.test(sitemapUrl);
      const urlMatches = [...xml.matchAll(/<url>[\s\S]*?<loc>(.*?)<\/loc>/gi)];
      const urls = urlMatches.map(m => m[1].trim());
      return {
        blogUrls: isPostSitemap ? urls : [],
        allUrls: urls,
      };
    }
  } catch (err) {
    throw new Error(`Failed to fetch sitemap: ${err.message}`);
  }
}

// ── Column name normalizer ─────────────────────────────────────────────────────
// Maps fuzzy CSV column names → canonical field names
function normalizeRow(row) {
  // Exact-key lookup first, then fuzzy
  const findExact = (exactKeys) => {
    for (const key of exactKeys) {
      if (row[key] !== undefined && row[key] !== '') return row[key];
    }
    return null;
  };

  const find = (patterns) => {
    // Try exact match first
    for (const key of Object.keys(row)) {
      const k = key.toLowerCase().trim();
      if (patterns.some(p => k === p)) return row[key];
    }
    // Then partial match
    for (const key of Object.keys(row)) {
      const k = key.toLowerCase().trim();
      if (patterns.some(p => k.includes(p))) return row[key];
    }
    return '';
  };

  const numOrNull = (v) => {
    const n = parseFloat(String(v).replace(/,/g, '').trim());
    return isNaN(n) ? 0 : n;
  };

  // "Summary" column in Screaming Frog contains "URL is on Google" / "URL is not on Google"
  // This is the primary indexed signal.
  const summaryVal = findExact(['Summary', 'summary']) || find(['summary']);
  const isOnGoogle = String(summaryVal).toLowerCase().includes('url is on google') &&
                     !String(summaryVal).toLowerCase().includes('not on google');

  return {
    url:               findExact(['Address']) || find(['address', 'url', 'page url']),
    metaTitle:         findExact(['Title 1']) || find(['title 1', 'meta title']),
    metaDescription:   findExact(['Meta Description 1']) || find(['meta description', 'description 1']),
    clicks:            numOrNull(findExact(['Clicks']) || find(['clicks'])),
    impressions:       numOrNull(findExact(['Impressions']) || find(['impressions'])),
    ga4Sessions:       numOrNull(findExact(['GA4 Sessions']) || find(['ga4 sessions', 'sessions'])),
    duration:          numOrNull(findExact(['GA4 Average session duration']) || find(['duration', 'avg session', 'time on page'])),
    totalUsers:        numOrNull(findExact(['GA4 Total users']) || find(['total users', 'users'])),
    backlinks:         numOrNull(findExact(['Backlinks']) || find(['backlinks', 'ahrefs backlinks'])),
    daysSincePublished:numOrNull(findExact(['Days Since Published']) || find(['days since published'])),
    daysSinceEdited:   numOrNull(findExact(['Days Since Last Edited']) || find(['days since last edited', 'days since edited', 'last modified'])),
    daysSinceCrawled:  numOrNull(findExact(['Days Since Last Crawled']) || find(['days since last crawled', 'days since crawled'])),
    uniqueInlinks:     numOrNull(findExact(['Unique Inlinks']) || find(['unique inlinks'])),
    // "Summary" = "URL is on Google" or "URL is not on Google"
    indexedOnGoogle:   summaryVal,
    isOnGoogle:        isOnGoogle,
    coverage:          findExact(['Coverage', 'coverage']) || find(['coverage']),
  };
}

// ── Action decision engine ─────────────────────────────────────────────────────
function decideAction(row, isBlog, allImpressions) {
  const {
    clicks, impressions, backlinks, uniqueInlinks,
    daysSincePublished, daysSinceEdited, isOnGoogle,
  } = row;

  // Compute impression threshold: "high" = above 75th percentile of all pages
  const sorted = [...allImpressions].sort((a, b) => a - b);
  const p75 = sorted[Math.floor(sorted.length * 0.75)] || 0;
  const impressionsHigh = impressions > p75;

  // Rule 1: Not on Google AND 90+ days since published AND it's a blog → DELETE
  // Non-blog pages that are not indexed should be UPGRADED, not deleted
  if (!isOnGoogle && daysSincePublished >= 90 && isBlog) {
    return { action: 'DELETE', reason: 'Blog not on Google and over 90 days old' };
  }

  // Rule 1b: Not on Google AND not a blog → UPGRADE
  if (!isOnGoogle && !isBlog) {
    return { action: 'UPGRADE', reason: 'Not on Google – needs optimisation' };
  }

  // Rule 1c: Not on Google, blog, < 90 days → UPGRADE (too new)
  if (!isOnGoogle && isBlog && daysSincePublished < 90) {
    return { action: 'UPGRADE', reason: 'Blog not on Google but published recently' };
  }

  // Rule 2: 0 clicks, blog, 90+ days since published → DELETE
  if (clicks === 0 && isBlog && daysSincePublished >= 90) {
    return { action: 'DELETE', reason: 'Blog with 0 clicks and over 90 days old' };
  }

  // Rule 3: 0 clicks, not blog → UPGRADE
  if (clicks === 0 && !isBlog) {
    return { action: 'UPGRADE', reason: 'Non-blog with 0 clicks' };
  }

  // Rule 4: 0 clicks, blog, < 90 days → UPGRADE (too new to judge)
  if (clicks === 0 && isBlog) {
    return { action: 'UPGRADE', reason: 'Blog with 0 clicks (under 90 days)' };
  }

  // Rule 5: clicks 1–10, blog
  if (clicks >= 1 && clicks <= 10 && isBlog) {
    if (backlinks > 0) {
      return { action: 'REDIRECT', reason: 'Blog, low clicks but has backlinks' };
    }
    // No backlinks
    if (impressions > 2000) {
      return { action: 'UPGRADE', reason: 'Blog, low clicks, no backlinks, high impressions' };
    }
    if (uniqueInlinks < 10) {
      return { action: 'DELETE', reason: 'Blog, low clicks, no backlinks, few inlinks' };
    }
    return { action: 'DELETE', reason: 'Blog, low clicks, no backlinks' };
  }

  // Rule 6: clicks 1–10, not blog → UPGRADE
  if (clicks >= 1 && clicks <= 10 && !isBlog) {
    return { action: 'UPGRADE', reason: 'Non-blog with low clicks' };
  }

  // Rule 7: clicks 10–50, blog, edited 90+ days ago → UPGRADE
  if (clicks > 10 && clicks <= 50 && isBlog && daysSinceEdited >= 90) {
    return { action: 'UPGRADE', reason: 'Blog, moderate clicks, not updated recently' };
  }

  // Rule 8: clicks > 50
  if (clicks > 50) {
    if (impressionsHigh) {
      return { action: 'KEEP', reason: 'High clicks and high impressions' };
    }
    return { action: 'UPGRADE', reason: 'High clicks but impressions below top 25%' };
  }

  // Default: moderate clicks with acceptable performance
  return { action: 'KEEP', reason: 'Adequate clicks and performance' };
}

// ── Main POST handler ──────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { csvData, sitemapUrl } = req.body;

  if (!csvData || typeof csvData !== 'string') {
    return res.status(400).json({ error: 'csvData (string) is required' });
  }
  if (!sitemapUrl || typeof sitemapUrl !== 'string') {
    return res.status(400).json({ error: 'sitemapUrl is required' });
  }

  try {
    // 1. Parse CSV
    const rawRows = parseCSV(csvData);
    if (rawRows.length === 0) {
      return res.status(400).json({ error: 'CSV contains no data rows' });
    }

    // 2. Fetch sitemap to identify blog posts
    let blogUrls = [];
    let allSitemapUrls = [];
    try {
      const sitemapData = await fetchSitemapUrls(sitemapUrl.trim());
      blogUrls = sitemapData.blogUrls;
      allSitemapUrls = sitemapData.allUrls;
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }

    const blogUrlSet = new Set(blogUrls.map(u => u.toLowerCase().replace(/\/+$/, '')));

    // 3. Normalize rows
    const normalized = rawRows.map(r => normalizeRow(r));

    // 4. Collect all impressions for percentile calc
    const allImpressions = normalized.map(r => r.impressions);

    // 5. Apply decisions
    const results = normalized.map((row, idx) => {
      const rawRow = rawRows[idx];
      const urlNorm = (row.url || '').toLowerCase().replace(/\/+$/, '');
      const isBlog = blogUrlSet.has(urlNorm);

      const { action, reason } = decideAction(row, isBlog, allImpressions);

      return {
        ...rawRow,               // original CSV columns preserved
        // Computed / enriched columns
        _url: row.url,
        _clicks: row.clicks,
        _impressions: row.impressions,
        _ga4Sessions: row.ga4Sessions,
        _duration: row.duration,
        _totalUsers: row.totalUsers,
        _backlinks: row.backlinks,
        _daysSincePublished: row.daysSincePublished,
        _daysSinceEdited: row.daysSinceEdited,
        _daysSinceCrawled: row.daysSinceCrawled,
        _uniqueInlinks: row.uniqueInlinks,
        _indexedOnGoogle: row.indexedOnGoogle, // raw "Summary" value
        _isOnGoogle: row.isOnGoogle,           // boolean
        _isBlog: isBlog,
        _action: action,
        _actionReason: reason,
        'Content Type': isBlog ? 'Blog' : '',
        'Action Needed': action,
        'Action Reason': reason,
      };
    });

    // 6. Summary stats for charts
    const actionCounts = { KEEP: 0, DELETE: 0, REDIRECT: 0, UPGRADE: 0 };
    const blogCount = results.filter(r => r._isBlog).length;
    const nonBlogCount = results.length - blogCount;
    // Use the parsed isOnGoogle flag (Summary column = "URL is on Google" / "URL is not on Google")
    const indexedCount = results.filter(r => r._isOnGoogle).length;

    results.forEach(r => { if (actionCounts[r._action] !== undefined) actionCounts[r._action]++; });

    const clickBuckets = { '0': 0, '1-10': 0, '11-50': 0, '51-200': 0, '201+': 0 };
    results.forEach(r => {
      const c = r._clicks;
      if (c === 0) clickBuckets['0']++;
      else if (c <= 10) clickBuckets['1-10']++;
      else if (c <= 50) clickBuckets['11-50']++;
      else if (c <= 200) clickBuckets['51-200']++;
      else clickBuckets['201+']++;
    });

    // Blog vs non-blog action breakdown
    const blogActions = { KEEP: 0, DELETE: 0, REDIRECT: 0, UPGRADE: 0 };
    const nonBlogActions = { KEEP: 0, DELETE: 0, REDIRECT: 0, UPGRADE: 0 };
    results.forEach(r => {
      const target = r._isBlog ? blogActions : nonBlogActions;
      if (target[r._action] !== undefined) target[r._action]++;
    });

    // Backlink distribution
    const backlinkBuckets = { '0': 0, '1-5': 0, '6-20': 0, '21-100': 0, '100+': 0 };
    results.forEach(r => {
      const b = r._backlinks;
      if (b === 0) backlinkBuckets['0']++;
      else if (b <= 5) backlinkBuckets['1-5']++;
      else if (b <= 20) backlinkBuckets['6-20']++;
      else if (b <= 100) backlinkBuckets['21-100']++;
      else backlinkBuckets['100+']++;
    });

    res.json({
      totalRows: results.length,
      blogCount,
      nonBlogCount,
      indexedCount,
      notIndexedCount: results.length - indexedCount,
      actionCounts,
      clickBuckets,
      blogActions,
      nonBlogActions,
      backlinkBuckets,
      rows: results,
    });
  } catch (err) {
    console.error('[content-audit] Error:', err);
    res.status(500).json({ error: 'Content audit failed: ' + err.message });
  }
});

module.exports = router;
