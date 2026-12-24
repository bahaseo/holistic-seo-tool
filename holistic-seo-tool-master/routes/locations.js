const express = require('express');
const axios = require('axios');
const router = express.Router();

function getAuthHeader() {
  const credentials = `${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

// In-memory cache — loaded once per server lifetime
let cachedLocations = null;
let cacheLoading = false;
let cacheWaiters = [];

async function getAllLocations() {
  if (cachedLocations) return cachedLocations;

  // If a fetch is already in-flight, wait for it
  if (cacheLoading) {
    return new Promise((resolve) => cacheWaiters.push(resolve));
  }

  cacheLoading = true;
  try {
    const response = await axios.get(
      'https://api.dataforseo.com/v3/serp/google/locations',
      { headers: { Authorization: getAuthHeader() } }
    );
    cachedLocations = response.data?.tasks?.[0]?.result || [];
  } catch {
    cachedLocations = [];
  } finally {
    cacheLoading = false;
    cacheWaiters.forEach((resolve) => resolve(cachedLocations));
    cacheWaiters = [];
  }
  return cachedLocations;
}

// POST /api/locations/search   body: { query: "nashua" }
router.post('/search', async (req, res) => {
  const { query } = req.body;
  if (!query || query.trim().length < 2) return res.json({ locations: [] });

  try {
    const allLocations = await getAllLocations();
    const q = query.trim().toLowerCase();

    const scored = [];
    for (const loc of allLocations) {
      const name = loc.location_name || '';
      const nameLower = name.toLowerCase();
      const cityPart = nameLower.split(',')[0].trim();

      let score = 0;
      if (nameLower === q)                        score = 100;
      else if (cityPart === q)                    score = 90;
      else if (cityPart.startsWith(q))            score = 80;
      else if (nameLower.startsWith(q))           score = 70;
      else if (nameLower.includes(', ' + q))      score = 60;
      else if (nameLower.includes(q))             score = 40;
      else continue;

      scored.push({
        score,
        location_code:    loc.location_code,
        location_name:    name,
        location_type:    loc.location_type,   // Country | State | City
        country_iso_code: loc.country_iso_code,
      });
    }

    scored.sort((a, b) => b.score - a.score || a.location_name.length - b.location_name.length);
    res.json({ locations: scored.slice(0, 10) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
