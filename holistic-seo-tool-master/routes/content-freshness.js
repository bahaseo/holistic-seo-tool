const express = require('express');
const router = express.Router();

// ── CSV parser (same as content-audit.js) ────────────────────────────────────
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

// ── Column normalizer ────────────────────────────────────────────────────────
function normalizeRow(row) {
  const find = (patterns) => {
    for (const key of Object.keys(row)) {
      const k = key.toLowerCase().trim();
      if (patterns.some(p => k === p)) return row[key];
    }
    for (const key of Object.keys(row)) {
      const k = key.toLowerCase().trim();
      if (patterns.some(p => k.includes(p))) return row[key];
    }
    return '';
  };

  const num = (v) => {
    const n = parseFloat(String(v).replace(/,/g, '').trim());
    return isNaN(n) ? 0 : n;
  };

  return {
    url:                find(['address', 'url', 'page url']),
    daysSincePublished: num(find(['days since published'])),
    daysSinceModified:  num(find(['days since last modified', 'days since last edited', 'days since edited'])),
    daysSinceCrawled:   num(find(['days since last crawled', 'days since crawled'])),
    backlinks:          num(find(['backlinks', 'ahrefs backlinks'])),
    clicks:             num(find(['clicks'])),
    impressions:        num(find(['impressions'])),
  };
}

// ── Step 1: Effective Last Update Age ────────────────────────────────────────
function calcEffectiveAge(row) {
  const pub = row.daysSincePublished;
  const mod = row.daysSinceModified;
  if (pub > 0 && mod > 0) return Math.min(mod, pub);
  if (mod > 0) return mod;
  if (pub > 0) return pub;
  return 0;
}

// ── Step 2: Freshness Category ───────────────────────────────────────────────
function calcFreshnessCategory(daysSinceModified) {
  if (daysSinceModified > 365) return 'Critical';
  if (daysSinceModified > 180) return 'Stale';
  if (daysSinceModified > 90)  return 'Aging';
  return 'Fresh';
}

// ── Step 3: Freshness Weight (0–10) ──────────────────────────────────────────
function calcFreshnessWeight(daysSinceModified) {
  if (daysSinceModified > 365) return 10;
  if (daysSinceModified > 180) return 8;
  if (daysSinceModified > 90)  return 5;
  return 0;
}

// ── Step 4: Traffic Weight (0–10) ────────────────────────────────────────────
function calcTrafficWeight(clicks) {
  if (clicks >= 10000) return 10;
  if (clicks >= 5000)  return 8;
  if (clicks >= 1000)  return 6;
  if (clicks >= 500)   return 4;
  if (clicks >= 100)   return 2;
  return 1;
}

// ── Step 5: Authority Weight (0–10) ──────────────────────────────────────────
function calcAuthorityWeight(backlinks) {
  if (backlinks >= 100) return 10;
  if (backlinks >= 50)  return 8;
  if (backlinks >= 20)  return 6;
  if (backlinks >= 5)   return 4;
  if (backlinks >= 1)   return 2;
  return 0;
}

// ── Step 6: Opportunity Weight (0–10) ────────────────────────────────────────
function calcOpportunityWeight(clicks, impressions) {
  if (impressions === 0) return 1;
  const ctr = (clicks / impressions) * 100;

  if (impressions > 10000 && ctr < 2) return 10;
  if (impressions > 5000  && ctr < 3) return 8;
  if (impressions > 1000  && ctr < 5) return 6;
  if (impressions > 500) return 4;
  return 1;
}

// ── Recrawl Lag Weight ───────────────────────────────────────────────────────
function calcRecrawlLagWeight(daysSinceCrawled) {
  if (daysSinceCrawled >= 365) return 10;
  if (daysSinceCrawled >= 180) return 8;
  if (daysSinceCrawled >= 90)  return 5;
  return 0;
}

// ── Step 7: Priority Score (0–1000) ──────────────────────────────────────────
function calcPriorityScore(trafficW, freshnessW, authorityW, opportunityW, recrawlW) {
  return (trafficW * 30) + (freshnessW * 25) + (authorityW * 20) + (opportunityW * 15) + (recrawlW * 10);
}

// ── Step 8: Recommended Action ───────────────────────────────────────────────
function calcAction(row, freshnessWeight, opportunityWeight) {
  const { clicks, impressions, backlinks, daysSinceModified } = row;
  const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;

  if (clicks > 500 && freshnessWeight >= 8) {
    return { action: 'High Priority Refresh', reason: 'High-traffic page with stale content — refresh to maintain rankings.' };
  }
  if (impressions > 5000 && ctr < 3) {
    return { action: 'Refresh for CTR Optimization', reason: 'High impressions but low CTR — update title/meta to improve click-through.' };
  }
  if (clicks < 100 && backlinks === 0 && daysSinceModified > 365) {
    return { action: 'Consider Deletion', reason: 'Low traffic, no backlinks, and very outdated — consider removing or merging.' };
  }
  if (clicks < 100 && backlinks > 10) {
    return { action: 'Consolidate or Refresh', reason: 'Low traffic but has valuable backlinks — consolidate into a stronger page or refresh.' };
  }
  return { action: 'Monitor', reason: 'No urgent action needed — continue monitoring performance.' };
}

// ── Main POST handler ────────────────────────────────────────────────────────
router.post('/', (req, res) => {
  const { csvData } = req.body;

  if (!csvData || typeof csvData !== 'string') {
    return res.status(400).json({ error: 'csvData (string) is required' });
  }

  try {
    const rawRows = parseCSV(csvData);
    if (rawRows.length === 0) {
      return res.status(400).json({ error: 'CSV contains no data rows' });
    }

    const normalized = rawRows.map(r => normalizeRow(r));

    const results = normalized.map((row) => {
      const effectiveAge     = calcEffectiveAge(row);
      const freshnessCategory = calcFreshnessCategory(row.daysSinceModified);
      const freshnessWeight  = calcFreshnessWeight(row.daysSinceModified);
      const trafficWeight    = calcTrafficWeight(row.clicks);
      const authorityWeight  = calcAuthorityWeight(row.backlinks);
      const opportunityWeight = calcOpportunityWeight(row.clicks, row.impressions);
      const recrawlLagWeight = calcRecrawlLagWeight(row.daysSinceCrawled);
      const priorityScore    = calcPriorityScore(trafficWeight, freshnessWeight, authorityWeight, opportunityWeight, recrawlLagWeight);
      const { action, reason } = calcAction(row, freshnessWeight, opportunityWeight);

      return {
        _url: row.url,
        _effectiveAge: effectiveAge,
        _freshnessCategory: freshnessCategory,
        _freshnessWeight: freshnessWeight,
        _trafficWeight: trafficWeight,
        _authorityWeight: authorityWeight,
        _opportunityWeight: opportunityWeight,
        _recrawlLagWeight: recrawlLagWeight,
        _priorityScore: priorityScore,
        _action: action,
        _reason: reason,
        _clicks: row.clicks,
        _impressions: row.impressions,
        _backlinks: row.backlinks,
        _daysSincePublished: row.daysSincePublished,
        _daysSinceModified: row.daysSinceModified,
        _daysSinceCrawled: row.daysSinceCrawled,
      };
    });

    // Sort by Priority Score descending
    results.sort((a, b) => b._priorityScore - a._priorityScore);

    // Summary stats
    const freshnessCounts = { Fresh: 0, Aging: 0, Stale: 0, Critical: 0 };
    const actionCounts = {};
    results.forEach(r => {
      freshnessCounts[r._freshnessCategory]++;
      actionCounts[r._action] = (actionCounts[r._action] || 0) + 1;
    });

    const avgScore = results.length > 0
      ? Math.round(results.reduce((sum, r) => sum + r._priorityScore, 0) / results.length)
      : 0;

    // Priority score distribution
    const scoreBuckets = { '0-200': 0, '201-400': 0, '401-600': 0, '601-800': 0, '801-1000': 0 };
    results.forEach(r => {
      const s = r._priorityScore;
      if (s <= 200) scoreBuckets['0-200']++;
      else if (s <= 400) scoreBuckets['201-400']++;
      else if (s <= 600) scoreBuckets['401-600']++;
      else if (s <= 800) scoreBuckets['601-800']++;
      else scoreBuckets['801-1000']++;
    });

    res.json({
      totalRows: results.length,
      freshnessCounts,
      actionCounts,
      avgScore,
      scoreBuckets,
      rows: results,
    });
  } catch (err) {
    console.error('[content-freshness] Error:', err);
    res.status(500).json({ error: 'Content freshness check failed: ' + err.message });
  }
});

module.exports = router;
