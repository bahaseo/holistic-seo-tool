const express = require('express');
const axios = require('axios');
const { getLocationCode } = require('../utils/location-codes');
const router = express.Router();

// ---------------------------------------------------------------------------
// Semantically Related Queries — DataForSEO API endpoints
// ---------------------------------------------------------------------------
const GOOGLE_ORGANIC_URL = 'https://api.dataforseo.com/v3/serp/google/organic/live/advanced';
const GOOGLE_AUTOCOMPLETE_URL = 'https://api.dataforseo.com/v3/serp/google/autocomplete/live/advanced';
const BING_ORGANIC_URL = 'https://api.dataforseo.com/v3/serp/bing/organic/live/advanced';
const GOOGLE_TRENDS_URL = 'https://api.dataforseo.com/v3/keywords_data/google_trends/explore/live';

function getAuthHeader() {
  const credentials = `${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

function extractTaskData(settledResult) {
  if (settledResult.status !== 'fulfilled') return null;
  const task = settledResult.value?.data?.tasks?.[0];
  if (!task || task.status_code !== 20000) return null;
  return task.result?.[0]?.items || [];
}

// For multi-task autocomplete calls: merge items from all tasks
function extractAutocompleteMulti(settledResult) {
  if (settledResult.status !== 'fulfilled') return null;
  const tasks = settledResult.value?.data?.tasks;
  if (!tasks || !tasks.length) return null;
  const seen = new Set();
  const merged = [];
  for (const task of tasks) {
    if (task.status_code !== 20000) continue;
    for (const item of (task.result?.[0]?.items || [])) {
      const key = (item.suggestion || item.title || '').toLowerCase().trim();
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged.length ? merged : null;
}

// ---------------------------------------------------------------------------
// Extract queries from different sources
// ---------------------------------------------------------------------------

function extractGoogleQueries(items) {
  const queries = [];

  if (!items || !Array.isArray(items)) return queries;

  items.forEach(item => {
    const type = item.type;

    // People Also Ask — DataForSEO uses 'title' for the question text
    if (type === 'people_also_ask' && item.items) {
      item.items.forEach(q => {
        const question = q.title || q.question;
        if (question) queries.push({ query: question, source: 'Google PAA' });
      });
    }

    // Related Searches (People Also Search For)
    if (type === 'related_searches' && item.items && Array.isArray(item.items)) {
      item.items.forEach(r => {
        // items can be plain strings OR objects with a title property
        const text = typeof r === 'string' ? r : (r.title || '');
        if (text) queries.push({ query: text, source: 'Google Related' });
      });
    }
    // Flat related_searches with title directly on item (no items array)
    if (type === 'related_searches' && item.title && !item.items) {
      queries.push({ query: item.title, source: 'Google Related' });
    }

    // People Also Search within organic results
    if (type === 'organic' && item.extended_people_also_search) {
      item.extended_people_also_search.forEach(r => {
        const text = r.title || r.query;
        if (text) queries.push({ query: text, source: 'Google Related' });
      });
    }
  });

  return queries;
}

// Extract detailed related_searches blocks with SERP metadata (Google only)
// Handles grouped (items array), ungrouped flat related_searches, and related_result types
function extractRelatedSearchTerms(items) {
  const terms = [];
  if (!items || !Array.isArray(items)) return terms;

  // Collect flat/ungrouped items into a single block
  const flatBlock = {
    rank_group: null,
    rank_absolute: null,
    position: null,
    page: 1,
    terms: [],
  };

  items.forEach(item => {
    if (item.type !== 'related_searches') return;

    // Has items array: items can be plain strings OR objects with title
    if (item.items && Array.isArray(item.items)) {
      const block = {
        rank_group: item.rank_group || null,
        rank_absolute: item.rank_absolute || null,
        position: item.position || null,
        page: item.page || 1,
        terms: [],
      };
      item.items.forEach(r => {
        const title = typeof r === 'string' ? r : (r.title || '');
        if (title) {
          block.terms.push({
            title,
            url: (typeof r === 'object' && r.url) || null,
            image_url: (typeof r === 'object' && r.image_url) || null,
          });
        }
      });
      if (block.terms.length > 0) terms.push(block);
    }

    // Flat: title directly on item, no items array
    if (item.title && !item.items) {
      if (!flatBlock.rank_absolute) {
        flatBlock.rank_absolute = item.rank_absolute || null;
        flatBlock.position = item.position || null;
        flatBlock.page = item.page || 1;
      }
      flatBlock.terms.push({
        title: item.title,
        url: item.url || null,
        image_url: item.image_url || null,
      });
    }
  });

  if (flatBlock.terms.length > 0) terms.push(flatBlock);

  return terms;
}

// ---------------------------------------------------------------------------
// Extract AI Overview elements
// ---------------------------------------------------------------------------
function extractAiOverview(items) {
  const results = [];
  if (!items || !Array.isArray(items)) return results;

  items.forEach(item => {
    if (item.type === 'ai_overview') {
      // ai_overview contains nested items of type ai_overview_element
      if (item.items && Array.isArray(item.items)) {
        item.items.forEach(el => {
          if (el.type === 'ai_overview_element') {
            const entry = {
              title: el.title || '',
              text: el.text || el.description || '',
              url: el.url || null,
              references: [],
            };
            // Some ai_overview_elements have nested references/items
            if (el.references && Array.isArray(el.references)) {
              el.references.forEach(ref => {
                if (ref.url || ref.title) {
                  entry.references.push({
                    title: ref.title || '',
                    url: ref.url || '',
                  });
                }
              });
            }
            if (el.items && Array.isArray(el.items)) {
              el.items.forEach(sub => {
                if (sub.url || sub.title) {
                  entry.references.push({
                    title: sub.title || '',
                    url: sub.url || '',
                  });
                }
              });
            }
            if (entry.title || entry.text) results.push(entry);
          }
        });
      }
      // Sometimes the ai_overview itself has text/title at the top level
      if (results.length === 0 && (item.title || item.text)) {
        results.push({
          title: item.title || '',
          text: item.text || item.description || '',
          url: item.url || null,
          references: [],
        });
      }
    }
  });

  return results;
}

// ---------------------------------------------------------------------------
// Extract Discussions & Forums titles
// ---------------------------------------------------------------------------
function extractDiscussionsAndForums(items) {
  const results = [];
  if (!items || !Array.isArray(items)) return results;

  items.forEach(item => {
    if (item.type === 'discussions_and_forums') {
      if (item.items && Array.isArray(item.items)) {
        item.items.forEach(el => {
          if (el.type === 'discussions_and_forums_element') {
            results.push({
              title: el.title || '',
              url: el.url || '',
              source: el.source || el.domain || '',
              description: el.description || '',
            });
          }
        });
      }
    }
  });

  return results;
}

// ---------------------------------------------------------------------------
// Extract Images alt text from SERP image pack
// ---------------------------------------------------------------------------
function extractSerpImages(items) {
  const results = [];
  if (!items || !Array.isArray(items)) return results;

  items.forEach(item => {
    if (item.type === 'images') {
      if (item.items && Array.isArray(item.items)) {
        item.items.forEach(el => {
          if (el.type === 'images_element') {
            const alt = el.alt || el.title || '';
            if (alt) {
              results.push({
                alt,
                url: el.url || '',
                image_url: el.image_url || el.source_url || '',
              });
            }
          }
        });
      }
    }
  });

  return results;
}

function extractBingQueries(items) {
  const queries = [];

  if (!items || !Array.isArray(items)) return queries;

  items.forEach(item => {
    const type = item.type;

    // Bing Related Searches block (grouped)
    if (type === 'related_searches' && item.items) {
      item.items.forEach(r => {
        if (r.title) queries.push({ query: r.title, source: 'Bing Related' });
      });
    }
    // Bing Related Searches (ungrouped/flat)
    if (type === 'related_searches' && item.title && !item.items) {
      queries.push({ query: item.title, source: 'Bing Related' });
    }

    // People Also Search within Bing organic results
    if (type === 'organic' && item.extended_people_also_search) {
      item.extended_people_also_search.forEach(r => {
        const text = r.title || r.query;
        if (text) queries.push({ query: text, source: 'Bing Related' });
      });
    }
  });

  return queries;
}

function extractGoogleSerpResults(items) {
  const results = [];
  if (!items || !Array.isArray(items)) return results;
  items.forEach(item => {
    if (item.type === 'organic' && item.rank_group && item.rank_group <= 5) {
      results.push({
        rank: item.rank_group,
        title: item.title || '',
        url: item.url || '',
        description: item.description || '',
      });
    }
  });
  return results.sort((a, b) => a.rank - b.rank);
}

function extractBingSerpResults(items) {
  const results = [];
  if (!items || !Array.isArray(items)) return results;
  items.forEach(item => {
    if (item.type === 'organic' && item.rank_group && item.rank_group <= 5) {
      results.push({
        rank: item.rank_group,
        title: item.title || '',
        url: item.url || '',
        description: item.description || '',
      });
    }
  });
  return results.sort((a, b) => a.rank - b.rank);
}

function extractAutocompleteQueries(items) {
  const queries = [];

  if (!items || !Array.isArray(items)) return queries;

  items.forEach(item => {
    // DataForSEO autocomplete uses 'suggestion', not 'title'
    const text = item.suggestion || item.title;
    if (text) {
      queries.push({ query: text, source: 'Google Autocomplete' });
    }
  });

  return queries;
}

function extractTrendsQueries(items) {
  const queries = [];

  if (!items || !Array.isArray(items)) return queries;

  items.forEach(item => {
    if (item.type === 'google_trends_queries_list' && item.data) {
      // Top queries
      if (item.data.top && Array.isArray(item.data.top)) {
        item.data.top.forEach(q => {
          if (q.query) queries.push({ query: q.query.toLowerCase(), source: 'Google Trends' });
        });
      }
      // Rising queries
      if (item.data.rising && Array.isArray(item.data.rising)) {
        item.data.rising.forEach(q => {
          if (q.query) queries.push({ query: q.query.toLowerCase(), source: 'Google Trends' });
        });
      }
    }
  });

  return queries;
}

// ---------------------------------------------------------------------------
// Aggregate and deduplicate queries by source type
// ---------------------------------------------------------------------------

function aggregateQueries(allQueries, originalKeyword) {
  const queryMap = new Map();
  const originalKwLower = originalKeyword.toLowerCase();

  allQueries.forEach(({ query, source }) => {
    const key = query.toLowerCase().trim();

    // Skip if it's the exact same as original keyword
    if (key === originalKwLower) return;

    // Skip very short queries
    if (key.length < 3) return;

    if (!queryMap.has(key)) {
      queryMap.set(key, {
        query, // preserve original casing from first occurrence
        frequency: 0,
        sources: new Set()
      });
    }

    const entry = queryMap.get(key);
    entry.frequency++;
    entry.sources.add(source);
  });

  return Array.from(queryMap.values())
    .map(entry => ({
      query: entry.query,
      frequency: entry.frequency,
      sources: Array.from(entry.sources).sort()
    }))
    .sort((a, b) => b.frequency - a.frequency);
}

// ---------------------------------------------------------------------------
// Main route
// ---------------------------------------------------------------------------

router.post('/', async (req, res) => {
  const { keyword, location } = req.body;

  if (!keyword) {
    return res.status(400).json({ error: 'keyword is required' });
  }

  const locationCode = getLocationCode(location);
  const headers = { Authorization: getAuthHeader(), 'Content-Type': 'application/json' };
  const timeout = 45000;

  try {
    // Fire all 4 API calls in parallel
    const [googleResult, googleAutoResult, bingResult, trendsResult] =
      await Promise.allSettled([
        // 1. Google Organic SERP (depth 100, all useful item types)
        axios.post(GOOGLE_ORGANIC_URL, [{
          keyword,
          location_code: locationCode,
          language_name: 'English',
          depth: 100,
          group_organic_results: false,
          people_also_ask_click_depth: 2,
          load_async_ai_overview: true,
          item_types: [
            'ai_overview',
            'organic',
            'people_also_ask',
            'discussions_and_forums',
            'images',
            'related_searches',
          ],
        }], { headers, timeout }),

        // 2. Google Autocomplete (two seeds: exact + with trailing space for more variety)
        axios.post(GOOGLE_AUTOCOMPLETE_URL, [{
          keyword,
          location_code: locationCode,
          language_name: 'English',
        }, {
          keyword: keyword + ' ',
          location_code: locationCode,
          language_name: 'English',
        }], { headers, timeout }),

        // 3. Bing Organic SERP (top 5 results)
        axios.post(BING_ORGANIC_URL, [{
          keyword,
          location_code: locationCode,
          language_name: 'English',
          depth: 10,
        }], { headers, timeout }),

        // 4. Google Trends
        axios.post(GOOGLE_TRENDS_URL, [{
          keywords: [keyword],
          location_code: 2840, // US
          language_name: 'English',
          type: 'web',
          time_range: 'past_90_days',
          item_types: ['google_trends_queries_list'],
        }], { headers, timeout }),
      ]);

    const rawData = {
      google: extractTaskData(googleResult),
      autocomplete: extractAutocompleteMulti(googleAutoResult),
      bing: extractTaskData(bingResult),
      trends: extractTaskData(trendsResult),
    };

    const sources = {
      google: rawData.google !== null,
      autocomplete: rawData.autocomplete !== null,
      bing: rawData.bing !== null,
      trends: rawData.trends !== null,
    };

    // Extract structured query groups
    const autocompleteQueries = extractAutocompleteQueries(rawData.autocomplete || []);
    const paaQueries = extractGoogleQueries(rawData.google || []).filter(q => q.source === 'Google PAA');
    const relatedQueries = [
      ...extractGoogleQueries(rawData.google || []).filter(q => q.source === 'Google Related'),
      ...extractBingQueries(rawData.bing || []),
    ];
    const trendsQueries = extractTrendsQueries(rawData.trends || []);

    // Detailed Related Search Terms — Google only
    const googleRelatedTerms = extractRelatedSearchTerms(rawData.google || []);

    // Flatten and deduplicate
    const relatedTermsSeen = new Set();
    const kwLower = keyword.toLowerCase();
    const relatedSearchTerms = [];
    googleRelatedTerms.forEach(block => {
      block.terms.forEach(t => {
        const key = t.title.toLowerCase().trim();
        if (key !== kwLower && key.length >= 3 && !relatedTermsSeen.has(key)) {
          relatedTermsSeen.add(key);
          relatedSearchTerms.push({
            title: t.title,
            url: t.url || null,
            image_url: t.image_url || null,
            rank_absolute: block.rank_absolute,
            position: block.position,
          });
        }
      });
    });

    // Extract new SERP element types
    const aiOverview = extractAiOverview(rawData.google || []);
    const discussions = extractDiscussionsAndForums(rawData.google || []);
    const serpImages = extractSerpImages(rawData.google || []);

    // All combined for the aggregated view
    const allQueries = [...autocompleteQueries, ...paaQueries, ...relatedQueries, ...trendsQueries];
    const sortedQueries = aggregateQueries(allQueries, keyword);

    // Top SERP results (top 5 from each engine)
    const googleSerp = extractGoogleSerpResults(rawData.google || []);
    const bingSerp = extractBingSerpResults(rawData.bing || []);

    res.json({
      keyword,
      location: location || 'United States',
      totalQueries: sortedQueries.length,
      sources,
      queries: sortedQueries,
      // Grouped by source type for UI sections
      sections: {
        aiOverview,
        autocomplete: autocompleteQueries.map(q => q.query),
        paa: paaQueries.map(q => q.query),
        discussions,
        serpImages,
        related: aggregateQueries(relatedQueries, keyword).map(q => q.query),
        relatedSearchTerms,
        trends: trendsQueries.map(q => q.query),
        googleSerp,
        bingSerp,
      },
      generatedAt: new Date().toISOString(),
    });

  } catch (err) {
    console.error('Related Queries error:', err.message);
    res.status(500).json({ error: 'Failed to fetch related queries' });
  }
});

module.exports = router;
