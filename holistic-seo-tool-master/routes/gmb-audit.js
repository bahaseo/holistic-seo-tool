const express = require('express');
const axios = require('axios');
const { getLocationCode } = require('../utils/location-codes');
const { extractItems, enrichItem, buildQueryReport } = require('../utils/gmb-audit');
const router = express.Router();

const API_URL = 'https://api.dataforseo.com/v3/serp/google/maps/live/advanced';

function getAuthHeader() {
  const credentials = `${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

router.post('/', async (req, res) => {
  const {
    client_business_name,
    client_address,
    target_location_name,
    target_location_code,
    target_queries,
    serp_depth,
    top_k_summary,
    top_k_common,
  } = req.body;

  // Validation
  if (!target_queries || !Array.isArray(target_queries) || target_queries.length === 0) {
    return res.status(400).json({ error: 'target_queries (non-empty array) is required' });
  }
  if (!target_location_name && !target_location_code) {
    return res.status(400).json({ error: 'target_location_name or target_location_code is required' });
  }

  const depth = serp_depth || 10;
  const topKSummary = top_k_summary || 3;
  const topKCommon = top_k_common || 10;
  const locationCode = target_location_code || getLocationCode(target_location_name);

  // Process queries sequentially to respect API rate limits
  const queryReports = [];
  const errors = [];

  for (const query of target_queries) {
    try {
      const response = await axios.post(
        API_URL,
        [
          {
            keyword: query,
            location_code: locationCode,
            language_name: 'English',
            depth: depth,
          },
        ],
        {
          headers: { Authorization: getAuthHeader(), 'Content-Type': 'application/json' },
          timeout: 30000,
        }
      );

      const task = response.data?.tasks?.[0];
      if (!task || task.status_code !== 20000) {
        errors.push({ query, error: task?.status_message || 'API request failed' });
        continue;
      }

      const checkUrl = task.result?.[0]?.check_url || null;
      const rawItems = extractItems(response.data).slice(0, depth);
      const enrichedItems = rawItems.map((item) =>
        enrichItem(item, query, target_location_name || '')
      );

      const report = buildQueryReport(enrichedItems, {
        query,
        topKSummary,
        topKCommon,
        checkUrl,
        clientBusinessName: client_business_name,
        clientAddress: client_address,
        locationName: target_location_name || '',
      });

      queryReports.push(report);
    } catch (err) {
      console.error(`GMB Audit error for query "${query}":`, err.message);
      errors.push({ query, error: err.message });
    }
  }

  res.json({
    audit: {
      clientBusinessName: client_business_name || null,
      clientAddress: client_address || null,
      targetLocation: target_location_name || '',
      locationCode,
      serpDepth: depth,
      topKSummary,
      topKCommon,
      queriesProcessed: queryReports.length,
      queriesFailed: errors.length,
    },
    queryReports,
    errors: errors.length > 0 ? errors : undefined,
  });
});

module.exports = router;
