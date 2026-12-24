const express = require('express');
const axios = require('axios');
const { getLocationCode } = require('../utils/location-codes');
const router = express.Router();

const ENGINES = {
  google: 'https://api.dataforseo.com/v3/serp/google/organic/live/advanced',
  bing: 'https://api.dataforseo.com/v3/serp/bing/organic/live/advanced',
  yahoo: 'https://api.dataforseo.com/v3/serp/yahoo/organic/live/advanced',
};

function getAuthHeader() {
  const credentials = `${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

function extractResults(items, domain) {
  const cleanDomain = domain.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0].toLowerCase();

  // ── Organic results only, re-numbered 1…N ignoring local pack / ads ──
  const organicItems = items.filter((item) => item.type === 'organic');
  const top10 = organicItems.slice(0, 10).map((item, idx) => ({
    position: idx + 1,                         // true organic rank (1-based)
    title: item.title,
    url: item.url,
    domain: item.domain,
    description: item.description,
    isTarget: item.domain?.toLowerCase().includes(cleanDomain),
  }));

  const targetOrganic = organicItems.find((item) =>
    item.domain?.toLowerCase().includes(cleanDomain)
  );
  // organic rank = index in organic-only list + 1
  const organicRank = targetOrganic
    ? organicItems.indexOf(targetOrganic) + 1
    : null;

  // ── Local pack ────────────────────────────────────────────────────────
  const localPackItems = items.filter((item) => item.type === 'local_pack');
  let localPackRank = null;

  if (localPackItems.length > 0) {
    // rank_group is the 1/2/3 position within the pack
    const targetLocal = localPackItems.find((item) => {
      const itemDomain = (item.domain || '').toLowerCase();
      const itemUrl    = (item.url || '').toLowerCase();
      const itemTitle  = (item.title || '').toLowerCase();
      // Match on domain field, URL, or if domain string appears in title
      return (
        (itemDomain && itemDomain.includes(cleanDomain)) ||
        (itemUrl    && itemUrl.includes(cleanDomain)) ||
        (itemTitle  && cleanDomain.split('.')[0].length > 2 && itemTitle.includes(cleanDomain.split('.')[0]))
      );
    });
    if (targetLocal) {
      localPackRank = targetLocal.rank_group || null;
    }
  }

  return {
    organicRank,
    localPackRank,
    localPackTotal: localPackItems.length,   // 0 = no local pack on this SERP
    results: top10,
  };
}

// Bing treats an unquoted location appended to a keyword as part of the
// search phrase rather than a geo-modifier, producing irrelevant results.
// Wrapping the non-location part in quotes tells Bing to treat it as an
// exact phrase and use the trailing word(s) as a location signal.
// e.g. "drug rehab nashua"  →  "drug rehab" nashua
function formatBingKeyword(keyword, location) {
  if (!location) return keyword;

  // Use the city/first segment of the location name (before the first comma)
  const cityPart = location.split(',')[0].trim().toLowerCase();
  const kw = keyword.trim();
  const kwLower = kw.toLowerCase();

  // Only reformat if the keyword actually ends with the city name
  if (cityPart.length > 2 && kwLower.endsWith(cityPart)) {
    const basePhrase = kw.slice(0, kw.length - cityPart.length).trim();
    if (basePhrase.length > 0) {
      return `"${basePhrase}" ${cityPart}`;
    }
  }

  return kw;
}

async function fetchEngine(engine, keyword, locationCode, domain, location) {
  const queryKeyword = engine === 'bing' ? formatBingKeyword(keyword, location) : keyword;
  try {
    const response = await axios.post(
      ENGINES[engine],
      [{ keyword: queryKeyword, location_code: locationCode, language_name: 'English', depth: 10 }],
      { headers: { Authorization: getAuthHeader(), 'Content-Type': 'application/json' } }
    );
    const task = response.data?.tasks?.[0];
    if (!task || task.status_code !== 20000) {
      return { error: task?.status_message || 'Request failed' };
    }
    const items = task.result?.[0]?.items || [];
    return extractResults(items, domain);
  } catch (err) {
    return { error: err.message };
  }
}

router.post('/', async (req, res) => {
  const { keyword, location, location_code, domain } = req.body;

  if (!keyword || !domain) {
    return res.status(400).json({ error: 'keyword and domain are required' });
  }

  // Prefer an explicit numeric code sent by the autocomplete widget
  const locationCode = location_code ? parseInt(location_code, 10) : getLocationCode(location);

  const [google, bing, yahoo] = await Promise.all([
    fetchEngine('google', keyword, locationCode, domain, location),
    fetchEngine('bing',   keyword, locationCode, domain, location),
    fetchEngine('yahoo',  keyword, locationCode, domain, location),
  ]);

  res.json({
    keyword,
    location: location || 'United States',
    domain: domain,
    engines: { google, bing, yahoo },
  });
});

module.exports = router;
