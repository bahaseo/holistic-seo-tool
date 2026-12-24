const express = require('express');
const axios = require('axios');
const { getLocationCode } = require('../utils/location-codes');
const router = express.Router();

const API_URL = 'https://api.dataforseo.com/v3/serp/google/organic/live/advanced';

function getAuthHeader() {
  const credentials = `${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

router.post('/', async (req, res) => {
  const { keyword, location, domain } = req.body;

  if (!keyword || !domain) {
    return res.status(400).json({ error: 'keyword and domain are required' });
  }

  try {
    const response = await axios.post(
      API_URL,
      [
        {
          keyword,
          location_code: getLocationCode(location),
          language_name: 'English',
          depth: 10,
        },
      ],
      { headers: { Authorization: getAuthHeader(), 'Content-Type': 'application/json' } }
    );

    const task = response.data?.tasks?.[0];
    if (!task || task.status_code !== 20000) {
      return res.status(502).json({ error: 'DataForSEO request failed', details: task?.status_message });
    }

    const items = task.result?.[0]?.items || [];
    const organicResults = items
      .filter((item) => item.type === 'organic')
      .slice(0, 5)
      .map((item, index) => ({
        position: item.rank_absolute,
        title: item.title,
        url: item.url,
        domain: item.domain,
        description: item.description,
        isTarget: item.domain?.includes(domain.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0]),
      }));

    // Check if target domain appears beyond top 5
    const allOrganic = items.filter((item) => item.type === 'organic');
    const targetResult = allOrganic.find((item) =>
      item.domain?.includes(domain.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0])
    );
    const targetRank = targetResult ? targetResult.rank_absolute : null;

    res.json({
      keyword,
      location: location || 'United States',
      domain,
      targetRank,
      results: organicResults,
    });
  } catch (err) {
    console.error('Google SERP error:', err.message);
    res.status(500).json({ error: 'Failed to fetch Google SERP data' });
  }
});

module.exports = router;
