// =============================================================================
// GMB Audit — Core Logic (pure functions, no Express/axios dependencies)
// =============================================================================

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

function normalizeText(s) {
  if (!s) return '';
  return String(s).trim().toLowerCase();
}

function containsQuery(title, query) {
  return normalizeText(title).includes(normalizeText(query));
}

function containsLocation(title, locationName) {
  if (!title || !locationName) return false;
  const t = normalizeText(title);
  const parts = locationName.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
  // Check city (first part) and region/state (second part)
  return parts.some((part) => part.length > 1 && t.includes(part));
}

// ---------------------------------------------------------------------------
// Business attribute checks
// ---------------------------------------------------------------------------

/**
 * Returns true if the work_hours / timetable indicates 24/7 operation.
 * DataForSEO structure: work_hours.work_hours is an array of
 * { day: "monday", time: { open: { hour, minute }, close: { hour, minute } } }
 * OR timetable is an object keyed by day name with arrays of time ranges.
 */
function is247(workHours) {
  if (!workHours) return false;

  // Try timetable format first (more common in Maps SERP)
  const timetable = workHours.timetable;
  if (timetable && typeof timetable === 'object') {
    const days = Object.values(timetable);
    if (days.length < 7) return false;
    return days.every((slots) => {
      if (!Array.isArray(slots) || slots.length === 0) return false;
      return slots.some((slot) => {
        const open = slot.open;
        const close = slot.close;
        if (!open || !close) return false;
        const opensAt0 = open.hour === 0 && open.minute === 0;
        const closesAt24 =
          (close.hour === 0 && close.minute === 0) ||
          (close.hour === 23 && close.minute === 59) ||
          (close.hour === 24 && close.minute === 0);
        return opensAt0 && closesAt24;
      });
    });
  }

  // Fallback: work_hours.work_hours array format
  const wh = workHours.work_hours;
  if (!Array.isArray(wh) || wh.length < 7) return false;
  return wh.every((entry) => {
    const t = entry?.time;
    if (!t || !t.open || !t.close) return false;
    const opensAt0 = t.open.hour === 0 && t.open.minute === 0;
    const closesAt24 =
      (t.close.hour === 0 && t.close.minute === 0) ||
      (t.close.hour === 23 && t.close.minute === 59) ||
      (t.close.hour === 24 && t.close.minute === 0);
    return opensAt0 && closesAt24;
  });
}

// ---------------------------------------------------------------------------
// Data extraction
// ---------------------------------------------------------------------------

function extractItems(responseJson) {
  try {
    const items = responseJson?.tasks?.[0]?.result?.[0]?.items;
    if (!Array.isArray(items)) return [];
    return items.filter((item) => item.type === 'maps_search');
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Item enrichment
// ---------------------------------------------------------------------------

function enrichItem(item, query, locationName) {
  const localJustifications = item.local_justifications || [];
  const justificationTexts = localJustifications
    .map((lj) => normalizeText(lj.snippet || lj.justification_text || ''))
    .filter(Boolean);
  const queryTerms = normalizeText(query).split(/\s+/);
  const hasQueryInJustification = justificationTexts.some((text) =>
    queryTerms.some((term) => text.includes(term))
  );

  return {
    rank: item.rank_absolute || 0,
    title: item.title || '',
    category: item.category || 'N/A',
    additionalCategories: item.additional_categories || [],
    categoryIds: item.category_ids || [],
    rating: item.rating?.value ?? null,
    reviewCount: item.rating?.votes_count || 0,
    photosCount: item.photos_count || item.total_photos || 0,
    isClaimed: item.is_claimed || false,
    is247: is247(item.work_hours),
    keywordInTitle: containsQuery(item.title, query),
    locationInTitle: containsLocation(item.title, locationName),
    hasQueryInJustification,
    localJustifications,
    latitude: item.latitude ?? null,
    longitude: item.longitude ?? null,
    distanceFromCentroidKm: null, // filled in later
    address: item.address || item.address_info?.address || '',
    city: item.address_info?.city || '',
    region: item.address_info?.region || '',
    phone: item.phone || '',
    url: item.url || '',
    domain: item.domain || '',
    placeId: item.place_id || '',
    cid: item.cid || '',
  };
}

// ---------------------------------------------------------------------------
// Benchmarking
// ---------------------------------------------------------------------------

function computeBenchmarks(items, k) {
  const slice = items.slice(0, k);
  if (slice.length === 0) {
    return {
      count: 0,
      avgRating: null,
      avgReviews: 0,
      avgPhotos: 0,
      claimedCount: 0,
      claimedPct: 0,
      count247: 0,
    };
  }

  const ratings = slice.filter((i) => i.rating !== null).map((i) => i.rating);
  const avgRating =
    ratings.length > 0
      ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 100) / 100
      : null;

  const avgReviews =
    Math.round(slice.reduce((sum, i) => sum + i.reviewCount, 0) / slice.length);

  const avgPhotos =
    Math.round(slice.reduce((sum, i) => sum + i.photosCount, 0) / slice.length);

  const claimedCount = slice.filter((i) => i.isClaimed).length;
  const count247 = slice.filter((i) => i.is247).length;

  return {
    count: slice.length,
    avgRating,
    avgReviews,
    avgPhotos,
    claimedCount,
    claimedPct: Math.round((claimedCount / slice.length) * 100),
    count247,
  };
}

// ---------------------------------------------------------------------------
// Category analysis
// ---------------------------------------------------------------------------

function categoryFrequencies(items) {
  const primaryMap = {};
  const additionalMap = {};

  items.forEach((item) => {
    if (item.category && item.category !== 'N/A') {
      primaryMap[item.category] = (primaryMap[item.category] || 0) + 1;
    }
    if (Array.isArray(item.additionalCategories)) {
      item.additionalCategories.forEach((cat) => {
        if (cat) additionalMap[cat] = (additionalMap[cat] || 0) + 1;
      });
    }
  });

  const toSorted = (map) =>
    Object.entries(map)
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

  return {
    primaryCategories: toSorted(primaryMap),
    additionalCategories: toSorted(additionalMap),
  };
}

// ---------------------------------------------------------------------------
// Geo / proximity
// ---------------------------------------------------------------------------

function parseCentroidFromCheckUrl(checkUrl) {
  if (!checkUrl) return null;
  // Pattern: /@lat,lng,zoom
  const match = checkUrl.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (isNaN(lat) || isNaN(lng)) return null;
  return { lat, lng };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

// ---------------------------------------------------------------------------
// Client GMB matching
// ---------------------------------------------------------------------------

/**
 * Try to find the client's listing in the enriched items.
 * Matches by business name (fuzzy) and/or address fragment.
 * Returns the matched item or null.
 */
function findClientInResults(enrichedItems, clientBusinessName, clientAddress) {
  if (!clientBusinessName && !clientAddress) return null;

  const normName = normalizeText(clientBusinessName || '');
  const normAddr = normalizeText(clientAddress || '');

  // Score each item: name match (weight 2) + address match (weight 1)
  let best = null;
  let bestScore = 0;

  for (const item of enrichedItems) {
    let score = 0;
    const itemName = normalizeText(item.title);
    const itemAddr = normalizeText(item.address + ' ' + item.city + ' ' + item.region);

    if (normName && itemName.includes(normName)) score += 2;
    if (normName && normName.includes(itemName) && itemName.length > 3) score += 2;

    if (normAddr) {
      // Match on first meaningful address segment (street number + street name)
      const addrParts = normAddr.split(/[,\n]/).map((p) => p.trim()).filter((p) => p.length > 3);
      if (addrParts.some((part) => itemAddr.includes(part))) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // Require at least a name match to avoid false positives
  return bestScore >= 2 ? best : null;
}

// ---------------------------------------------------------------------------
// Recommendations engine
// ---------------------------------------------------------------------------

function generateRecommendations({
  topKBenchmarks,
  topNBenchmarks,
  categoryInsights,
  textSignals,
  proximity,
  enrichedItems,
  query,
  clientBusinessName,
  clientAddress,
  clientMatch,
  topKSummary,
  topKCommon,
}) {
  const recs = [];
  const n = topNBenchmarks.count || topKCommon;
  const clientName = clientBusinessName || 'Your business';

  // Helper: client-specific prefix when we found them in results
  const clientPrefix = clientMatch
    ? `**${clientName}** (ranked #${clientMatch.rank})`
    : `**${clientName}**`;

  // 1. Reviews
  if (topKBenchmarks.avgReviews !== null && topKBenchmarks.avgReviews > 0) {
    if (clientMatch) {
      const gap = topKBenchmarks.avgReviews - clientMatch.reviewCount;
      if (gap > 0) {
        recs.push({
          text: `${clientPrefix} has ${clientMatch.reviewCount} reviews vs. top-${topKSummary} average of ${topKBenchmarks.avgReviews}. You need ${gap} more reviews to match the top-${topKSummary} average. Prioritise a review-generation campaign.`,
          confidence: 'high',
          category: 'reviews',
        });
      } else {
        recs.push({
          text: `${clientPrefix} has ${clientMatch.reviewCount} reviews — already at or above the top-${topKSummary} average of ${topKBenchmarks.avgReviews}. Maintain momentum to stay ahead.`,
          confidence: 'medium',
          category: 'reviews',
        });
      }
    } else {
      recs.push({
        text: `Top ${topKSummary} competitors average ${topKBenchmarks.avgReviews} reviews. Top ${n} average ${topNBenchmarks.avgReviews}. Aim to match or exceed the top-${topKSummary} average to be competitive.`,
        confidence: 'high',
        category: 'reviews',
      });
    }
  }

  // 2. Rating
  if (topKBenchmarks.avgRating !== null) {
    const targetRating = Math.max(topKBenchmarks.avgRating, 4.0);
    if (clientMatch && clientMatch.rating !== null) {
      if (clientMatch.rating < targetRating) {
        recs.push({
          text: `${clientPrefix} has a ${clientMatch.rating.toFixed(1)} rating vs. top-${topKSummary} average of ${topKBenchmarks.avgRating}. Focus on service quality and responding to negative reviews to raise your rating above ${targetRating}.`,
          confidence: 'high',
          category: 'rating',
        });
      } else {
        recs.push({
          text: `${clientPrefix} has a ${clientMatch.rating.toFixed(1)} rating — at or above the top-${topKSummary} average of ${topKBenchmarks.avgRating}. Keep responding to all reviews to maintain this.`,
          confidence: 'medium',
          category: 'rating',
        });
      }
    } else {
      recs.push({
        text: `Top ${topKSummary} average rating is ${topKBenchmarks.avgRating}. Maintain at least a ${targetRating} rating through active review management.`,
        confidence: 'high',
        category: 'rating',
      });
    }
  }

  // 3. Photos
  if (topKBenchmarks.avgPhotos > 0) {
    if (clientMatch) {
      const gap = topKBenchmarks.avgPhotos - clientMatch.photosCount;
      if (gap > 0) {
        recs.push({
          text: `${clientPrefix} has ${clientMatch.photosCount} photos vs. top-${topKSummary} average of ${topKBenchmarks.avgPhotos}. Upload at least ${gap} more high-quality photos to your GBP listing.`,
          confidence: topKBenchmarks.avgPhotos > 10 ? 'high' : 'medium',
          category: 'photos',
        });
      } else {
        recs.push({
          text: `${clientPrefix} has ${clientMatch.photosCount} photos — above the top-${topKSummary} average of ${topKBenchmarks.avgPhotos}. Continue adding fresh photos regularly.`,
          confidence: 'medium',
          category: 'photos',
        });
      }
    } else {
      recs.push({
        text: `Top ${topKSummary} average ${topKBenchmarks.avgPhotos} photos; top ${n} average ${topNBenchmarks.avgPhotos}. Aim for at least ${topKBenchmarks.avgPhotos} high-quality photos on your listing.`,
        confidence: topKBenchmarks.avgPhotos > 10 ? 'high' : 'medium',
        category: 'photos',
      });
    }
  }

  // 4. Claimed
  if (clientMatch) {
    if (!clientMatch.isClaimed) {
      recs.push({
        text: `${clientPrefix} profile appears unclaimed. Claim and verify your Google Business Profile immediately — ${topNBenchmarks.claimedPct}% of your top ${n} competitors are claimed.`,
        confidence: 'high',
        category: 'claimed',
      });
    }
    // If claimed, no rec needed
  } else if (topNBenchmarks.claimedPct >= 60) {
    recs.push({
      text: `${topNBenchmarks.claimedPct}% of top ${n} listings are claimed. Ensure your Google Business Profile is claimed and verified.`,
      confidence: 'high',
      category: 'claimed',
    });
  } else if (topNBenchmarks.claimedPct > 0) {
    recs.push({
      text: `${topNBenchmarks.claimedPct}% of top ${n} listings are claimed. Claiming your profile gives you a competitive edge.`,
      confidence: 'medium',
      category: 'claimed',
    });
  }

  // 5. 24/7 availability
  const top5_247 = enrichedItems.slice(0, 5).filter((i) => i.is247).length;
  if (top5_247 >= 3) {
    if (clientMatch && !clientMatch.is247) {
      recs.push({
        text: `${top5_247}/5 of the top 5 results are open 24/7, but ${clientPrefix} is not. Consider extending hours or adding 24/7 if feasible for your business type.`,
        confidence: 'high',
        category: 'hours',
      });
    } else if (!clientMatch) {
      recs.push({
        text: `${top5_247}/5 of the top 5 results are open 24/7. Consider extending your hours or offering 24/7 availability if feasible.`,
        confidence: 'high',
        category: 'hours',
      });
    }
  } else if (topNBenchmarks.count247 >= 3) {
    recs.push({
      text: `${topNBenchmarks.count247}/${n} of the top ${n} are open 24/7. Extended hours may improve ranking signals.`,
      confidence: 'medium',
      category: 'hours',
    });
  }

  // 6. Keyword in title
  const kwPct = Math.round((textSignals.keywordInTitleCount / n) * 100);
  if (kwPct >= 50) {
    if (clientMatch && !clientMatch.keywordInTitle) {
      recs.push({
        text: `${kwPct}% of top ${n} include "${query}" in their name, but ${clientPrefix} does not. Consider whether the keyword fits naturally in your business name (avoid keyword-stuffing, which violates Google guidelines).`,
        confidence: 'high',
        category: 'keyword-title',
      });
    } else if (clientMatch && clientMatch.keywordInTitle) {
      recs.push({
        text: `${clientPrefix} includes "${query}" in its name — aligned with ${kwPct}% of top competitors. This is a positive ranking signal.`,
        confidence: 'medium',
        category: 'keyword-title',
      });
    } else {
      recs.push({
        text: `${textSignals.keywordInTitleCount}/${n} (${kwPct}%) of top ${n} include "${query}" in their business name. Having the target keyword in your business name is a strong ranking signal.`,
        confidence: 'high',
        category: 'keyword-title',
      });
    }
  } else if (kwPct >= 20) {
    recs.push({
      text: `${textSignals.keywordInTitleCount}/${n} of top ${n} include "${query}" in their name. Consider whether your GBP name naturally includes the keyword (do not keyword-stuff — this violates Google guidelines).`,
      confidence: 'medium',
      category: 'keyword-title',
    });
  }

  // 7. Location in title
  const locPct = Math.round((textSignals.locationInTitleCount / n) * 100);
  if (locPct >= 40) {
    if (clientMatch && !clientMatch.locationInTitle) {
      recs.push({
        text: `${locPct}% of top ${n} include the city/region in their title, but ${clientPrefix} does not. Local branding in your GBP name may improve local visibility.`,
        confidence: 'medium',
        category: 'location-title',
      });
    } else if (!clientMatch) {
      recs.push({
        text: `${textSignals.locationInTitleCount}/${n} (${locPct}%) of top ${n} include the city/region name in their title. Local branding may help visibility.`,
        confidence: 'medium',
        category: 'location-title',
      });
    }
  }

  // 8. Local justifications
  if (textSignals.localJustificationCount >= 3) {
    if (clientMatch && !clientMatch.hasQueryInJustification) {
      recs.push({
        text: `${textSignals.localJustificationCount}/${n} competitors show local justification snippets for "${query}", but ${clientPrefix} does not. Add "${query}" naturally to your GBP description, services, and posts.`,
        confidence: 'high',
        category: 'justification',
      });
    } else if (!clientMatch) {
      recs.push({
        text: `${textSignals.localJustificationCount}/${n} top results have local justification snippets mentioning query terms. Ensure your GBP description, services, and posts mention "${query}" naturally.`,
        confidence: 'high',
        category: 'justification',
      });
    }
  }

  // 9. Primary category
  if (categoryInsights.primaryCategories.length > 0) {
    const topCat = categoryInsights.primaryCategories[0];
    if (clientMatch && clientMatch.category !== topCat.category) {
      recs.push({
        text: `The most common primary category is "${topCat.category}" (${topCat.count}/${n}), but ${clientPrefix} is listed as "${clientMatch.category}". Consider whether switching primary category would better align with how customers search.`,
        confidence: topCat.count >= Math.ceil(n / 2) ? 'high' : 'medium',
        category: 'category',
      });
    } else if (!clientMatch) {
      recs.push({
        text: `The most common primary category among top ${n} is "${topCat.category}" (${topCat.count}/${n}). Ensure your primary category aligns with this if relevant to your business.`,
        confidence: topCat.count >= Math.ceil(n / 2) ? 'high' : 'medium',
        category: 'category',
      });
    }
  }

  // 10. Proximity
  if (proximity && proximity.avgDistanceTop3 !== null) {
    if (clientMatch && clientMatch.distanceFromCentroidKm !== null) {
      const clientDist = clientMatch.distanceFromCentroidKm;
      const gap = clientDist - proximity.avgDistanceTop3;
      if (gap > 0.5) {
        recs.push({
          text: `${clientPrefix} is ${clientDist} km from the search centroid, while the top 3 average ${proximity.avgDistanceTop3} km. Proximity is a major ranking factor — ensure your address is accurate and as close to the target area as possible.`,
          confidence: 'medium',
          category: 'proximity',
        });
      } else {
        recs.push({
          text: `${clientPrefix} is ${clientDist} km from the search centroid — comparable to the top-3 average of ${proximity.avgDistanceTop3} km. Proximity is not a limiting factor for this query.`,
          confidence: 'medium',
          category: 'proximity',
        });
      }
    } else {
      recs.push({
        text: `Top 3 results are on average ${proximity.avgDistanceTop3} km from the search centroid. Proximity is a major ranking factor — ensure your address is accurate and as close to the target service area as possible.`,
        confidence: 'medium',
        category: 'proximity',
      });
    }
  }

  return recs;
}

// ---------------------------------------------------------------------------
// Report builder (per query)
// ---------------------------------------------------------------------------

function buildQueryReport(enrichedItems, params) {
  const {
    query,
    topKSummary = 3,
    topKCommon = 10,
    checkUrl,
    clientBusinessName,
    clientAddress,
    locationName,
  } = params;

  // Find the client's listing in results
  const clientMatch = findClientInResults(enrichedItems, clientBusinessName, clientAddress);

  // Proximity: compute distances if we have a centroid
  const centroid = parseCentroidFromCheckUrl(checkUrl);
  let proximityData = { centroid: null, distances: [], avgDistanceTop3: null, rank1Distance: null };

  if (centroid) {
    const distances = enrichedItems
      .filter((i) => i.latitude !== null && i.longitude !== null)
      .map((i) => {
        const dist = haversineKm(centroid.lat, centroid.lng, i.latitude, i.longitude);
        i.distanceFromCentroidKm = dist;
        return { rank: i.rank, title: i.title, distanceKm: dist };
      });

    const top3Distances = distances.slice(0, 3).map((d) => d.distanceKm);
    const avgDist3 =
      top3Distances.length > 0
        ? Math.round((top3Distances.reduce((a, b) => a + b, 0) / top3Distances.length) * 100) / 100
        : null;

    proximityData = {
      centroid,
      distances,
      avgDistanceTop3: avgDist3,
      rank1Distance: distances.length > 0 ? distances[0].distanceKm : null,
    };
  }

  // Benchmarks
  const topKBenchmarks = computeBenchmarks(enrichedItems, topKSummary);
  const topNBenchmarks = computeBenchmarks(enrichedItems, topKCommon);

  // Category insights (use top common)
  const topNItems = enrichedItems.slice(0, topKCommon);
  const catInsights = categoryFrequencies(topNItems);

  // Text signals (use top common)
  const textSignals = {
    keywordInTitleCount: topNItems.filter((i) => i.keywordInTitle).length,
    locationInTitleCount: topNItems.filter((i) => i.locationInTitle).length,
    localJustificationCount: topNItems.filter((i) => i.hasQueryInJustification).length,
    totalAnalyzed: topNItems.length,
  };

  // Recommendations
  const recommendations = generateRecommendations({
    topKBenchmarks,
    topNBenchmarks,
    categoryInsights: catInsights,
    textSignals,
    proximity: proximityData,
    enrichedItems,
    query,
    clientBusinessName,
    clientAddress,
    clientMatch,
    topKSummary,
    topKCommon,
  });

  const report = {
    query,
    totalResults: enrichedItems.length,
    topK: enrichedItems.slice(0, topKSummary),
    allItems: enrichedItems.slice(0, topKCommon),
    clientMatch: clientMatch || null,
    benchmarks: {
      topK: topKBenchmarks,
      topN: topNBenchmarks,
    },
    categoryInsights: catInsights,
    textSignals,
    proximity: proximityData,
    recommendations,
    markdownSummary: formatMarkdownSummary({
      query,
      totalResults: enrichedItems.length,
      topK: enrichedItems.slice(0, topKSummary),
      benchmarks: { topK: topKBenchmarks, topN: topNBenchmarks },
      categoryInsights: catInsights,
      textSignals,
      proximity: proximityData,
      recommendations,
      topKSummary,
      topKCommon,
    }),
  };

  return report;
}

// ---------------------------------------------------------------------------
// Markdown summary
// ---------------------------------------------------------------------------

function formatMarkdownSummary(report) {
  const lines = [];
  lines.push(`## Query: "${report.query}"`);
  lines.push(`**Total results analyzed:** ${report.totalResults}`);
  lines.push('');

  // Top K table
  lines.push(`### Top ${report.topKSummary} Results`);
  lines.push('| Rank | Name | Category | Rating | Reviews | Photos | 24/7 | Claimed | KW in Title | Loc in Title |');
  lines.push('|------|------|----------|--------|---------|--------|------|---------|-------------|--------------|');
  report.topK.forEach((item) => {
    lines.push(
      `| ${item.rank} | ${item.title} | ${item.category} | ${item.rating ?? 'N/A'} | ${item.reviewCount} | ${item.photosCount} | ${item.is247 ? 'Yes' : 'No'} | ${item.isClaimed ? 'Yes' : 'No'} | ${item.keywordInTitle ? 'Yes' : 'No'} | ${item.locationInTitle ? 'Yes' : 'No'} |`
    );
  });
  lines.push('');

  // Benchmarks
  lines.push(`### Benchmarks`);
  const bk = report.benchmarks.topK;
  const bn = report.benchmarks.topN;
  lines.push(`- **Top ${report.topKSummary}:** Avg Rating ${bk.avgRating ?? 'N/A'}, Avg Reviews ${bk.avgReviews}, Avg Photos ${bk.avgPhotos}, Claimed ${bk.claimedPct}%, 24/7 count ${bk.count247}`);
  lines.push(`- **Top ${report.topKCommon}:** Avg Rating ${bn.avgRating ?? 'N/A'}, Avg Reviews ${bn.avgReviews}, Avg Photos ${bn.avgPhotos}, Claimed ${bn.claimedPct}%, 24/7 count ${bn.count247}`);
  lines.push('');

  // Text signals
  lines.push(`### Text Signals (Top ${report.topKCommon})`);
  lines.push(`- Keyword in title: ${report.textSignals.keywordInTitleCount}/${report.textSignals.totalAnalyzed}`);
  lines.push(`- Location in title: ${report.textSignals.locationInTitleCount}/${report.textSignals.totalAnalyzed}`);
  lines.push(`- Query in local justification: ${report.textSignals.localJustificationCount}/${report.textSignals.totalAnalyzed}`);
  lines.push('');

  // Recommendations
  lines.push(`### Recommendations`);
  report.recommendations.forEach((rec) => {
    lines.push(`- [${rec.confidence.toUpperCase()}] ${rec.text}`);
  });

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  normalizeText,
  containsQuery,
  containsLocation,
  is247,
  extractItems,
  enrichItem,
  computeBenchmarks,
  categoryFrequencies,
  parseCentroidFromCheckUrl,
  haversineKm,
  findClientInResults,
  generateRecommendations,
  buildQueryReport,
  formatMarkdownSummary,
};
