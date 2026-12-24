// Sidebar navigation
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tool-panel').forEach((p) => p.classList.remove('active'));

    btn.classList.add('active');
    const tool = btn.dataset.tool;
    document.getElementById(`panel-${tool}`).classList.add('active');
  });
});

// =========================================================================
// Location Autocomplete
// =========================================================================

(function initLocationAutocomplete() {
  const input    = document.getElementById('sc-location');
  const codeInput = document.getElementById('sc-location-code');
  const dropdown = document.getElementById('sc-location-dropdown');

  let debounceTimer = null;
  let activeIndex = -1;
  let currentResults = [];

  const TYPE_LABELS = {
    City:       'City',
    State:      'State',
    Country:    'Country',
    County:     'County',
    DMA_Region: 'Region',
  };

  function showDropdown(locations) {
    currentResults = locations;
    activeIndex = -1;
    dropdown.innerHTML = '';

    if (!locations.length) {
      dropdown.classList.remove('open');
      return;
    }

    locations.forEach((loc, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.dataset.index = i;

      const typeLabel = TYPE_LABELS[loc.location_type] || loc.location_type || '';
      li.innerHTML = `
        <span class="loc-name">${escapeHtml(loc.location_name)}</span>
        <span class="loc-type">${escapeHtml(typeLabel)}</span>`;

      li.addEventListener('mousedown', (e) => {
        e.preventDefault(); // keep focus on input
        selectLocation(loc);
      });

      dropdown.appendChild(li);
    });

    dropdown.classList.add('open');
  }

  function hideDropdown() {
    dropdown.classList.remove('open');
    activeIndex = -1;
  }

  function setActiveItem(index) {
    const items = dropdown.querySelectorAll('li');
    items.forEach((li) => li.classList.remove('active'));
    if (index >= 0 && index < items.length) {
      items[index].classList.add('active');
      items[index].scrollIntoView({ block: 'nearest' });
    }
    activeIndex = index;
  }

  function selectLocation(loc) {
    input.value = loc.location_name;
    codeInput.value = loc.location_code;
    hideDropdown();
  }

  async function search(q) {
    try {
      const res = await fetch('/api/locations/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      showDropdown(data.locations || []);
    } catch {
      hideDropdown();
    }
  }

  input.addEventListener('input', () => {
    // When user types freely, clear the stored code so text fallback is used
    codeInput.value = '';
    const q = input.value.trim();
    clearTimeout(debounceTimer);

    if (q.length < 2) { hideDropdown(); return; }

    debounceTimer = setTimeout(() => search(q), 280);
  });

  input.addEventListener('keydown', (e) => {
    const items = dropdown.querySelectorAll('li');
    if (!dropdown.classList.contains('open')) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveItem(Math.min(activeIndex + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveItem(Math.max(activeIndex - 1, 0));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      selectLocation(currentResults[activeIndex]);
    } else if (e.key === 'Escape') {
      hideDropdown();
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#sc-location-wrap')) hideDropdown();
  });
})();

// =========================================================================
// SERP Checker form
// =========================================================================

document.getElementById('form-serp-checker').addEventListener('submit', async (e) => {
  e.preventDefault();
  const keyword       = document.getElementById('sc-keyword').value.trim();
  const location      = document.getElementById('sc-location').value.trim();
  const location_code = document.getElementById('sc-location-code').value.trim() || undefined;
  const domain        = document.getElementById('sc-domain').value.trim();

  const container = document.getElementById('results-serp-checker');
  const submitBtn = document.querySelector('#panel-serp-checker .btn-submit');
  container.innerHTML = '<div class="loading">Checking rankings across Google, Bing, and Yahoo...</div>';
  submitBtn.disabled = true;

  try {
    const res = await fetch('/api/serp-checker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword, location, location_code, domain }),
    });
    const data = await res.json();
    if (!res.ok) {
      container.innerHTML = `<div class="error-message">${data.error || 'Something went wrong'}</div>`;
      return;
    }
    renderSerpCheckerResults(container, data);
  } catch (err) {
    container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
  } finally {
    submitBtn.disabled = false;
  }
});

// GMB Audit form
document.getElementById('form-gmb-audit').addEventListener('submit', async (e) => {
  e.preventDefault();

  const client_business_name = document.getElementById('ga-client-name').value.trim() || undefined;
  const client_address = document.getElementById('ga-client-address').value.trim() || undefined;
  const target_location_name = document.getElementById('ga-location-name').value.trim();
  const locCodeVal = document.getElementById('ga-location-code').value.trim();
  const target_location_code = locCodeVal ? parseInt(locCodeVal, 10) : undefined;
  const queriesRaw = document.getElementById('ga-queries').value.trim();
  const target_queries = queriesRaw.split('\n').map((q) => q.trim()).filter((q) => q.length > 0);
  const serp_depth = parseInt(document.getElementById('ga-serp-depth').value, 10) || 10;
  const top_k_summary = parseInt(document.getElementById('ga-top-k-summary').value, 10) || 3;
  const top_k_common = parseInt(document.getElementById('ga-top-k-common').value, 10) || 10;

  if (target_queries.length === 0) {
    alert('Enter at least one query.');
    return;
  }

  const container = document.getElementById('results-gmb-audit');
  const progressEl = document.getElementById('gmb-audit-progress');
  const submitBtn = document.querySelector('#panel-gmb-audit .btn-submit');

  container.innerHTML = '';
  progressEl.style.display = 'block';
  document.getElementById('progress-status').textContent = `${target_queries.length} queries`;
  document.getElementById('progress-fill').style.width = '10%';
  submitBtn.disabled = true;

  try {
    const res = await fetch('/api/gmb-audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_business_name,
        client_address,
        target_location_name,
        target_location_code,
        target_queries,
        serp_depth,
        top_k_summary,
        top_k_common,
      }),
    });

    document.getElementById('progress-fill').style.width = '90%';
    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `<div class="error-message">${data.error || 'Audit failed'}</div>`;
      return;
    }

    document.getElementById('progress-fill').style.width = '100%';
    renderGmbAuditResults(container, data);
  } catch (err) {
    container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
  } finally {
    submitBtn.disabled = false;
    setTimeout(() => { progressEl.style.display = 'none'; }, 500);
  }
});

async function fetchAndRender(url, body, containerId, type) {
  const container = document.getElementById(containerId);
  container.innerHTML = '<div class="loading">Checking rankings...</div>';

  // Disable the submit button in the current panel
  const panel = container.closest('.tool-panel');
  const submitBtn = panel.querySelector('.btn-submit');
  submitBtn.disabled = true;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `<div class="error-message">${data.error || 'Something went wrong'}</div>`;
      return;
    }

    if (type === 'serp') {
      renderSerpResults(container, data);
    }
  } catch (err) {
    container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
  } finally {
    submitBtn.disabled = false;
  }
}

function renderSerpCheckerResults(container, data) {
  const engines = [
    { key: 'google', label: 'Google' },
    { key: 'bing',   label: 'Bing'   },
    { key: 'yahoo',  label: 'Yahoo'  },
  ];

  // ── Summary chips ─────────────────────────────────────────────────────
  let summaryHtml = `<div class="serp-summary-bar">`;
  engines.forEach(({ key, label }) => {
    const eng = data.engines[key];
    if (eng.error) {
      summaryHtml += `
        <div class="serp-summary-chip error">
          <span class="chip-engine">${label}</span>
          <span class="chip-rank">Error</span>
        </div>`;
    } else {
      const hasOrganic   = eng.organicRank != null;
      const hasLocalPack = eng.localPackRank != null;
      const chipClass    = (hasOrganic || hasLocalPack) ? 'found' : 'notfound';

      let rankHtml = '';
      if (hasOrganic) {
        rankHtml += `<span class="chip-rank">#${eng.organicRank} <span class="chip-rank-label">organic</span></span>`;
      }
      if (hasLocalPack) {
        rankHtml += `<span class="chip-rank chip-rank-local">#${eng.localPackRank} <span class="chip-rank-label">local pack</span></span>`;
      }
      if (!hasOrganic && !hasLocalPack) {
        rankHtml = `<span class="chip-rank">Not found</span>`;
      }

      summaryHtml += `
        <div class="serp-summary-chip ${chipClass}">
          <span class="chip-engine">${label}</span>
          ${rankHtml}
        </div>`;
    }
  });
  summaryHtml += `</div>`;
  summaryHtml += `<p class="serp-summary-label"><strong>${escapeHtml(data.domain)}</strong> for "<strong>${escapeHtml(data.keyword)}</strong>" — ${escapeHtml(data.location)}</p>`;

  // ── Engine tabs ───────────────────────────────────────────────────────
  let tabsHtml = `<div class="serp-engine-tabs">`;
  engines.forEach(({ key, label }, i) => {
    tabsHtml += `<button class="serp-engine-tab${i === 0 ? ' active' : ''}" data-engine="${key}">${label}</button>`;
  });
  tabsHtml += `</div>`;

  // ── Per-engine result panels ──────────────────────────────────────────
  let panelsHtml = '';
  engines.forEach(({ key }, i) => {
    const eng = data.engines[key];
    panelsHtml += `<div class="serp-engine-panel${i === 0 ? ' active' : ''}" data-engine="${key}">`;

    if (eng.error) {
      panelsHtml += `<div class="error-message">Failed to fetch results: ${escapeHtml(eng.error)}</div>`;
    } else {
      // Local pack notice (Google only returns local_pack; Bing/Yahoo usually don't)
      if (eng.localPackRank != null) {
        panelsHtml += `
          <div class="serp-local-pack-notice">
            <span class="local-pack-icon">📍</span>
            <strong>${escapeHtml(data.domain)}</strong> appears in the <strong>Local Pack at position #${eng.localPackRank}</strong>
            ${eng.localPackTotal ? `(out of ${eng.localPackTotal} local listings)` : ''}
          </div>`;
      } else if (eng.localPackTotal > 0) {
        panelsHtml += `
          <div class="serp-local-pack-notice not-in-pack">
            <span class="local-pack-icon">📍</span>
            A Local Pack with ${eng.localPackTotal} listing${eng.localPackTotal > 1 ? 's' : ''} appears on this SERP — <strong>${escapeHtml(data.domain)}</strong> is not in it
          </div>`;
      }

      // Organic results
      if (!eng.results || eng.results.length === 0) {
        panelsHtml += `<div class="error-message">No organic results found.</div>`;
      } else {
        panelsHtml += `<div class="serp-organic-label">Organic Results</div>`;
        eng.results.forEach((r) => {
          panelsHtml += `
            <div class="result-card ${r.isTarget ? 'target' : ''}">
              <div class="result-title">
                <span class="result-position">${r.position}</span>
                ${escapeHtml(r.title || 'Untitled')}
              </div>
              <div class="result-url">${escapeHtml(r.url || '')}</div>
              <div class="result-desc">${escapeHtml(r.description || '')}</div>
            </div>`;
        });
      }
    }

    panelsHtml += `</div>`;
  });

  container.innerHTML = summaryHtml + tabsHtml + panelsHtml;

  // Tab switching
  container.querySelectorAll('.serp-engine-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      container.querySelectorAll('.serp-engine-tab').forEach((t) => t.classList.remove('active'));
      container.querySelectorAll('.serp-engine-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      container.querySelector(`.serp-engine-panel[data-engine="${tab.dataset.engine}"]`).classList.add('active');
    });
  });
}

// =========================================================================
// GMB Audit — Render functions
// =========================================================================

function renderGmbAuditResults(container, data) {
  let html = '';

  // Audit header
  html += `<div class="audit-header-card">
    <h3>GMB Audit Report</h3>
    <div class="audit-meta">
      ${data.audit.clientBusinessName ? `<span>Client: <strong>${escapeHtml(data.audit.clientBusinessName)}</strong></span>` : ''}
      <span>Location: <strong>${escapeHtml(data.audit.targetLocation)}</strong> (code ${data.audit.locationCode})</span>
      <span>Queries processed: <strong>${data.audit.queriesProcessed}</strong></span>
      ${data.audit.queriesFailed > 0 ? `<span class="error-badge">${data.audit.queriesFailed} failed</span>` : ''}
    </div>
  </div>`;

  // Errors
  if (data.errors && data.errors.length > 0) {
    html += '<div class="audit-errors">';
    data.errors.forEach((e) => {
      html += `<div class="error-message">Query "${escapeHtml(e.query)}" failed: ${escapeHtml(e.error)}</div>`;
    });
    html += '</div>';
  }

  // Per-query reports
  data.queryReports.forEach((report, idx) => {
    html += `<div class="query-report-section">`;
    html += `<h3 class="query-report-title">
      <span class="query-number">${idx + 1}</span>
      Query: "${escapeHtml(report.query)}"
      <span class="query-result-count">${report.totalResults} results</span>
    </h3>`;

    // Client match + recommendations at the top
    html += renderClientMatchCard(report.clientMatch, data.audit.clientBusinessName, data.audit.clientAddress);
    html += renderRecommendations(report.recommendations, data.audit.clientBusinessName);

    html += renderTopKTable(report.topK, data.audit.topKSummary, report.clientMatch);
    html += renderBenchmarks(report.benchmarks, data.audit.topKSummary, data.audit.topKCommon);
    html += renderCategoryInsights(report.categoryInsights, data.audit.topKCommon);
    html += renderTextSignals(report.textSignals, report.query, data.audit.topKCommon);

    if (report.proximity && report.proximity.centroid) {
      html += renderProximity(report.proximity);
    }

    html += `</div>`;
  });

  container.innerHTML = html;
}

function renderClientMatchCard(clientMatch, clientBusinessName, clientAddress) {
  if (!clientBusinessName && !clientAddress) return '';

  const name = clientBusinessName || 'Your Business';

  if (!clientMatch) {
    return `<div class="audit-section client-match-card client-not-found">
      <h4>Client GMB Status</h4>
      <p class="client-not-found-msg">
        <span class="match-icon">&#9888;</span>
        <strong>${escapeHtml(name)}</strong> was not found in the top results for this query.
        ${clientAddress ? `<span class="client-address-note">Searched for: ${escapeHtml(clientAddress)}</span>` : ''}
      </p>
    </div>`;
  }

  const rankClass = clientMatch.rank <= 3 ? 'rank-top3' : clientMatch.rank <= 10 ? 'rank-top10' : 'rank-low';

  return `<div class="audit-section client-match-card client-found">
    <h4>Client GMB Status <span class="client-match-badge">Found at Rank #${clientMatch.rank}</span></h4>
    <div class="client-match-grid">
      <div class="client-metric">
        <span class="client-metric-label">Rank</span>
        <span class="client-metric-value ${rankClass}">#${clientMatch.rank}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">Rating</span>
        <span class="client-metric-value">${clientMatch.rating !== null ? clientMatch.rating.toFixed(1) + ' &#9733;' : 'N/A'}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">Reviews</span>
        <span class="client-metric-value">${clientMatch.reviewCount}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">Photos</span>
        <span class="client-metric-value">${clientMatch.photosCount}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">Claimed</span>
        <span class="client-metric-value">${boolIcon(clientMatch.isClaimed)}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">24/7</span>
        <span class="client-metric-value">${boolIcon(clientMatch.is247)}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">KW in Title</span>
        <span class="client-metric-value">${boolIcon(clientMatch.keywordInTitle)}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">Loc in Title</span>
        <span class="client-metric-value">${boolIcon(clientMatch.locationInTitle)}</span>
      </div>
      <div class="client-metric">
        <span class="client-metric-label">KW in Snippet</span>
        <span class="client-metric-value">${boolIcon(clientMatch.hasQueryInJustification)}</span>
      </div>
      ${clientMatch.distanceFromCentroidKm !== null ? `<div class="client-metric">
        <span class="client-metric-label">Distance</span>
        <span class="client-metric-value">${clientMatch.distanceFromCentroidKm} km</span>
      </div>` : ''}
    </div>
    ${clientMatch.address ? `<div class="client-address"><span class="client-address-label">Listed address:</span> ${escapeHtml(clientMatch.address)}${clientMatch.city ? ', ' + escapeHtml(clientMatch.city) : ''}</div>` : ''}
  </div>`;
}

function renderTopKTable(topK, k, clientMatch) {
  if (!topK || topK.length === 0) return '<p class="no-data">No results to display.</p>';

  let html = `<div class="audit-section">
    <h4>Top ${k} Results</h4>
    <div class="table-wrap">
    <table class="audit-table">
      <thead><tr>
        <th>Rank</th><th>Name</th><th>Category</th><th>Rating</th><th>Reviews</th>
        <th>Photos</th><th>24/7</th><th>Claimed</th><th>KW in Title</th><th>Loc in Title</th><th>KW in Snippet</th>
      </tr></thead><tbody>`;

  topK.forEach((item) => {
    const isClient = clientMatch && clientMatch.rank === item.rank && clientMatch.title === item.title;
    html += `<tr${isClient ? ' class="client-row"' : ''}>
      <td>${item.rank}${isClient ? ' <span class="you-badge">YOU</span>' : ''}</td>
      <td class="td-name">${escapeHtml(item.title)}</td>
      <td>${escapeHtml(item.category)}</td>
      <td>${item.rating !== null ? item.rating.toFixed(1) : 'N/A'}</td>
      <td>${item.reviewCount}</td>
      <td>${item.photosCount}</td>
      <td>${boolIcon(item.is247)}</td>
      <td>${boolIcon(item.isClaimed)}</td>
      <td>${boolIcon(item.keywordInTitle)}</td>
      <td>${boolIcon(item.locationInTitle)}</td>
      <td>${boolIcon(item.hasQueryInJustification)}</td>
    </tr>`;
  });

  html += '</tbody></table></div></div>';
  return html;
}

function renderBenchmarks(benchmarks, k, n) {
  const bk = benchmarks.topK;
  const bn = benchmarks.topN;

  let html = `<div class="audit-section">
    <h4>Benchmarks</h4>
    <div class="benchmarks-grid">`;

  html += renderBenchmarkCard(`Top ${k}`, bk, k);
  html += renderBenchmarkCard(`Top ${n}`, bn, n);

  html += '</div></div>';
  return html;
}

function renderBenchmarkCard(label, b, count) {
  return `<div class="benchmark-card">
    <h5>${label}</h5>
    <div class="metric-grid">
      <div class="metric-item"><span class="metric-label">Avg Rating</span><span class="metric-value">${b.avgRating !== null ? b.avgRating : 'N/A'}</span></div>
      <div class="metric-item"><span class="metric-label">Avg Reviews</span><span class="metric-value">${b.avgReviews}</span></div>
      <div class="metric-item"><span class="metric-label">Avg Photos</span><span class="metric-value">${b.avgPhotos}</span></div>
      <div class="metric-item"><span class="metric-label">Claimed</span><span class="metric-value">${b.claimedCount}/${b.count} (${b.claimedPct}%)</span></div>
      <div class="metric-item"><span class="metric-label">24/7 Open</span><span class="metric-value">${b.count247}/${b.count}</span></div>
    </div>
  </div>`;
}

function renderCategoryInsights(catInsights, n) {
  let html = `<div class="audit-section">
    <h4>Category Insights (Top ${n})</h4>
    <div class="category-columns">`;

  html += '<div class="category-col"><h5>Primary Categories</h5>';
  if (catInsights.primaryCategories.length === 0) {
    html += '<p class="no-data">No data</p>';
  } else {
    html += '<ul class="category-list">';
    catInsights.primaryCategories.slice(0, 8).forEach((c) => {
      html += `<li>${escapeHtml(c.category)} <span class="category-badge">${c.count}</span></li>`;
    });
    html += '</ul>';
  }
  html += '</div>';

  html += '<div class="category-col"><h5>Additional Categories</h5>';
  if (catInsights.additionalCategories.length === 0) {
    html += '<p class="no-data">No data</p>';
  } else {
    html += '<ul class="category-list">';
    catInsights.additionalCategories.slice(0, 10).forEach((c) => {
      html += `<li>${escapeHtml(c.category)} <span class="category-badge">${c.count}</span></li>`;
    });
    html += '</ul>';
  }
  html += '</div></div></div>';
  return html;
}

function renderTextSignals(textSignals, query, n) {
  const total = textSignals.totalAnalyzed;
  return `<div class="audit-section">
    <h4>Text Signals (Top ${n})</h4>
    <div class="signals-row">
      <div class="signal-card">
        <div class="signal-value">${textSignals.keywordInTitleCount}/${total}</div>
        <div class="signal-label">Keyword in Title</div>
      </div>
      <div class="signal-card">
        <div class="signal-value">${textSignals.locationInTitleCount}/${total}</div>
        <div class="signal-label">Location in Title</div>
      </div>
      <div class="signal-card">
        <div class="signal-value">${textSignals.localJustificationCount}/${total}</div>
        <div class="signal-label">Query in Justification</div>
      </div>
    </div>
  </div>`;
}

function renderProximity(proximity) {
  let html = `<div class="audit-section">
    <h4>Proximity Insights</h4>
    <div class="proximity-meta">
      <span>Search centroid: ${proximity.centroid.lat.toFixed(4)}, ${proximity.centroid.lng.toFixed(4)}</span>
      ${proximity.rank1Distance !== null ? `<span>Rank #1 distance: <strong>${proximity.rank1Distance} km</strong></span>` : ''}
      ${proximity.avgDistanceTop3 !== null ? `<span>Avg distance (top 3): <strong>${proximity.avgDistanceTop3} km</strong></span>` : ''}
    </div>`;

  if (proximity.distances.length > 0) {
    html += `<div class="table-wrap"><table class="audit-table proximity-table">
      <thead><tr><th>Rank</th><th>Name</th><th>Distance (km)</th></tr></thead><tbody>`;
    proximity.distances.slice(0, 10).forEach((d) => {
      html += `<tr><td>${d.rank}</td><td>${escapeHtml(d.title)}</td><td>${d.distanceKm}</td></tr>`;
    });
    html += '</tbody></table></div>';
  }

  html += '</div>';
  return html;
}

function renderRecommendations(recommendations, clientBusinessName) {
  if (!recommendations || recommendations.length === 0) return '';

  const title = clientBusinessName
    ? `Recommendations for ${escapeHtml(clientBusinessName)}`
    : 'Actionable Recommendations';

  let html = `<div class="audit-section recommendations-card">
    <h4>${title}</h4>
    <ul class="recommendations-list">`;

  recommendations.forEach((rec) => {
    const cls = `confidence-${rec.confidence}`;
    // Bold markdown (**text**) in rec.text → <strong>
    const formattedText = escapeHtml(rec.text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html += `<li class="recommendation-item">
      <span class="confidence-badge ${cls}">${rec.confidence.toUpperCase()}</span>
      <span>${formattedText}</span>
    </li>`;
  });

  html += '</ul></div>';
  return html;
}

// =========================================================================
// Related Queries — Form handler
// =========================================================================

document.getElementById('form-content-brief').addEventListener('submit', async (e) => {
  e.preventDefault();

  const keyword = document.getElementById('cb-keyword').value.trim();
  const location = document.getElementById('cb-location').value.trim();

  if (!keyword) {
    alert('Enter a keyword.');
    return;
  }

  const container = document.getElementById('results-content-brief');
  const progressEl = document.getElementById('content-brief-progress');
  const submitBtn = document.querySelector('#panel-content-brief .btn-submit');

  container.innerHTML = '';
  progressEl.style.display = 'block';
  document.getElementById('cb-progress-status').textContent = 'Fetching data from Google, Bing, Trends, and Autocomplete...';
  document.getElementById('cb-progress-fill').style.width = '10%';
  document.getElementById('cb-progress-sources').innerHTML = '';
  submitBtn.disabled = true;

  const progressSteps = [
    { pct: '25%', text: 'Fetching Google SERP & PAA...' },
    { pct: '50%', text: 'Fetching Bing SERP & Related Searches...' },
    { pct: '75%', text: 'Fetching Autocomplete & Trends...' },
    { pct: '90%', text: 'Aggregating and sorting queries...' },
  ];
  let stepIdx = 0;
  const progressInterval = setInterval(() => {
    if (stepIdx < progressSteps.length) {
      document.getElementById('cb-progress-fill').style.width = progressSteps[stepIdx].pct;
      document.getElementById('cb-progress-status').textContent = progressSteps[stepIdx].text;
      stepIdx++;
    }
  }, 2000);

  try {
    const res = await fetch('/api/content-brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword, location }),
    });

    clearInterval(progressInterval);
    document.getElementById('cb-progress-fill').style.width = '100%';
    document.getElementById('cb-progress-status').textContent = 'Complete!';

    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `<div class="error-message">${data.error || 'Failed to fetch related queries'}</div>`;
      return;
    }

    // Show data source status
    const sourceNames = {
      google: 'Google SERP',
      autocomplete: 'Autocomplete',
      bing: 'Bing SERP',
      trends: 'Google Trends',
    };
    const sourceHtml = Object.entries(data.sources).map(([key, ok]) =>
      `<span class="source-badge ${ok ? 'source-ok' : 'source-fail'}">${sourceNames[key] || key}: ${ok ? 'OK' : 'Failed'}</span>`
    ).join(' ');
    document.getElementById('cb-progress-sources').innerHTML = sourceHtml;

    renderRelatedQueries(container, data);
  } catch (err) {
    clearInterval(progressInterval);
    container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
  } finally {
    submitBtn.disabled = false;
    setTimeout(() => { progressEl.style.display = 'none'; }, 1500);
  }
});

// =========================================================================
// Related Queries — Render function
// =========================================================================

function renderRelatedQueries(container, data) {
  const s = data.sections || {};
  let html = '';
  let sectionNum = 0;

  // Header with download button
  html += `<div class="audit-header-card">
    <div class="brief-header-row">
      <div>
        <h3>Semantically Related Queries: "${escapeHtml(data.keyword)}"</h3>
        <div class="audit-meta">
          <span>Location: <strong>${escapeHtml(data.location)}</strong></span>
          <span>Generated: <strong>${new Date(data.generatedAt).toLocaleString()}</strong></span>
        </div>
      </div>
      <button id="btn-download-queries" class="btn-download">Download CSV</button>
    </div>
  </div>`;

  // ── AI Overview ──────────────────────────────────────────────────────────
  if (s.aiOverview && s.aiOverview.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        AI Overview
        <span class="query-result-count">${s.aiOverview.length} ${s.aiOverview.length === 1 ? 'snippet' : 'snippets'}</span>
      </h3>
      <div class="ai-overview-list">
        ${s.aiOverview.map(o => `
          <div class="ai-overview-card">
            ${o.title ? `<div class="ai-overview-title">${escapeHtml(o.title)}</div>` : ''}
            ${o.text ? `<div class="ai-overview-text">${escapeHtml(o.text)}</div>` : ''}
            ${o.references && o.references.length > 0 ? `
              <div class="ai-overview-refs">
                <span class="ai-overview-refs-label">Sources:</span>
                ${o.references.map(ref =>
                  ref.url
                    ? `<a class="ai-overview-ref-link" href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">${escapeHtml(ref.title || ref.url)}</a>`
                    : `<span class="ai-overview-ref-link">${escapeHtml(ref.title)}</span>`
                ).join('')}
              </div>` : ''}
          </div>`).join('')}
      </div>
    </div>`;
  }

  // ── Autocomplete Suggestions ──────────────────────────────────────────────
  if (s.autocomplete && s.autocomplete.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Google Autocomplete Suggestions
        <span class="query-result-count">${s.autocomplete.length} suggestions</span>
      </h3>
      <div class="query-pill-list">
        ${s.autocomplete.map(q => `<span class="query-pill pill-autocomplete">${escapeHtml(q)}</span>`).join('')}
      </div>
    </div>`;
  }

  // ── People Also Ask ───────────────────────────────────────────────────────
  if (s.paa && s.paa.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        People Also Ask (Google)
        <span class="query-result-count">${s.paa.length} questions</span>
      </h3>
      <ul class="query-question-list">
        ${s.paa.map(q => `<li class="query-question-item">&#10067; ${escapeHtml(q)}</li>`).join('')}
      </ul>
    </div>`;
  }

  // ── Discussions & Forums ──────────────────────────────────────────────────
  if (s.discussions && s.discussions.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Discussions &amp; Forums
        <span class="query-result-count">${s.discussions.length} threads</span>
      </h3>
      <div class="discussions-list">
        ${s.discussions.map(d => `
          <div class="discussion-card">
            <div class="discussion-body">
              <a class="discussion-title" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">${escapeHtml(d.title)}</a>
              ${d.source ? `<span class="discussion-source">${escapeHtml(d.source)}</span>` : ''}
            </div>
            ${d.description ? `<div class="discussion-desc">${escapeHtml(d.description)}</div>` : ''}
          </div>`).join('')}
      </div>
    </div>`;
  }

  // ── SERP Image Pack ─────────────────────────────────────────────────────
  if (s.serpImages && s.serpImages.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Image Pack Alt Text
        <span class="query-result-count">${s.serpImages.length} images</span>
      </h3>
      <div class="serp-images-list">
        ${s.serpImages.map(img => `
          <div class="serp-image-card">
            <span class="serp-image-alt">${escapeHtml(img.alt)}</span>
            ${img.url ? `<a class="serp-image-url" href="${escapeHtml(img.url)}" target="_blank" rel="noopener">${escapeHtml(img.url)}</a>` : ''}
          </div>`).join('')}
      </div>
    </div>`;
  }

  // ── Related Searches ──────────────────────────────────────────────────────
  if (s.related && s.related.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Related Searches (Google &amp; Bing)
        <span class="query-result-count">${s.related.length} searches</span>
      </h3>
      <div class="query-pill-list">
        ${s.related.map(q => `<span class="query-pill pill-related">${escapeHtml(q)}</span>`).join('')}
      </div>
    </div>`;
  }

  // ── Related Search Terms (Google only, with SERP position metadata) ──────
  if (s.relatedSearchTerms && s.relatedSearchTerms.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Related Search Terms (Google)
        <span class="query-result-count">${s.relatedSearchTerms.length} terms</span>
      </h3>
      <div class="related-terms-grid">
        ${s.relatedSearchTerms.map(t => {
          const posLabel = t.position ? `<span class="rt-position">${t.position}</span>` : '';
          const rankLabel = t.rank_absolute ? `<span class="rt-rank">Rank #${t.rank_absolute}</span>` : '';
          return `<div class="related-term-card">
            <div class="rt-card-header">
              <span class="rt-engine-badge rt-google">G</span>
              ${posLabel}
              ${rankLabel}
            </div>
            <div class="rt-card-title">${escapeHtml(t.title)}</div>
            ${t.url ? `<a class="rt-card-url" href="${escapeHtml(t.url)}" target="_blank" rel="noopener">${escapeHtml(t.url)}</a>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  // ── Google Trends ─────────────────────────────────────────────────────────
  if (s.trends && s.trends.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Google Trends Queries
        <span class="query-result-count">${s.trends.length} queries</span>
      </h3>
      <div class="query-pill-list">
        ${s.trends.map(q => `<span class="query-pill pill-trends">${escapeHtml(q)}</span>`).join('')}
      </div>
    </div>`;
  }

  // ── Top Google SERP Results ───────────────────────────────────────────────
  if (s.googleSerp && s.googleSerp.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Top Google Results
        <span class="query-result-count">Top ${s.googleSerp.length}</span>
      </h3>
      <div class="serp-result-list">
        ${s.googleSerp.map(r => `
          <div class="serp-result-card">
            <div class="serp-result-rank">#${r.rank}</div>
            <div class="serp-result-body">
              <a class="serp-result-title" href="${escapeHtml(r.url)}" target="_blank" rel="noopener">${escapeHtml(r.title)}</a>
              <div class="serp-result-url">${escapeHtml(r.url)}</div>
              ${r.description ? `<div class="serp-result-desc">${escapeHtml(r.description)}</div>` : ''}
            </div>
          </div>`).join('')}
      </div>
    </div>`;
  }

  // ── Top Bing SERP Results ─────────────────────────────────────────────────
  if (s.bingSerp && s.bingSerp.length > 0) {
    sectionNum++;
    html += `<div class="query-report-section">
      <h3 class="query-report-title">
        <span class="query-number">${sectionNum}</span>
        Top Bing Results
        <span class="query-result-count">Top ${s.bingSerp.length}</span>
      </h3>
      <div class="serp-result-list">
        ${s.bingSerp.map(r => `
          <div class="serp-result-card">
            <div class="serp-result-rank">#${r.rank}</div>
            <div class="serp-result-body">
              <a class="serp-result-title" href="${escapeHtml(r.url)}" target="_blank" rel="noopener">${escapeHtml(r.title)}</a>
              <div class="serp-result-url">${escapeHtml(r.url)}</div>
              ${r.description ? `<div class="serp-result-desc">${escapeHtml(r.description)}</div>` : ''}
            </div>
          </div>`).join('')}
      </div>
    </div>`;
  }

  if (sectionNum === 0) {
    html += '<div class="error-message">No related queries found.</div>';
  }

  container.innerHTML = html;

  document.getElementById('btn-download-queries').addEventListener('click', () => {
    downloadQueriesCSV(data);
  });
}

function downloadQueriesCSV(data) {
  const s = data.sections || {};
  const esc = v => `"${String(v).replace(/"/g, '""')}"`;

  let csv = `# Semantically Related Queries Report\n`;
  csv += `# Keyword: ${data.keyword}\n`;
  csv += `# Location: ${data.location}\n`;
  csv += `# Generated: ${new Date(data.generatedAt).toLocaleString()}\n#\n`;

  const addSection = (title, items) => {
    if (!items || items.length === 0) return;
    csv += `\nSection,Query\n`;
    items.forEach(q => { csv += `${esc(title)},${esc(typeof q === 'string' ? q : q.query)}\n`; });
  };

  // AI Overview
  if (s.aiOverview && s.aiOverview.length > 0) {
    csv += `\nSection,Title,Text,URL\n`;
    s.aiOverview.forEach(o => {
      csv += `${esc('AI Overview')},${esc(o.title)},${esc(o.text)},${esc(o.url || '')}\n`;
      if (o.references && o.references.length > 0) {
        o.references.forEach(ref => {
          csv += `${esc('AI Overview Source')},${esc(ref.title)},,"${esc(ref.url)}"\n`;
        });
      }
    });
  }

  addSection('Google Autocomplete', s.autocomplete);
  addSection('People Also Ask', s.paa);

  // Discussions & Forums
  if (s.discussions && s.discussions.length > 0) {
    csv += `\nSection,Title,Source,URL\n`;
    s.discussions.forEach(d => {
      csv += `${esc('Discussions & Forums')},${esc(d.title)},${esc(d.source)},${esc(d.url)}\n`;
    });
  }

  // SERP Images
  if (s.serpImages && s.serpImages.length > 0) {
    csv += `\nSection,Alt Text,Page URL\n`;
    s.serpImages.forEach(img => {
      csv += `${esc('Image Pack')},${esc(img.alt)},${esc(img.url)}\n`;
    });
  }

  addSection('Related Searches', s.related);

  // Related Search Terms (Google only)
  if (s.relatedSearchTerms && s.relatedSearchTerms.length > 0) {
    csv += `\nSection,Term,SERP Position,Rank Absolute,URL\n`;
    s.relatedSearchTerms.forEach(t => {
      csv += `${esc('Related Search Terms')},${esc(t.title)},${esc(t.position || '')},${t.rank_absolute || ''},${esc(t.url || '')}\n`;
    });
  }

  addSection('Google Trends', s.trends);

  if (s.googleSerp && s.googleSerp.length > 0) {
    csv += `\nEngine,Rank,Title,URL\n`;
    s.googleSerp.forEach(r => { csv += `Google,${r.rank},${esc(r.title)},${esc(r.url)}\n`; });
  }
  if (s.bingSerp && s.bingSerp.length > 0) {
    if (!s.googleSerp || s.googleSerp.length === 0) csv += `\nEngine,Rank,Title,URL\n`;
    s.bingSerp.forEach(r => { csv += `Bing,${r.rank},${esc(r.title)},${esc(r.url)}\n`; });
  }

  // Download
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `related-queries-${data.keyword.replace(/\s+/g, '-').toLowerCase()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}


// =========================================================================
// Shared utilities
// =========================================================================

function boolIcon(val) {
  return val
    ? '<span class="bool-yes" title="Yes">&#10003;</span>'
    : '<span class="bool-no" title="No">&#10007;</span>';
}

// =========================================================================
// Infographic Generator
// =========================================================================

(function () {
  // ── Brand state ──────────────────────────────────────────────────────────
  // Holds the currently applied brand overrides (null = use default brand.json)
  let activeBrand = null;

  const DEFAULT_PRIMARY = '#3D5166';
  const DEFAULT_ACCENT  = '#8BB8B8';

  // Color picker <-> hex text sync
  function syncColorInputs(pickerId, hexId) {
    const picker = document.getElementById(pickerId);
    const hex    = document.getElementById(hexId);
    picker.addEventListener('input', () => { hex.value = picker.value; });
    hex.addEventListener('input', () => {
      const v = hex.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) picker.value = v;
    });
  }
  syncColorInputs('ig-brand-primary-picker', 'ig-brand-primary');
  syncColorInputs('ig-brand-accent-picker',  'ig-brand-accent');

  // Read logo as base64
  function readLogoAsBase64() {
    return new Promise((resolve) => {
      const file = document.getElementById('ig-brand-logo').files[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result); // data:image/...;base64,...
      reader.readAsDataURL(file);
    });
  }

  // Apply brand button
  document.getElementById('ig-brand-apply').addEventListener('click', async () => {
    const name    = document.getElementById('ig-brand-name').value.trim();
    const url     = document.getElementById('ig-brand-url').value.trim();
    const primary = document.getElementById('ig-brand-primary').value.trim() || DEFAULT_PRIMARY;
    const accent  = document.getElementById('ig-brand-accent').value.trim()  || DEFAULT_ACCENT;
    const cta     = document.getElementById('ig-brand-cta').value.trim();
    const logoB64 = await readLogoAsBase64();

    activeBrand = { name, url, primary, accent, cta, logoB64 };

    const badge  = document.getElementById('ig-brand-badge');
    const status = document.getElementById('ig-brand-status');
    badge.textContent  = name || 'Custom brand';
    status.textContent = 'Brand applied';
    setTimeout(() => { status.textContent = ''; }, 3000);
  });

  // Reset brand button
  document.getElementById('ig-brand-reset').addEventListener('click', () => {
    activeBrand = null;
    document.getElementById('ig-brand-name').value          = '';
    document.getElementById('ig-brand-url').value           = '';
    document.getElementById('ig-brand-primary').value       = DEFAULT_PRIMARY;
    document.getElementById('ig-brand-primary-picker').value = DEFAULT_PRIMARY;
    document.getElementById('ig-brand-accent').value        = DEFAULT_ACCENT;
    document.getElementById('ig-brand-accent-picker').value  = DEFAULT_ACCENT;
    document.getElementById('ig-brand-cta').value           = '';
    document.getElementById('ig-brand-logo').value          = '';
    document.getElementById('ig-brand-badge').textContent   = 'Riverside Recovery (default)';
    document.getElementById('ig-brand-status').textContent  = 'Reset to default';
    setTimeout(() => { document.getElementById('ig-brand-status').textContent = ''; }, 3000);
  });

  // ── Tab switching ─────────────────────────────────────────────────────────
  document.querySelectorAll('.ig-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.ig-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.ig-tab-panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.querySelector(`.ig-tab-panel[data-tabpanel="${tab.dataset.tab}"]`).classList.add('active');
    });
  });

  // ── Core generate function ────────────────────────────────────────────────
  async function runGenerate(endpoint, body) {
    const progress = document.getElementById('ig-progress');
    const results  = document.getElementById('results-infographic');

    // Attach brand overrides if applied
    if (activeBrand) body.brand = activeBrand;

    progress.style.display = 'block';
    results.innerHTML = '';

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await resp.json();
      progress.style.display = 'none';

      if (!resp.ok) {
        results.innerHTML = `<div class="error-box"><strong>Error:</strong> ${escapeHtml(data.error || 'Unknown error')}</div>`;
        return;
      }

      if (!data.images || data.images.length === 0) {
        results.innerHTML = `<div class="error-box">No images were generated. Check the article URL or try pasting text.</div>`;
        return;
      }

      // Build image grid
      let html = `<div class="ig-images-grid">`;
      for (const img of data.images) {
        html += `
          <div class="ig-image-card">
            <img src="${img.url}?t=${Date.now()}" alt="${escapeHtml(img.filename)}" loading="lazy">
            <div class="ig-image-meta">
              <span class="ig-image-label">${escapeHtml(img.filename)}</span>
              <span class="ig-image-size">${img.size_kb} KB</span>
              <a class="ig-download-btn" href="${img.url}" download="${escapeHtml(img.filename)}">Download</a>
            </div>
          </div>`;
      }
      html += `</div>`;

      if (data.log) {
        html += `<details style="margin-top:16px;"><summary style="cursor:pointer;font-size:13px;color:#666;">Show generation log</summary><div class="ig-log">${escapeHtml(data.log)}</div></details>`;
      }

      results.innerHTML = html;
    } catch (err) {
      progress.style.display = 'none';
      results.innerHTML = `<div class="error-box">Request failed: ${escapeHtml(err.message)}</div>`;
    }
  }

  // URL form
  document.getElementById('form-infographic-url').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url       = document.getElementById('ig-url').value.trim();
    const maxImages = parseInt(document.getElementById('ig-max').value, 10);
    await runGenerate('/api/infographic/generate', { url, maxImages });
  });

  // Text form
  document.getElementById('form-infographic-text').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text      = document.getElementById('ig-text').value.trim();
    const maxImages = parseInt(document.getElementById('ig-max-text').value, 10);
    await runGenerate('/api/infographic/generate-text', { text, maxImages });
  });
})();

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ═══════════════════════════════════════════════════════════════════
// CONTENT AUDIT
// ═══════════════════════════════════════════════════════════════════
(function () {
  // ── File-drop UI ──────────────────────────────────────────────────
  const fileInput = document.getElementById('ca-csv');
  const fileDrop  = document.getElementById('ca-file-drop');
  const fileLabel = document.getElementById('ca-file-name');

  fileInput.addEventListener('change', () => {
    fileLabel.textContent = fileInput.files[0] ? fileInput.files[0].name : 'No file selected';
  });

  ['dragover', 'dragenter'].forEach(evt => {
    fileDrop.addEventListener(evt, (e) => { e.preventDefault(); fileDrop.classList.add('ca-drag-over'); });
  });
  ['dragleave', 'drop'].forEach(evt => {
    fileDrop.addEventListener(evt, () => fileDrop.classList.remove('ca-drag-over'));
  });
  fileDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && f.name.endsWith('.csv')) {
      const dt = new DataTransfer();
      dt.items.add(f);
      fileInput.files = dt.files;
      fileLabel.textContent = f.name;
    }
  });

  // ── Form submit ───────────────────────────────────────────────────
  document.getElementById('form-content-audit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sitemapUrl = document.getElementById('ca-sitemap').value.trim();
    const file = fileInput.files[0];

    if (!file) { alert('Please select a CSV file.'); return; }

    const container  = document.getElementById('results-content-audit');
    const submitBtn  = document.querySelector('#panel-content-audit .btn-submit');
    const progressEl = document.getElementById('ca-progress');

    container.innerHTML = '';
    progressEl.style.display = 'block';
    submitBtn.disabled = true;

    // Read CSV as text
    const csvData = await file.text();

    try {
      const res = await fetch('/api/content-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvData, sitemapUrl }),
      });

      progressEl.style.display = 'none';
      const data = await res.json();

      if (!res.ok) {
        container.innerHTML = `<div class="error-message">${escapeHtml(data.error || 'Audit failed')}</div>`;
        return;
      }

      renderContentAudit(container, data);
    } catch (err) {
      progressEl.style.display = 'none';
      container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
    } finally {
      submitBtn.disabled = false;
    }
  });

  // ── Render ────────────────────────────────────────────────────────
  function renderContentAudit(container, data) {
    const { totalRows, blogCount, nonBlogCount, indexedCount, notIndexedCount,
            actionCounts, clickBuckets, blogActions, nonBlogActions,
            backlinkBuckets, rows } = data;

    const actionColors = {
      KEEP: '#4caf50', DELETE: '#e53935', REDIRECT: '#ff9800', UPGRADE: '#2196f3'
    };

    // ── Summary cards ─────────────────────────────────────────────
    const summaryHtml = `
      <div class="ca-summary-grid">
        <div class="ca-summary-card">
          <div class="ca-summary-num">${totalRows}</div>
          <div class="ca-summary-label">Total Pages</div>
        </div>
        <div class="ca-summary-card">
          <div class="ca-summary-num">${blogCount}</div>
          <div class="ca-summary-label">Blog Posts</div>
        </div>
        <div class="ca-summary-card">
          <div class="ca-summary-num" style="color:#4caf50">${indexedCount}</div>
          <div class="ca-summary-label">Indexed</div>
        </div>
        <div class="ca-summary-card">
          <div class="ca-summary-num" style="color:#e53935">${notIndexedCount}</div>
          <div class="ca-summary-label">Not Indexed</div>
        </div>
        ${Object.entries(actionCounts).map(([action, count]) => `
          <div class="ca-summary-card">
            <div class="ca-summary-num" style="color:${actionColors[action]}">${count}</div>
            <div class="ca-summary-label">${action}</div>
          </div>
        `).join('')}
      </div>`;

    // ── Charts section ────────────────────────────────────────────
    const chartsHtml = `
      <div class="ca-charts-section">
        <h3 class="ca-section-title">Content Performance Dashboard</h3>
        <div class="ca-charts-grid">
          <div class="ca-chart-card">
            <div class="ca-chart-title">Action Distribution</div>
            <canvas id="ca-chart-actions" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-actions">⬇ Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Click Buckets</div>
            <canvas id="ca-chart-clicks" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-clicks">⬇ Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Indexed vs Not Indexed</div>
            <canvas id="ca-chart-indexed" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-indexed">⬇ Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Blog Post Actions</div>
            <canvas id="ca-chart-blog" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-blog">⬇ Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Backlink Distribution</div>
            <canvas id="ca-chart-backlinks" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-backlinks">⬇ Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Blog vs Non-Blog</div>
            <canvas id="ca-chart-type" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="ca-chart-type">⬇ Download</button>
          </div>
        </div>
      </div>`;

    // ── Table & export ────────────────────────────────────────────
    const tableHtml = `
      <div class="ca-table-section">
        <div class="ca-table-header">
          <h3 class="ca-section-title">Audit Results</h3>
          <div class="ca-table-controls">
            <div class="ca-filter-row">
              <label>Filter by action:</label>
              <select id="ca-filter-action">
                <option value="">All</option>
                <option value="KEEP">KEEP</option>
                <option value="DELETE">DELETE</option>
                <option value="REDIRECT">REDIRECT</option>
                <option value="UPGRADE">UPGRADE</option>
              </select>
              <label style="margin-left:12px;">Type:</label>
              <select id="ca-filter-type">
                <option value="">All</option>
                <option value="blog">Blog</option>
                <option value="other">Non-Blog</option>
              </select>
            </div>
            <button class="ca-export-btn" id="ca-export-csv">⬇ Export CSV</button>
          </div>
        </div>
        <div class="ca-table-wrap" id="ca-table-wrap">
          ${buildTable(rows)}
        </div>
      </div>`;

    container.innerHTML = summaryHtml + chartsHtml + tableHtml;

    // Draw charts after DOM is ready
    setTimeout(() => {
      drawBarChart('ca-chart-actions', Object.keys(actionCounts), Object.values(actionCounts),
        Object.keys(actionCounts).map(k => actionColors[k]));
      drawBarChart('ca-chart-clicks', Object.keys(clickBuckets), Object.values(clickBuckets),
        ['#9c27b0','#3f51b5','#00bcd4','#009688','#8bc34a']);
      drawPieChart('ca-chart-indexed',
        ['Indexed', 'Not Indexed'], [indexedCount, notIndexedCount],
        ['#4caf50', '#e53935']);
      drawBarChart('ca-chart-blog', Object.keys(blogActions), Object.values(blogActions),
        Object.keys(blogActions).map(k => actionColors[k]));
      drawBarChart('ca-chart-backlinks', Object.keys(backlinkBuckets), Object.values(backlinkBuckets),
        ['#e91e63','#ff5722','#ff9800','#ffc107','#8bc34a']);
      drawPieChart('ca-chart-type',
        ['Blog Posts', 'Other Pages'], [blogCount, nonBlogCount],
        ['#2196f3', '#ff9800']);
    }, 50);

    // Download chart buttons
    container.querySelectorAll('.ca-dl-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const canvas = document.getElementById(btn.dataset.chart);
        const link = document.createElement('a');
        link.download = btn.dataset.chart + '.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
      });
    });

    // Filters
    const filterAction = document.getElementById('ca-filter-action');
    const filterType   = document.getElementById('ca-filter-type');
    const tableWrap    = document.getElementById('ca-table-wrap');

    function applyFilters() {
      const fa = filterAction.value;
      const ft = filterType.value;
      const filtered = rows.filter(r => {
        if (fa && r['Action Needed'] !== fa) return false;
        if (ft === 'blog' && !r._isBlog) return false;
        if (ft === 'other' && r._isBlog) return false;
        return true;
      });
      tableWrap.innerHTML = buildTable(filtered);
    }
    filterAction.addEventListener('change', applyFilters);
    filterType.addEventListener('change', applyFilters);

    // Export CSV
    document.getElementById('ca-export-csv').addEventListener('click', () => {
      exportCSV(rows);
    });
  }

  // ── Table builder ─────────────────────────────────────────────────
  function buildTable(rows) {
    if (!rows || rows.length === 0) return '<p class="ca-empty">No rows match the current filter.</p>';

    const actionColors = {
      KEEP: '#4caf50', DELETE: '#e53935', REDIRECT: '#ff9800', UPGRADE: '#2196f3'
    };

    return `
      <table class="ca-table">
        <thead>
          <tr>
            <th>URL</th>
            <th>Content Type</th>
            <th>Action</th>
            <th>Reason</th>
            <th>Clicks</th>
            <th>Impressions</th>
            <th>Sessions</th>
            <th>Backlinks</th>
            <th>Inlinks</th>
            <th>Indexed</th>
            <th>Days Published</th>
            <th>Days Edited</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr class="ca-row-${(r['Action Needed'] || '').toLowerCase()}">
              <td class="ca-url-cell" title="${escapeHtml(r._url || '')}">
                <a href="${escapeHtml(r._url || '')}" target="_blank" rel="noopener">${escapeHtml((r._url || '').replace(/^https?:\/\/[^/]+/, ''))}</a>
              </td>
              <td>${r['Content Type'] ? `<span class="ca-badge ca-badge-blog">Blog</span>` : ''}</td>
              <td><span class="ca-action-badge" style="background:${actionColors[r['Action Needed']] || '#999'}">${escapeHtml(r['Action Needed'] || '')}</span></td>
              <td class="ca-reason-cell">${escapeHtml(r['Action Reason'] || '')}</td>
              <td class="ca-num">${r._clicks}</td>
              <td class="ca-num">${r._impressions}</td>
              <td class="ca-num">${r._ga4Sessions}</td>
              <td class="ca-num">${r._backlinks}</td>
              <td class="ca-num">${r._uniqueInlinks}</td>
              <td>${r._isOnGoogle ? '<span style="color:#4caf50;font-weight:600">✓ On Google</span>' : '<span style="color:#e53935;font-weight:600">✗ Not on Google</span>'}</td>
              <td class="ca-num">${r._daysSincePublished}</td>
              <td class="ca-num">${r._daysSinceEdited}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`;
  }

  // ── CSV export ────────────────────────────────────────────────────
  function exportCSV(rows) {
    if (!rows || rows.length === 0) return;

    const headers = [
      'URL', 'Content Type', 'Action Needed', 'Action Reason',
      'Clicks', 'Impressions', 'Sessions', 'Backlinks', 'Internal Links',
      'Indexed', 'Days Since Published', 'Days Since Edited',
    ];

    const csvLines = [headers.map(csvEscape).join(',')];
    rows.forEach(r => {
      csvLines.push([
        r._url || '',
        r._isBlog ? 'Blog' : 'Other',
        r['Action Needed'] || '',
        r['Action Reason'] || '',
        r._clicks,
        r._impressions,
        r._ga4Sessions,
        r._backlinks,
        r._uniqueInlinks,
        r._isOnGoogle ? 'Indexed' : 'Not Indexed',
        r._daysSincePublished,
        r._daysSinceEdited,
      ].map(csvEscape).join(','));
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'content-audit-results.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function csvEscape(val) {
    const s = String(val === null || val === undefined ? '' : val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  // ── Chart helpers (vanilla canvas, no library) ────────────────────
  function drawBarChart(canvasId, labels, values, colors) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const padL = 48, padR = 16, padT = 20, padB = 50;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const max = Math.max(...values, 1);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);

    const barW = chartW / labels.length * 0.6;
    const gap  = chartW / labels.length;

    // Gridlines
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + chartH - (i / 4) * chartH;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + chartW, y); ctx.stroke();
      ctx.fillStyle = '#999'; ctx.font = '11px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(Math.round(max * i / 4), padL - 4, y + 4);
    }

    // Bars
    labels.forEach((label, i) => {
      const x = padL + i * gap + gap * 0.2;
      const h = (values[i] / max) * chartH;
      const y = padT + chartH - h;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barW, h, 4) : ctx.rect(x, y, barW, h);
      ctx.fill();

      // Value label
      ctx.fillStyle = '#333'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(values[i], x + barW / 2, y - 5);

      // X label
      ctx.fillStyle = '#555'; ctx.font = '11px sans-serif';
      const lx = x + barW / 2;
      const ly = padT + chartH + 16;
      ctx.fillText(label.length > 8 ? label.slice(0, 7) + '…' : label, lx, ly);
    });

    // Axis
    ctx.strokeStyle = '#ccc'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + chartH); ctx.lineTo(padL + chartW, padT + chartH); ctx.stroke();
  }

  function drawPieChart(canvasId, labels, values, colors) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);

    const total = values.reduce((a, b) => a + b, 0) || 1;
    const cx = W / 2 - 30, cy = H / 2, r = Math.min(W, H) / 2 - 30;
    let startAngle = -Math.PI / 2;

    values.forEach((val, i) => {
      const slice = (val / total) * 2 * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startAngle, startAngle + slice);
      ctx.closePath();
      ctx.fillStyle = colors[i % colors.length];
      ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();

      // Label inside slice
      const midAngle = startAngle + slice / 2;
      const lx = cx + Math.cos(midAngle) * r * 0.65;
      const ly = cy + Math.sin(midAngle) * r * 0.65;
      if (val > 0) {
        ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(val, lx, ly + 4);
      }
      startAngle += slice;
    });

    // Legend
    const legendX = W - 80, legendStartY = H / 2 - (labels.length * 20) / 2;
    labels.forEach((label, i) => {
      const ly = legendStartY + i * 22;
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(legendX, ly, 14, 14);
      ctx.fillStyle = '#333'; ctx.font = '11px sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(label.slice(0, 12), legendX + 18, ly + 11);
    });
  }
})();

// ═══════════════════════════════════════════════════════════════════
// CONTENT FRESHNESS CHECKER
// ═══════════════════════════════════════════════════════════════════
(function () {
  // ── File-drop UI ──────────────────────────────────────────────────
  const cfFileInput = document.getElementById('cf-csv');
  const cfFileDrop  = document.getElementById('cf-file-drop');
  const cfFileLabel = document.getElementById('cf-file-name');

  cfFileInput.addEventListener('change', () => {
    cfFileLabel.textContent = cfFileInput.files[0] ? cfFileInput.files[0].name : 'No file selected';
  });

  ['dragover', 'dragenter'].forEach(evt => {
    cfFileDrop.addEventListener(evt, (e) => { e.preventDefault(); cfFileDrop.classList.add('ca-drag-over'); });
  });
  ['dragleave', 'drop'].forEach(evt => {
    cfFileDrop.addEventListener(evt, () => cfFileDrop.classList.remove('ca-drag-over'));
  });
  cfFileDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && f.name.endsWith('.csv')) {
      const dt = new DataTransfer();
      dt.items.add(f);
      cfFileInput.files = dt.files;
      cfFileLabel.textContent = f.name;
    }
  });

  // ── Form submit ───────────────────────────────────────────────────
  document.getElementById('form-content-freshness').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = cfFileInput.files[0];
    if (!file) { alert('Please select a CSV file.'); return; }

    const container  = document.getElementById('results-content-freshness');
    const submitBtn  = document.querySelector('#panel-content-freshness .btn-submit');
    const progressEl = document.getElementById('cf-progress');

    container.innerHTML = '';
    progressEl.style.display = 'block';
    submitBtn.disabled = true;

    const csvData = await file.text();

    try {
      const res = await fetch('/api/content-freshness', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvData }),
      });

      progressEl.style.display = 'none';
      const data = await res.json();

      if (!res.ok) {
        container.innerHTML = `<div class="error-message">${escapeHtml(data.error || 'Freshness check failed')}</div>`;
        return;
      }

      renderContentFreshness(container, data);
    } catch (err) {
      progressEl.style.display = 'none';
      container.innerHTML = '<div class="error-message">Network error. Is the server running?</div>';
    } finally {
      submitBtn.disabled = false;
    }
  });

  // ── Render ────────────────────────────────────────────────────────
  function renderContentFreshness(container, data) {
    const { totalRows, freshnessCounts, actionCounts, avgScore, scoreBuckets, rows } = data;

    const freshnessColors = { Fresh: '#4caf50', Aging: '#ff9800', Stale: '#e65100', Critical: '#e53935' };
    const actionColors = {
      'High Priority Refresh': '#e53935',
      'Refresh for CTR Optimization': '#ff9800',
      'Consider Deletion': '#9e9e9e',
      'Consolidate or Refresh': '#2196f3',
      'Monitor': '#4caf50',
    };

    // ── Summary cards ─────────────────────────────────────────────
    const summaryHtml = `
      <div class="ca-summary-grid">
        <div class="ca-summary-card">
          <div class="ca-summary-num">${totalRows}</div>
          <div class="ca-summary-label">Total Pages</div>
        </div>
        <div class="ca-summary-card">
          <div class="ca-summary-num">${avgScore}</div>
          <div class="ca-summary-label">Avg Priority Score</div>
        </div>
        ${Object.entries(freshnessCounts).map(([cat, count]) => `
          <div class="ca-summary-card">
            <div class="ca-summary-num" style="color:${freshnessColors[cat]}">${count}</div>
            <div class="ca-summary-label">${cat}</div>
          </div>
        `).join('')}
      </div>`;

    // ── Charts section ────────────────────────────────────────────
    const chartsHtml = `
      <div class="ca-charts-section">
        <h3 class="ca-section-title">Freshness Dashboard</h3>
        <div class="ca-charts-grid">
          <div class="ca-chart-card">
            <div class="ca-chart-title">Freshness Distribution</div>
            <canvas id="cf-chart-freshness" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="cf-chart-freshness">Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Recommended Actions</div>
            <canvas id="cf-chart-actions" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="cf-chart-actions">Download</button>
          </div>
          <div class="ca-chart-card">
            <div class="ca-chart-title">Priority Score Distribution</div>
            <canvas id="cf-chart-scores" width="340" height="220"></canvas>
            <button class="ca-dl-btn" data-chart="cf-chart-scores">Download</button>
          </div>
        </div>
      </div>`;

    // ── Table & export ────────────────────────────────────────────
    const tableHtml = `
      <div class="cf-table-section">
        <div class="cf-table-header">
          <h3 class="ca-section-title">Freshness Results</h3>
          <div class="cf-table-controls">
            <div class="cf-filter-row">
              <label>Category:</label>
              <select id="cf-filter-category">
                <option value="">All</option>
                <option value="Critical">Critical</option>
                <option value="Stale">Stale</option>
                <option value="Aging">Aging</option>
                <option value="Fresh">Fresh</option>
              </select>
              <label style="margin-left:12px;">Action:</label>
              <select id="cf-filter-action">
                <option value="">All</option>
                ${Object.keys(actionCounts).map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('')}
              </select>
            </div>
            <button class="cf-export-btn" id="cf-export-csv">Export CSV</button>
          </div>
        </div>
        <div class="ca-table-wrap" id="cf-table-wrap">
          ${buildCfTable(rows)}
        </div>
      </div>`;

    container.innerHTML = summaryHtml + chartsHtml + tableHtml;

    // Draw charts
    setTimeout(() => {
      drawCfBarChart('cf-chart-freshness',
        Object.keys(freshnessCounts), Object.values(freshnessCounts),
        Object.keys(freshnessCounts).map(k => freshnessColors[k]));
      drawCfBarChart('cf-chart-actions',
        Object.keys(actionCounts), Object.values(actionCounts),
        Object.keys(actionCounts).map(k => actionColors[k] || '#999'));
      drawCfBarChart('cf-chart-scores',
        Object.keys(scoreBuckets), Object.values(scoreBuckets),
        ['#4caf50', '#8bc34a', '#ff9800', '#e65100', '#e53935']);
    }, 50);

    // Download chart buttons
    container.querySelectorAll('.ca-dl-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const canvas = document.getElementById(btn.dataset.chart);
        if (!canvas) return;
        const link = document.createElement('a');
        link.download = btn.dataset.chart + '.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
      });
    });

    // Filters
    const filterCategory = document.getElementById('cf-filter-category');
    const filterAction   = document.getElementById('cf-filter-action');
    const tableWrap      = document.getElementById('cf-table-wrap');

    function applyFilters() {
      const fc = filterCategory.value;
      const fa = filterAction.value;
      const filtered = rows.filter(r => {
        if (fc && r._freshnessCategory !== fc) return false;
        if (fa && r._action !== fa) return false;
        return true;
      });
      tableWrap.innerHTML = buildCfTable(filtered);
    }
    filterCategory.addEventListener('change', applyFilters);
    filterAction.addEventListener('change', applyFilters);

    // Export CSV
    document.getElementById('cf-export-csv').addEventListener('click', () => {
      cfExportCSV(rows);
    });
  }

  // ── Table builder ─────────────────────────────────────────────────
  function buildCfTable(rows) {
    if (!rows || rows.length === 0) return '<p class="ca-empty">No rows match the current filter.</p>';

    const actionColors = {
      'High Priority Refresh': '#e53935',
      'Refresh for CTR Optimization': '#ff9800',
      'Consider Deletion': '#9e9e9e',
      'Consolidate or Refresh': '#2196f3',
      'Monitor': '#4caf50',
    };

    function scoreClass(s) {
      if (s >= 600) return 'cf-score-high';
      if (s >= 300) return 'cf-score-medium';
      return 'cf-score-low';
    }

    function badgeClass(cat) {
      return 'cf-badge-' + cat.toLowerCase();
    }

    function rowClass(action) {
      return 'cf-row-' + action.toLowerCase().replace(/\s+/g, '-').replace(/[()]/g, '');
    }

    return `
      <table class="ca-table">
        <thead>
          <tr>
            <th>URL</th>
            <th>Eff. Age</th>
            <th>Category</th>
            <th>Fresh. W</th>
            <th>Traffic W</th>
            <th>Auth. W</th>
            <th>Opp. W</th>
            <th>Priority</th>
            <th>Action</th>
            <th>Explanation</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr class="${rowClass(r._action)}">
              <td class="ca-url-cell" title="${escapeHtml(r._url || '')}">
                <a href="${escapeHtml(r._url || '')}" target="_blank" rel="noopener">${escapeHtml((r._url || '').replace(/^https?:\/\/[^/]+/, ''))}</a>
              </td>
              <td class="ca-num">${r._effectiveAge}d</td>
              <td><span class="cf-badge ${badgeClass(r._freshnessCategory)}">${r._freshnessCategory}</span></td>
              <td class="cf-weight-cell">${r._freshnessWeight}</td>
              <td class="cf-weight-cell">${r._trafficWeight}</td>
              <td class="cf-weight-cell">${r._authorityWeight}</td>
              <td class="cf-weight-cell">${r._opportunityWeight}</td>
              <td class="cf-score-cell ${scoreClass(r._priorityScore)}">${r._priorityScore}</td>
              <td><span class="cf-action-badge" style="background:${actionColors[r._action] || '#999'}">${escapeHtml(r._action)}</span></td>
              <td class="ca-reason-cell">${escapeHtml(r._reason)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>`;
  }

  // ── CSV export ────────────────────────────────────────────────────
  function cfExportCSV(rows) {
    if (!rows || rows.length === 0) return;

    const headers = [
      'URL', 'Effective Age', 'Freshness Category',
      'Freshness Weight', 'Traffic Weight', 'Authority Weight', 'Opportunity Weight',
      'Recrawl Lag Weight', 'Priority Score', 'Recommended Action', 'Explanation',
      'Clicks', 'Impressions', 'Backlinks',
      'Days Since Published', 'Days Since Modified', 'Days Since Crawled',
    ];

    function esc(val) {
      const s = String(val === null || val === undefined ? '' : val);
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    }

    const csvLines = [headers.map(esc).join(',')];
    rows.forEach(r => {
      csvLines.push([
        r._url || '',
        r._effectiveAge,
        r._freshnessCategory,
        r._freshnessWeight,
        r._trafficWeight,
        r._authorityWeight,
        r._opportunityWeight,
        r._recrawlLagWeight,
        r._priorityScore,
        r._action,
        r._reason,
        r._clicks,
        r._impressions,
        r._backlinks,
        r._daysSincePublished,
        r._daysSinceModified,
        r._daysSinceCrawled,
      ].map(esc).join(','));
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'content-freshness-results.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  // ── Chart helper (self-contained for this IIFE) ─────────────────
  function drawCfBarChart(canvasId, labels, values, colors) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const padL = 48, padR = 16, padT = 20, padB = 60;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const max = Math.max(...values, 1);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);

    const barW = chartW / labels.length * 0.6;
    const gap  = chartW / labels.length;

    // Gridlines
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + chartH - (chartH * i / 4);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillStyle = '#999'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(Math.round(max * i / 4), padL - 6, y + 4);
    }

    // Bars
    labels.forEach((label, i) => {
      const x = padL + gap * i + (gap - barW) / 2;
      const barH = (values[i] / max) * chartH;
      const y = padT + chartH - barH;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, [4, 4, 0, 0]);
      ctx.fill();
      // Value label
      ctx.fillStyle = '#333'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(values[i], x + barW / 2, y - 4);
      // X label (wrap long text)
      ctx.fillStyle = '#666'; ctx.font = '10px sans-serif';
      const words = label.split(' ');
      let lineY = padT + chartH + 14;
      let currentLine = '';
      words.forEach(word => {
        const testLine = currentLine ? currentLine + ' ' + word : word;
        if (ctx.measureText(testLine).width > gap - 4 && currentLine) {
          ctx.fillText(currentLine, x + barW / 2, lineY);
          lineY += 12;
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      });
      if (currentLine) ctx.fillText(currentLine, x + barW / 2, lineY);
    });
  }
})();

// ─── Keyword Cannibalism ─────────────────────────────────────────────────────
(function () {
  let kcState = null; // OAuth state token

  const btnSignin = document.getElementById('kc-btn-signin');
  const btnSignout = document.getElementById('kc-btn-signout');
  const stepAuth = document.getElementById('kc-step-auth');
  const stepConfig = document.getElementById('kc-step-config');
  const authStatus = document.getElementById('kc-auth-status');
  const propertySelect = document.getElementById('kc-property');
  const form = document.getElementById('form-keyword-cannibalism');
  const progressEl = document.getElementById('kc-progress');
  const progressStatus = document.getElementById('kc-progress-status');
  const resultsEl = document.getElementById('results-keyword-cannibalism');

  // Listen for OAuth postMessage from popup
  window.addEventListener('message', async (event) => {
    if (!event.data || !event.data.type) return;
    if (event.data.type === 'gsc-auth-success') {
      kcState = event.data.state;
      authStatus.textContent = '';
      await loadProperties();
    } else if (event.data.type === 'gsc-auth-error') {
      authStatus.textContent = 'Authentication failed: ' + (event.data.error || 'unknown error');
      authStatus.className = 'kc-auth-status kc-auth-error';
    }
  });

  btnSignin.addEventListener('click', async () => {
    btnSignin.disabled = true;
    authStatus.textContent = 'Opening Google sign-in\u2026';
    authStatus.className = 'kc-auth-status';
    try {
      const res = await fetch('/api/keyword-cannibalism/auth-url');
      const data = await res.json();
      kcState = data.state;
      const popup = window.open(data.url, 'gsc-auth', 'width=500,height=650,resizable=yes');
      if (!popup) {
        authStatus.textContent = 'Popup blocked. Please allow popups for this page.';
        authStatus.className = 'kc-auth-status kc-auth-error';
      }
    } catch (e) {
      authStatus.textContent = 'Error starting auth: ' + e.message;
      authStatus.className = 'kc-auth-status kc-auth-error';
    } finally {
      btnSignin.disabled = false;
    }
  });

  btnSignout.addEventListener('click', () => {
    kcState = null;
    stepConfig.style.display = 'none';
    stepAuth.style.display = '';
    progressEl.style.display = 'none';
    resultsEl.innerHTML = '';
    authStatus.textContent = '';
    authStatus.className = 'kc-auth-status';
  });

  async function loadProperties() {
    propertySelect.innerHTML = '<option value="">Loading\u2026</option>';
    try {
      const res = await fetch('/api/keyword-cannibalism/properties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: kcState }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      propertySelect.innerHTML = '';
      if (!data.sites || data.sites.length === 0) {
        propertySelect.innerHTML = '<option value="">No properties found</option>';
      } else {
        data.sites.forEach(site => {
          const opt = document.createElement('option');
          opt.value = site.url;
          opt.textContent = site.url + (site.permissionLevel ? ' (' + site.permissionLevel + ')' : '');
          propertySelect.appendChild(opt);
        });
      }

      stepAuth.style.display = 'none';
      stepConfig.style.display = '';
    } catch (e) {
      authStatus.textContent = 'Failed to load properties: ' + e.message;
      authStatus.className = 'kc-auth-status kc-auth-error';
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const siteUrl = propertySelect.value;
    const dateRange = document.getElementById('kc-date-range').value;
    if (!siteUrl) return;

    resultsEl.innerHTML = '';
    progressEl.style.display = '';
    progressStatus.textContent = 'Pulling query data\u2026';
    form.querySelector('button[type=submit]').disabled = true;

    try {
      const res = await fetch('/api/keyword-cannibalism/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: kcState, siteUrl, dateRange }),
      });
      const data = await res.json();
      progressEl.style.display = 'none';

      if (data.error) {
        resultsEl.innerHTML = '<p class="kc-error">Error: ' + escapeHtml(data.error) + '</p>';
        return;
      }

      renderCannibalism(data);
    } catch (err) {
      progressEl.style.display = 'none';
      resultsEl.innerHTML = '<p class="kc-error">Request failed: ' + escapeHtml(err.message) + '</p>';
    } finally {
      form.querySelector('button[type=submit]').disabled = false;
    }
  });

  function renderCannibalism(data) {
    if (!data.results || data.results.length === 0) {
      resultsEl.innerHTML = '<div class="kc-empty">No keyword cannibalism found. All queries had only one competing URL with \u2265250 impressions.</div>';
      return;
    }

    const dateLabel = data.dateRange ? data.dateRange.startDate + ' \u2192 ' + data.dateRange.endDate : '';

    let html = `
      <div class="kc-summary-bar">
        <div class="kc-summary-item">
          <span class="kc-summary-num">${data.cannibalisedCount.toLocaleString()}</span>
          <span class="kc-summary-label">Cannibalised queries</span>
        </div>
        <div class="kc-summary-item">
          <span class="kc-summary-num">${data.totalQueriesAnalyzed.toLocaleString()}</span>
          <span class="kc-summary-label">Total queries analysed</span>
        </div>
        <div class="kc-summary-item kc-summary-date">
          <span class="kc-summary-label">${escapeHtml(dateLabel)}</span>
        </div>
        <button class="kc-export-btn" id="kc-export-btn">Export CSV</button>
      </div>
    `;

    html += '<div class="kc-table-wrap"><table class="kc-table"><thead><tr>';
    html += '<th>Query</th><th style="white-space:nowrap">Total Impr.</th><th style="white-space:nowrap">Total Clicks</th><th>Competing URLs &amp; Metrics</th>';
    html += '</tr></thead><tbody>';

    for (const item of data.results) {
      const totalImpr = item.totalImpressions || 1;
      const urlRows = item.urls.map((u, i) => {
        const sharePct = Math.round((u.impressions / totalImpr) * 100);
        return (
          `<div class="kc-url-row ${i === 0 ? 'kc-url-primary' : 'kc-url-secondary'}">` +
          `<span class="kc-url-text" title="${escapeHtml(u.url)}">${escapeHtml(u.url)}</span>` +
          `<span class="kc-url-badge kc-badge-impr" title="Impressions">\uD83D\uDC41 ${u.impressions.toLocaleString()}</span>` +
          `<span class="kc-url-badge kc-badge-click" title="Clicks">\uD83D\uDDD1 ${u.clicks.toLocaleString()}</span>` +
          `<span class="kc-url-badge kc-badge-share" title="Share of impressions">${sharePct}%</span>` +
          `</div>`
        );
      }).join('');

      html += `<tr>
        <td class="kc-query-cell">${escapeHtml(item.query)}</td>
        <td class="kc-num">${item.totalImpressions.toLocaleString()}</td>
        <td class="kc-num">${item.totalClicks.toLocaleString()}</td>
        <td class="kc-urls-cell">${urlRows}</td>
      </tr>`;
    }

    html += '</tbody></table></div>';
    resultsEl.innerHTML = html;

    document.getElementById('kc-export-btn').addEventListener('click', () => exportKcCsv(data));
  }

  function exportKcCsv(data) {
    const rows = [['Query', 'Total Impressions', 'Total Clicks', 'URL', 'URL Impressions', 'URL Clicks']];
    for (const item of data.results) {
      for (const u of item.urls) {
        rows.push([item.query, item.totalImpressions, item.totalClicks, u.url, u.impressions, u.clicks]);
      }
    }
    const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'keyword-cannibalism.csv';
    a.click();
  }
})();

// ─── Google Analytics ────────────────────────────────────────────────────────
(function () {
  let ga4State = null;

  const btnSignin = document.getElementById('ga4-btn-signin');
  const btnSignout = document.getElementById('ga4-btn-signout');
  const stepAuth = document.getElementById('ga4-step-auth');
  const stepConfig = document.getElementById('ga4-step-config');
  const authStatus = document.getElementById('ga4-auth-status');
  const propertySelect = document.getElementById('ga4-property');
  const compareCheckbox = document.getElementById('ga4-compare');
  const compareLabel = document.getElementById('ga4-compare-label');
  const form = document.getElementById('form-google-analytics');
  const progressEl = document.getElementById('ga4-progress');
  const progressStatus = document.getElementById('ga4-progress-status');
  const resultsEl = document.getElementById('results-google-analytics');

  // Toggle label
  compareCheckbox.addEventListener('change', () => {
    compareLabel.textContent = compareCheckbox.checked ? 'On' : 'Off';
  });

  // OAuth message listener
  window.addEventListener('message', async (event) => {
    if (!event.data || !event.data.type) return;
    if (event.data.type === 'ga-auth-success') {
      ga4State = event.data.state;
      authStatus.textContent = '';
      await loadProperties();
    } else if (event.data.type === 'ga-auth-error') {
      authStatus.textContent = 'Authentication failed: ' + (event.data.error || 'unknown error');
      authStatus.className = 'kc-auth-status kc-auth-error';
    }
  });

  btnSignin.addEventListener('click', async () => {
    btnSignin.disabled = true;
    authStatus.textContent = 'Opening Google sign-in\u2026';
    authStatus.className = 'kc-auth-status';
    try {
      const res = await fetch('/api/google-analytics/auth-url');
      const data = await res.json();
      ga4State = data.state;
      const popup = window.open(data.url, 'ga-auth', 'width=500,height=650,resizable=yes');
      if (!popup) {
        authStatus.textContent = 'Popup blocked. Please allow popups for this page.';
        authStatus.className = 'kc-auth-status kc-auth-error';
      }
    } catch (e) {
      authStatus.textContent = 'Error starting auth: ' + e.message;
      authStatus.className = 'kc-auth-status kc-auth-error';
    } finally {
      btnSignin.disabled = false;
    }
  });

  btnSignout.addEventListener('click', () => {
    ga4State = null;
    stepConfig.style.display = 'none';
    stepAuth.style.display = '';
    progressEl.style.display = 'none';
    resultsEl.innerHTML = '';
    authStatus.textContent = '';
    authStatus.className = 'kc-auth-status';
  });

  async function loadProperties() {
    propertySelect.innerHTML = '<option value="">Loading\u2026</option>';
    try {
      const res = await fetch('/api/google-analytics/properties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: ga4State }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      propertySelect.innerHTML = '';
      if (!data.properties || data.properties.length === 0) {
        propertySelect.innerHTML = '<option value="">No properties found</option>';
      } else {
        data.properties.forEach(p => {
          const opt = document.createElement('option');
          opt.value = p.propertyId;
          opt.textContent = p.displayName + ' (' + p.accountName + ')';
          propertySelect.appendChild(opt);
        });
      }

      stepAuth.style.display = 'none';
      stepConfig.style.display = '';
    } catch (e) {
      authStatus.textContent = 'Failed to load properties: ' + e.message;
      authStatus.className = 'kc-auth-status kc-auth-error';
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const propertyId = propertySelect.value;
    const dateRange = document.getElementById('ga4-date-range').value;
    const compare = compareCheckbox.checked;
    if (!propertyId) return;

    resultsEl.innerHTML = '';
    progressEl.style.display = '';
    progressStatus.textContent = 'Pulling analytics data\u2026';
    form.querySelector('button[type=submit]').disabled = true;

    try {
      const res = await fetch('/api/google-analytics/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: ga4State, propertyId, dateRange, compare }),
      });
      const data = await res.json();
      progressEl.style.display = 'none';

      if (data.error) {
        resultsEl.innerHTML = '<p class="kc-error">Error: ' + escapeHtml(data.error) + '</p>';
        return;
      }

      renderGA4Dashboard(data);
    } catch (err) {
      progressEl.style.display = 'none';
      resultsEl.innerHTML = '<p class="kc-error">Request failed: ' + escapeHtml(err.message) + '</p>';
    } finally {
      form.querySelector('button[type=submit]').disabled = false;
    }
  });

  // ── Rendering ──

  function fmtNum(n) {
    if (n === undefined || n === null) return '0';
    return Math.round(n).toLocaleString();
  }

  function fmtPct(n) {
    if (n === undefined || n === null) return '0%';
    return (n * 100).toFixed(1) + '%';
  }

  function fmtDuration(seconds) {
    if (!seconds) return '0s';
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return m > 0 ? m + 'm ' + s + 's' : s + 's';
  }

  function pctChange(current, previous) {
    if (previous === 0 || !previous) {
      if (current === 0) return '0%';
      return 'New'; // no previous data to compare against
    }
    const change = ((current - previous) / previous) * 100;
    const sign = change >= 0 ? '+' : '';
    return sign + change.toFixed(1) + '%';
  }

  function changeClass(current, previous, invertColor) {
    if (!previous && previous !== 0) return '';
    const diff = current - previous;
    if (diff === 0) return 'ga4-change-neutral';
    const positive = invertColor ? diff < 0 : diff > 0;
    return positive ? 'ga4-change-up' : 'ga4-change-down';
  }

  function renderGA4Dashboard(data) {
    const s = data.scorecards;
    const ps = data.prevScorecards;
    const hasCompare = !!ps;

    const dateLabel = data.dateRange.startDate + ' \u2192 ' + data.dateRange.endDate;
    const prevLabel = data.previousPeriod
      ? data.previousPeriod.startDate + ' \u2192 ' + data.previousPeriod.endDate
      : '';

    let html = '';

    // ── Date range header ──
    html += '<div class="ga4-date-header">';
    html += '<span class="ga4-date-current">' + escapeHtml(dateLabel) + '</span>';
    if (hasCompare) {
      html += '<span class="ga4-date-vs">vs</span>';
      html += '<span class="ga4-date-prev">' + escapeHtml(prevLabel) + '</span>';
    }
    html += '</div>';

    // ── Scorecards ──
    html += '<div class="ga4-scorecards">';
    html += scorecard('Sessions', s.sessions, hasCompare ? ps.sessions : null);
    html += scorecard('Total Users', s.totalUsers, hasCompare ? ps.totalUsers : null);
    html += scorecard('New Users', s.newUsers, hasCompare ? ps.newUsers : null);
    html += scorecard('Organic Traffic', s.organicSessions, hasCompare ? ps.organicSessions : null);
    html += scorecard('Social Traffic', s.socialSessions, hasCompare ? ps.socialSessions : null);
    html += scorecard('AI Traffic', s.aiSessions, hasCompare ? ps.aiSessions : null, true);
    html += scorecard('Page Views', s.pageViews, hasCompare ? ps.pageViews : null);
    html += scorecard('Bounce Rate', s.bounceRate, hasCompare ? ps.bounceRate : null, false, true);
    html += scorecard('Avg. Duration', s.avgSessionDuration, hasCompare ? ps.avgSessionDuration : null, false, false, true);
    html += '</div>';

    // ── Sessions Over Time (line chart) ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Sessions Over Time</h3>';
    html += '<canvas id="ga4-chart-timeseries" width="800" height="280"></canvas>';
    html += '</div>';

    // ── Traffic Acquisition by Channel ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Traffic Acquisition by Channel</h3>';
    html += '<div class="ga4-two-col">';
    html += '<div class="ga4-col"><canvas id="ga4-chart-channels" width="400" height="300"></canvas></div>';
    html += '<div class="ga4-col">';
    html += renderChannelTable(data.channels, data.channelsPrev);
    html += '</div>';
    html += '</div></div>';

    // ── Device Breakdown ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Device Breakdown</h3>';
    html += '<div class="ga4-two-col">';
    html += '<div class="ga4-col"><canvas id="ga4-chart-devices" width="300" height="300"></canvas></div>';
    html += '<div class="ga4-col">' + renderSimpleTable(['Device', 'Sessions', 'Users'], data.devices.map(d => [d.device, fmtNum(d.sessions), fmtNum(d.users)])) + '</div>';
    html += '</div></div>';

    // ── Referral Traffic ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Referral Traffic Sources</h3>';
    html += '<div class="ga4-two-col">';
    html += '<div class="ga4-col"><canvas id="ga4-chart-referrals" width="400" height="300"></canvas></div>';
    html += '<div class="ga4-col">' + renderSimpleTable(['Source', 'Sessions', 'Users', 'Bounce Rate'], data.referrals.map(r => [r.source, fmtNum(r.sessions), fmtNum(r.users), fmtPct(r.bounceRate)])) + '</div>';
    html += '</div></div>';

    // ── City Breakdown ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Top Cities</h3>';
    html += '<div class="ga4-two-col">';
    html += '<div class="ga4-col"><canvas id="ga4-chart-cities" width="400" height="300"></canvas></div>';
    html += '<div class="ga4-col">' + renderSimpleTable(['City', 'Sessions', 'Users'], data.cities.map(c => [c.city, fmtNum(c.sessions), fmtNum(c.users)])) + '</div>';
    html += '</div></div>';

    // ── Top Landing Pages ──
    html += '<div class="ga4-chart-section">';
    html += '<h3 class="ga4-section-title">Top Landing Pages</h3>';
    html += renderSimpleTable(
      ['Page', 'Sessions', 'Users', 'Bounce Rate', 'Avg Duration'],
      data.landingPages.map(p => [
        '<span class="ga4-page-url" title="' + escapeHtml(p.page) + '">' + escapeHtml(p.page) + '</span>',
        fmtNum(p.sessions),
        fmtNum(p.users),
        fmtPct(p.bounceRate),
        fmtDuration(p.avgDuration),
      ]),
      true
    );
    html += '</div>';

    resultsEl.innerHTML = html;

    // ── Draw Charts ──
    drawTimeSeriesChart(data.timeSeries);
    drawBarChart('ga4-chart-channels', data.channels.map(c => c.channel), data.channels.map(c => c.sessions), 'Sessions');
    drawPieChart('ga4-chart-devices', data.devices.map(d => d.device), data.devices.map(d => d.sessions));
    drawBarChart('ga4-chart-referrals', data.referrals.slice(0, 10).map(r => r.source), data.referrals.slice(0, 10).map(r => r.sessions), 'Sessions');
    drawBarChart('ga4-chart-cities', data.cities.slice(0, 10).map(c => c.city), data.cities.slice(0, 10).map(c => c.sessions), 'Sessions');
  }

  function scorecard(label, value, prevValue, isAi, isPct, isDuration) {
    let displayVal;
    if (isPct) displayVal = fmtPct(value);
    else if (isDuration) displayVal = fmtDuration(value);
    else displayVal = fmtNum(value);

    let changeHtml = '';
    if (prevValue !== null && prevValue !== undefined) {
      const invertColor = isPct && label === 'Bounce Rate';
      const cls = changeClass(value, prevValue, invertColor);
      if (isPct) {
        const diff = ((value - prevValue) * 100).toFixed(1);
        changeHtml = '<span class="ga4-sc-change ' + cls + '">' + (diff >= 0 ? '+' : '') + diff + ' pp</span>';
      } else if (isDuration) {
        changeHtml = '<span class="ga4-sc-change ' + cls + '">' + pctChange(value, prevValue) + '</span>';
      } else {
        changeHtml = '<span class="ga4-sc-change ' + cls + '">' + pctChange(value, prevValue) + '</span>';
      }
    }

    const aiClass = isAi ? ' ga4-sc-ai' : '';
    return '<div class="ga4-scorecard' + aiClass + '">' +
      '<div class="ga4-sc-value">' + displayVal + '</div>' +
      changeHtml +
      '<div class="ga4-sc-label">' + escapeHtml(label) + '</div>' +
      '</div>';
  }

  function renderChannelTable(channels, channelsPrev) {
    let html = '<div class="table-wrap"><table class="audit-table ga4-table"><thead><tr>';
    html += '<th>Channel</th><th>Sessions</th><th>Users</th><th>Bounce Rate</th><th>Avg Duration</th>';
    if (channelsPrev) html += '<th>Prev Sessions</th><th>Change</th>';
    html += '</tr></thead><tbody>';

    for (const ch of channels) {
      html += '<tr>';
      html += '<td class="td-name">' + escapeHtml(ch.channel) + '</td>';
      html += '<td class="ca-num">' + fmtNum(ch.sessions) + '</td>';
      html += '<td class="ca-num">' + fmtNum(ch.users) + '</td>';
      html += '<td class="ca-num">' + fmtPct(ch.bounceRate) + '</td>';
      html += '<td class="ca-num">' + fmtDuration(ch.avgDuration) + '</td>';
      if (channelsPrev) {
        const prev = channelsPrev.find(p => p.channel === ch.channel);
        const prevSessions = prev ? prev.sessions : 0;
        const cls = changeClass(ch.sessions, prevSessions);
        html += '<td class="ca-num">' + fmtNum(prevSessions) + '</td>';
        html += '<td class="ca-num ' + cls + '">' + pctChange(ch.sessions, prevSessions) + '</td>';
      }
      html += '</tr>';
    }

    html += '</tbody></table></div>';
    return html;
  }

  function renderSimpleTable(headers, rows, rawHtml) {
    let html = '<div class="table-wrap"><table class="audit-table ga4-table"><thead><tr>';
    for (const h of headers) html += '<th>' + escapeHtml(h) + '</th>';
    html += '</tr></thead><tbody>';
    for (const row of rows) {
      html += '<tr>';
      for (let i = 0; i < row.length; i++) {
        const isFirst = i === 0;
        const cls = isFirst ? 'td-name' : 'ca-num';
        html += '<td class="' + cls + '">' + (rawHtml && isFirst ? row[i] : escapeHtml(String(row[i]))) + '</td>';
      }
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    return html;
  }

  // ── Chart Drawing (Canvas 2D) ──

  const CHART_COLORS = [
    '#e94560', '#0f3460', '#4caf50', '#ff9800', '#2196f3',
    '#9c27b0', '#00bcd4', '#795548', '#607d8b', '#f44336',
    '#3f51b5', '#009688', '#ff5722', '#cddc39', '#673ab7',
  ];

  function drawTimeSeriesChart(timeSeries) {
    const canvas = document.getElementById('ga4-chart-timeseries');
    if (!canvas || timeSeries.length === 0) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const pad = { top: 20, right: 20, bottom: 40, left: 60 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);

    const sessions = timeSeries.map(d => d.sessions);
    const maxVal = Math.max(...sessions, 1);

    // Grid lines
    ctx.strokeStyle = '#eee';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + plotH - (plotH * i / 4);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = '#999';
      ctx.font = '11px -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(fmtNum(Math.round(maxVal * i / 4)), pad.left - 8, y + 4);
    }

    // Area + line
    const stepX = plotW / Math.max(sessions.length - 1, 1);

    // Area fill
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top + plotH);
    sessions.forEach((v, i) => {
      const x = pad.left + i * stepX;
      const y = pad.top + plotH - (v / maxVal) * plotH;
      if (i === 0) ctx.lineTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(pad.left + (sessions.length - 1) * stepX, pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(233, 69, 96, 0.1)';
    ctx.fill();

    // Line
    ctx.beginPath();
    sessions.forEach((v, i) => {
      const x = pad.left + i * stepX;
      const y = pad.top + plotH - (v / maxVal) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#e94560';
    ctx.lineWidth = 2;
    ctx.stroke();

    // X-axis labels (show ~6 labels)
    ctx.fillStyle = '#999';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const labelInterval = Math.max(Math.floor(timeSeries.length / 6), 1);
    timeSeries.forEach((d, i) => {
      if (i % labelInterval === 0 || i === timeSeries.length - 1) {
        const x = pad.left + i * stepX;
        const dateStr = d.date;
        const label = dateStr.substring(4, 6) + '/' + dateStr.substring(6, 8);
        ctx.fillText(label, x, H - pad.bottom + 18);
      }
    });
  }

  function drawBarChart(canvasId, labels, values, metricLabel) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || labels.length === 0) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const pad = { top: 10, right: 10, bottom: 80, left: 50 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);

    const maxVal = Math.max(...values, 1);
    const barW = Math.min(plotW / labels.length * 0.7, 40);
    const gap = plotW / labels.length;

    // Grid
    ctx.strokeStyle = '#eee';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + plotH - (plotH * i / 4);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = '#999';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(fmtNum(Math.round(maxVal * i / 4)), pad.left - 6, y + 3);
    }

    // Bars
    labels.forEach((label, i) => {
      const x = pad.left + i * gap + (gap - barW) / 2;
      const barH = (values[i] / maxVal) * plotH;
      const y = pad.top + plotH - barH;

      ctx.fillStyle = CHART_COLORS[i % CHART_COLORS.length];
      ctx.beginPath();
      const r = Math.min(3, barW / 4);
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + barW - r, y);
      ctx.quadraticCurveTo(x + barW, y, x + barW, y + r);
      ctx.lineTo(x + barW, pad.top + plotH);
      ctx.lineTo(x, pad.top + plotH);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.fill();

      // Label
      ctx.fillStyle = '#555';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.save();
      ctx.translate(x + barW / 2, pad.top + plotH + 10);
      ctx.rotate(-Math.PI / 4);
      ctx.textAlign = 'right';
      const truncLabel = label.length > 16 ? label.substring(0, 15) + '\u2026' : label;
      ctx.fillText(truncLabel, 0, 0);
      ctx.restore();
    });
  }

  function drawPieChart(canvasId, labels, values) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || labels.length === 0) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    const total = values.reduce((a, b) => a + b, 0);
    if (total === 0) return;

    const cx = W / 2;
    const cy = H / 2;
    const radius = Math.min(W, H) / 2 - 40;

    let currentAngle = -Math.PI / 2;

    labels.forEach((label, i) => {
      const sliceAngle = (values[i] / total) * 2 * Math.PI;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, currentAngle, currentAngle + sliceAngle);
      ctx.closePath();
      ctx.fillStyle = CHART_COLORS[i % CHART_COLORS.length];
      ctx.fill();

      // Label
      const midAngle = currentAngle + sliceAngle / 2;
      const pct = Math.round((values[i] / total) * 100);
      if (pct >= 3) {
        const labelR = radius * 0.65;
        const lx = cx + Math.cos(midAngle) * labelR;
        const ly = cy + Math.sin(midAngle) * labelR;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label + ' ' + pct + '%', lx, ly);
      }

      currentAngle += sliceAngle;
    });
  }
})();

// =========================================================================
// Site Audit
// =========================================================================

(function () {
  const form        = document.getElementById('form-site-audit');
  const progressEl  = document.getElementById('sa-progress');
  const progressSt  = document.getElementById('sa-progress-status');
  const resultsEl   = document.getElementById('results-site-audit');

  let _auditData = null; // hold for export

  // ── Form submit ──────────────────────────────────────────────────────────
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const websiteUrl         = document.getElementById('sa-website-url').value.trim();
    const sitemapUrl         = document.getElementById('sa-sitemap-url').value.trim();
    const limit              = parseInt(document.getElementById('sa-limit').value) || 500;
    const thinContentThreshold = parseInt(document.getElementById('sa-thin-threshold').value) || 300;

    if (!websiteUrl || !sitemapUrl) return;

    resultsEl.innerHTML = '';
    progressEl.style.display = '';
    progressSt.textContent   = 'Fetching sitemap and crawling pages — this may take a minute…';
    form.querySelector('button[type=submit]').disabled = true;
    _auditData = null;

    try {
      const res = await fetch('/api/site-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteUrl, sitemapUrl, limit, thinContentThreshold }),
      });
      const data = await res.json();
      progressEl.style.display = 'none';

      if (!res.ok || data.error) {
        resultsEl.innerHTML = '<p class="kc-error">Error: ' + escapeHtml(data.error || 'Unknown error') + '</p>';
        return;
      }

      _auditData = data;
      renderSiteAuditResults(resultsEl, data);
    } catch (err) {
      progressEl.style.display = 'none';
      resultsEl.innerHTML = '<p class="kc-error">Request failed: ' + escapeHtml(err.message) + '</p>';
    } finally {
      form.querySelector('button[type=submit]').disabled = false;
    }
  });

  // ── Top-level renderer ───────────────────────────────────────────────────
  function renderSiteAuditResults(container, data) {
    const { summary, categories, pages } = data;

    let html = '';

    // Summary cards
    html += renderSummaryCards(summary);

    // Export bar
    html += '<div class="sa-export-bar">' +
      '<button class="sa-export-btn" id="sa-btn-export-summary">Export Summary CSV</button>' +
      '<button class="sa-export-btn sa-export-secondary" id="sa-btn-export-full">Export Full Report CSV</button>' +
      '</div>';

    // Issue category overview grid
    html += renderIssueCategoryGrid(summary.issueCount);

    // Category detail sections
    html += '<h3 class="sa-section-title">Issue Details</h3>';
    html += '<div class="sa-sections">';
    html += renderCategorySection('Title Issues', 'high',   categories.titleIssues,           renderTitleRows);
    html += renderCategorySection('Meta Description Issues', 'medium', categories.metaDescriptionIssues, renderTitleRows);
    html += renderCategorySection('H1 Issues', 'high',      categories.h1Issues,               renderTitleRows);
    html += renderCategorySection('4xx / Error Pages', 'high', categories.statusIssues.filter(s => s.statusCode >= 400 || s.statusCode === 0), renderStatusRows);
    // 3xx: use initialStatus (the real redirect code) for display, not finalStatus (destination 200)
    html += renderCategorySection('3xx Redirect Pages', 'medium', pages.filter(p => p.isRedirect && !p.isLoop && !p.isChain).map(p => ({ url: p.url, statusCode: p.initialStatus, redirectChain: p.redirectChain })), renderStatusRows);
    html += renderCategorySection('Redirect Chains', 'medium', categories.redirectIssues.filter(r => r.type === 'Chain'), renderRedirectRows);
    html += renderCategorySection('Redirect Loops', 'high',  categories.redirectIssues.filter(r => r.type === 'Loop'),  renderRedirectRows);
    html += renderCategorySection('Noindex Pages', 'high',   categories.indexabilityIssues.filter(i => i.type === 'Noindex'), renderIndexabilityRows);
    html += renderCategorySection('Blocked by robots.txt', 'medium', categories.indexabilityIssues.filter(i => i.type === 'Blocked by robots.txt'), renderIndexabilityRows);
    html += renderCategorySection('Broken Internal Links', 'high', categories.brokenInternalLinks, renderBrokenLinkRows);
    html += renderCategorySection('Canonical Issues', 'medium', categories.canonicalIssues, renderCanonicalRows);
    html += renderCategorySection('Thin Content Pages', 'medium', categories.thinContentPages, renderThinContentRows);
    html += renderCategorySection('URL Issues', 'low',       categories.urlIssues, renderUrlIssueRows);
    html += renderCategorySection('Non-Indexable URLs in Sitemap', 'medium', categories.sitemapIssues.nonIndexable, renderSitemapNonIndexableRows);
    html += renderCategorySection('Indexable URLs Missing from Sitemap', 'low', categories.sitemapIssues.missingIndexable, renderSitemapMissingRows);
    html += '</div>';

    // Full pages table
    html += renderFullPagesTable(pages);

    container.innerHTML = html;

    // Wire export buttons
    document.getElementById('sa-btn-export-summary').addEventListener('click', () => exportSiteAuditCSV(data, 'summary'));
    document.getElementById('sa-btn-export-full').addEventListener('click', () => exportSiteAuditCSV(data, 'full'));

    // Wire full table filter
    const filterInput  = document.getElementById('sa-filter-input');
    const filterSelect = document.getElementById('sa-filter-select');
    if (filterInput)  filterInput.addEventListener('input',  () => filterFullTable(pages));
    if (filterSelect) filterSelect.addEventListener('change', () => filterFullTable(pages));
  }

  // ── Summary cards ────────────────────────────────────────────────────────
  function renderSummaryCards(summary) {
    const okPages = summary.crawled - summary.failed;
    return '<div class="sa-summary-grid">' +
      summaryCard(summary.totalUrls, 'URLs in Sitemap', '') +
      summaryCard(summary.crawled, 'Pages Crawled', 'sa-card-ok') +
      summaryCard(summary.totalIssues, 'Total Issues Found', 'sa-summary-card sa-card-issues') +
      summaryCard(summary.failed, 'Crawl Errors', summary.failed > 0 ? 'sa-summary-card sa-card-issues' : '') +
      summaryCard(summary.crawlDuration + 's', 'Crawl Duration', '') +
      summaryCard(summary.issueCount.status4xx, '4xx Pages', summary.issueCount.status4xx > 0 ? 'sa-summary-card sa-card-issues' : '') +
    '</div>';

    function summaryCard(val, label, extraClass) {
      return '<div class="sa-summary-card ' + (extraClass || '') + '">' +
        '<div class="sa-card-value">' + escapeHtml(String(val)) + '</div>' +
        '<div class="sa-card-label">' + escapeHtml(label) + '</div>' +
        '</div>';
    }
  }

  // ── Issue category grid ──────────────────────────────────────────────────
  function renderIssueCategoryGrid(counts) {
    const items = [
      { key: 'title',               label: 'Title Issues',                        sev: 'high'   },
      { key: 'metaDescription',     label: 'Meta Description Issues',             sev: 'medium' },
      { key: 'h1',                  label: 'H1 Issues',                           sev: 'high'   },
      { key: 'status4xx',           label: '4xx Pages',                           sev: 'high'   },
      { key: 'status3xx',           label: '3xx Redirect Pages',                  sev: 'medium' },
      { key: 'redirectChain',       label: 'Redirect Chains',                     sev: 'medium' },
      { key: 'redirectLoop',        label: 'Redirect Loops',                      sev: 'high'   },
      { key: 'noindex',             label: 'Noindex Pages',                       sev: 'high'   },
      { key: 'blockedByRobots',     label: 'Blocked by robots.txt',               sev: 'medium' },
      { key: 'brokenInternalLinks', label: 'Broken Internal Links',               sev: 'high'   },
      { key: 'canonicalMissing',    label: 'Missing Canonicals',                  sev: 'medium' },
      { key: 'canonicalNonIndexable', label: 'Canonical → Non-Indexable',         sev: 'high'   },
      { key: 'thinContent',         label: 'Thin Content Pages',                  sev: 'medium' },
      { key: 'urlIssues',           label: 'URL Issues',                          sev: 'low'    },
      { key: 'sitemapNonIndexable', label: 'Non-Indexable in Sitemap',            sev: 'medium' },
      { key: 'sitemapMissing',      label: 'Indexable Missing from Sitemap',      sev: 'low'    },
    ];

    let html = '<div class="sa-issue-grid">';
    for (const item of items) {
      const count = counts[item.key] || 0;
      const noIssue = count === 0;
      html += '<div class="sa-issue-card sa-severity-' + item.sev + (noIssue ? ' sa-no-issues' : '') + '">' +
        '<div class="sa-issue-card-top">' +
          '<span class="sa-issue-card-name">' + escapeHtml(item.label) + '</span>' +
          '<span class="sa-severity-badge">' + item.sev.toUpperCase() + '</span>' +
        '</div>' +
        '<div class="sa-issue-count">' + count + '</div>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  // ── Collapsible category section ─────────────────────────────────────────
  function renderCategorySection(title, severity, items, rowRenderer) {
    if (!items || items.length === 0) return '';
    let html = '<details class="sa-category-section sa-severity-' + severity + '">' +
      '<summary>' +
        escapeHtml(title) +
        ' <span class="sa-cat-count">' + items.length + '</span>' +
        '<span class="sa-cat-arrow">&#9658;</span>' +
      '</summary>' +
      '<div class="sa-category-body">';
    html += rowRenderer(items);
    html += '</div></details>';
    return html;
  }

  // ── Row renderers per category ───────────────────────────────────────────
  function renderTitleRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Issue</th><th>Value</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge sa-issue-badge-' + item.issue.toLowerCase() + '">' + escapeHtml(item.issue) + '</span></td>' +
        '<td>' + escapeHtml(item.value || '—') + '</td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderStatusRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Status</th><th>Final URL</th></tr></thead><tbody>';
    for (const item of items) {
      const statusClass = item.statusCode >= 400 ? 'sa-status-4xx' : 'sa-status-3xx';
      const chain = item.redirectChain || [];
      const finalUrl = chain.length > 1 ? chain[chain.length - 1] : '—';
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="' + statusClass + '">' + escapeHtml(String(item.statusCode)) + '</span></td>' +
        '<td class="sa-url-cell">' + escapeHtml(finalUrl) + '</td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderRedirectRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Type</th><th>Redirect Chain</th></tr></thead><tbody>';
    for (const item of items) {
      const badge = item.type === 'Loop' ? 'sa-issue-badge-loop' : 'sa-issue-badge-chain';
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge ' + badge + '">' + escapeHtml(item.type) + '</span></td>' +
        '<td class="sa-url-cell" style="font-size:11px;">' + (item.chain || []).map(u => escapeHtml(u)).join(' → ') + '</td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderIndexabilityRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Reason</th></tr></thead><tbody>';
    for (const item of items) {
      const badge = item.type === 'Noindex' ? 'sa-issue-badge-noindex' : 'sa-issue-badge-blocked';
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge ' + badge + '">' + escapeHtml(item.type) + '</span></td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderBrokenLinkRows(items) {
    let html = '<table><thead><tr><th>Source Page</th><th>Broken URL</th><th>Status</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.page) + '</td>' +
        '<td class="sa-url-cell">' + escapeHtml(item.brokenUrl) + '</td>' +
        '<td><span class="sa-status-4xx">' + escapeHtml(String(item.statusCode)) + '</span></td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderCanonicalRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Issue</th><th>Canonical Href</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge sa-issue-badge-missing">' + escapeHtml(item.issue) + '</span></td>' +
        '<td class="sa-url-cell">' + escapeHtml(item.canonicalHref || '—') + '</td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderThinContentRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Word Count</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge sa-issue-badge-thin">' + item.wordCount + ' words</span></td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderUrlIssueRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Issues</th></tr></thead><tbody>';
    for (const item of items) {
      const badges = (item.issues || []).map(i => '<span class="sa-issue-badge sa-issue-badge-url">' + escapeHtml(i) + '</span>').join(' ');
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td>' + badges + '</td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderSitemapNonIndexableRows(items) {
    let html = '<table><thead><tr><th>URL</th><th>Reason</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr>' +
        '<td class="sa-url-cell">' + escapeHtml(item.url) + '</td>' +
        '<td><span class="sa-issue-badge sa-issue-badge-noindex">' + escapeHtml(item.reason) + '</span></td>' +
        '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function renderSitemapMissingRows(items) {
    let html = '<table><thead><tr><th>URL</th></tr></thead><tbody>';
    for (const item of items) {
      html += '<tr><td class="sa-url-cell">' + escapeHtml(item.url) + '</td></tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  // ── Full pages table ─────────────────────────────────────────────────────
  function renderFullPagesTable(pages) {
    let html = '<div class="sa-full-table-section">' +
      '<div class="sa-full-table-header">' +
        '<h3>All Pages (' + pages.length + ')</h3>' +
        '<div class="sa-table-filter">' +
          '<input type="text" id="sa-filter-input" class="sa-filter-input" placeholder="Filter by URL…">' +
          '<select id="sa-filter-select" class="sa-filter-select">' +
            '<option value="">All pages</option>' +
            '<option value="issues">Has issues</option>' +
            '<option value="4xx">4xx errors</option>' +
            '<option value="noindex">Noindex</option>' +
            '<option value="thin">Thin content</option>' +
            '<option value="redirect">Redirects</option>' +
          '</select>' +
        '</div>' +
      '</div>' +
      '<div class="sa-full-table-wrap">' +
        '<table class="sa-full-table" id="sa-full-table">' +
          '<thead><tr>' +
            '<th>URL</th>' +
            '<th>Status</th>' +
            '<th>Title</th>' +
            '<th>Meta Desc</th>' +
            '<th>H1</th>' +
            '<th>Noindex</th>' +
            '<th>Canonical</th>' +
            '<th>Words</th>' +
            '<th>Redirect</th>' +
            '<th>URL Issues</th>' +
          '</tr></thead>' +
          '<tbody id="sa-full-table-body">' +
          buildFullTableRows(pages) +
          '</tbody>' +
        '</table>' +
      '</div>' +
    '</div>';
    return html;
  }

  function buildFullTableRows(pages) {
    let rows = '';
    for (const p of pages) {
      // Display initialStatus (what the original URL actually returned: 200, 301, 404 etc.)
      const displayStatus = p.initialStatus || p.status || 0;
      const statusClass = displayStatus >= 400 || displayStatus === 0 ? 'sa-status-4xx'
                        : displayStatus >= 300 ? 'sa-status-3xx'
                        : 'sa-status-ok';

      // Only show on-page fields for non-redirect 200 pages
      const isAuditable = p.status === 200 && !p.isRedirect && !p.isLoop;

      const noindexCell = isAuditable
        ? (p.isNoindex ? '<span class="sa-check-fail">&#10007;</span>' : '<span class="sa-check-ok">&#10003;</span>')
        : '<span class="sa-check-warn">—</span>';
      const canonCell = isAuditable
        ? (p.canonicalHref ? '<span class="sa-check-ok">&#10003;</span>' : '<span class="sa-check-warn">&#8212;</span>')
        : '<span class="sa-check-warn">—</span>';

      const redirectCell = p.isLoop ? '<span class="sa-check-fail">Loop</span>' :
                           p.isChain ? '<span class="sa-check-warn">Chain</span>' :
                           p.isRedirect ? '<span class="sa-check-warn">' + displayStatus + '</span>' : '—';

      const urlIssues = p.urlIssues && p.urlIssues.length > 0
        ? '<span class="sa-check-warn">' + p.urlIssues.length + '</span>'
        : '—';

      // On-page fields: only show for auditable pages, show "N/A" for redirects/errors
      const titleDisplay = !isAuditable ? '<span class="sa-check-warn">N/A</span>'
        : p.title ? (p.title.length > 40 ? p.title.substring(0, 38) + '…' : p.title)
        : '<span class="sa-check-fail">Missing</span>';
      const metaDisplay = !isAuditable ? '<span class="sa-check-warn">N/A</span>'
        : p.metaDescription ? '&#10003;'
        : '<span class="sa-check-fail">Missing</span>';
      const h1Display = !isAuditable ? '<span class="sa-check-warn">N/A</span>'
        : p.h1 ? '&#10003;'
        : '<span class="sa-check-fail">Missing</span>';

      rows += '<tr>' +
        '<td class="sa-url-cell" title="' + escapeHtml(p.url) + '">' + escapeHtml(p.url.replace(/^https?:\/\/[^/]+/, '').substring(0, 50) || '/') + '</td>' +
        '<td><span class="' + statusClass + '">' + (displayStatus || 'ERR') + '</span></td>' +
        '<td>' + titleDisplay + '</td>' +
        '<td>' + metaDisplay + '</td>' +
        '<td>' + h1Display + '</td>' +
        '<td>' + noindexCell + '</td>' +
        '<td>' + canonCell + '</td>' +
        '<td>' + (isAuditable ? (p.wordCount || 0) : '—') + '</td>' +
        '<td>' + redirectCell + '</td>' +
        '<td>' + urlIssues + '</td>' +
        '</tr>';
    }
    return rows;
  }

  // ── Filter full table ────────────────────────────────────────────────────
  function filterFullTable(pages) {
    const filterText   = (document.getElementById('sa-filter-input').value || '').toLowerCase();
    const filterSelect = (document.getElementById('sa-filter-select').value || '');

    let filtered = pages;

    if (filterText) {
      filtered = filtered.filter(p => p.url.toLowerCase().includes(filterText));
    }

    if (filterSelect === 'issues') {
      filtered = filtered.filter(p => {
        const isAuditable = p.status === 200 && !p.isRedirect && !p.isLoop;
        const hasOnPageIssue = isAuditable && (!p.title || !p.metaDescription || !p.h1 || p.isNoindex || p.isThinContent);
        const hasRedirectIssue = p.isLoop || p.isChain;
        const hasStatusIssue = (p.initialStatus >= 400 || p.initialStatus === 0);
        const hasUrlIssue = p.urlIssues && p.urlIssues.length > 0;
        return hasOnPageIssue || hasRedirectIssue || hasStatusIssue || hasUrlIssue;
      });
    } else if (filterSelect === '4xx') {
      filtered = filtered.filter(p => (p.initialStatus >= 400 || p.initialStatus === 0));
    } else if (filterSelect === 'noindex') {
      filtered = filtered.filter(p => p.isNoindex);
    } else if (filterSelect === 'thin') {
      filtered = filtered.filter(p => p.isThinContent);
    } else if (filterSelect === 'redirect') {
      filtered = filtered.filter(p => p.isRedirect);
    }

    const tbody = document.getElementById('sa-full-table-body');
    if (tbody) tbody.innerHTML = buildFullTableRows(filtered);
  }

  // ── CSV Export ───────────────────────────────────────────────────────────
  function exportSiteAuditCSV(data, mode) {
    let csvContent, filename;

    if (mode === 'summary') {
      const rows = [
        ['Category', 'Severity', 'Issue Count'],
        ['Title Issues', 'High', data.summary.issueCount.title],
        ['Meta Description Issues', 'Medium', data.summary.issueCount.metaDescription],
        ['H1 Issues', 'High', data.summary.issueCount.h1],
        ['4xx Pages', 'High', data.summary.issueCount.status4xx],
        ['3xx Redirect Pages', 'Medium', data.summary.issueCount.status3xx],
        ['Redirect Chains', 'Medium', data.summary.issueCount.redirectChain],
        ['Redirect Loops', 'High', data.summary.issueCount.redirectLoop],
        ['Noindex Pages', 'High', data.summary.issueCount.noindex],
        ['Blocked by robots.txt', 'Medium', data.summary.issueCount.blockedByRobots],
        ['Broken Internal Links', 'High', data.summary.issueCount.brokenInternalLinks],
        ['Missing Canonical', 'Medium', data.summary.issueCount.canonicalMissing],
        ['Canonical to Non-Indexable', 'High', data.summary.issueCount.canonicalNonIndexable],
        ['Thin Content Pages', 'Medium', data.summary.issueCount.thinContent],
        ['URL Issues', 'Low', data.summary.issueCount.urlIssues],
        ['Non-Indexable URLs in Sitemap', 'Medium', data.summary.issueCount.sitemapNonIndexable],
        ['Indexable URLs Missing from Sitemap', 'Low', data.summary.issueCount.sitemapMissing],
        [],
        ['Total URLs', '', data.summary.totalUrls],
        ['Crawled', '', data.summary.crawled],
        ['Total Issues', '', data.summary.totalIssues],
        ['Crawl Duration (s)', '', data.summary.crawlDuration],
      ];
      csvContent = rows.map(r => r.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(',')).join('\n');
      filename = 'site-audit-summary.csv';
    } else {
      const headers = ['URL', 'Status', 'Title', 'Title Issue', 'Meta Description', 'Meta Desc Issue', 'H1', 'H1 Issue', 'Noindex', 'Blocked by Robots', 'Canonical', 'Word Count', 'Thin Content', 'Is Redirect', 'Redirect Chain', 'Is Loop', 'URL Issues'];
      const rows = data.pages.map(p => [
        p.url,
        p.status,
        p.title || '',
        p.titleIssue || '',
        p.metaDescription || '',
        p.metaDescIssue || '',
        p.h1 || '',
        p.h1Issue || '',
        p.isNoindex ? 'Yes' : 'No',
        p.isBlockedByRobots ? 'Yes' : 'No',
        p.canonicalHref || '',
        p.wordCount || 0,
        p.isThinContent ? 'Yes' : 'No',
        p.isRedirect ? 'Yes' : 'No',
        (p.redirectChain || []).join(' → '),
        p.isLoop ? 'Yes' : 'No',
        (p.urlIssues || []).join('; '),
      ]);

      csvContent = [headers, ...rows]
        .map(r => r.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(','))
        .join('\n');
      filename = 'site-audit-full.csv';
    }

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
})();

// =============================================================================
// SF Site Audit (Screaming Frog powered)
// =============================================================================
(function sfSiteAudit() {
  const form        = document.getElementById('form-sf-site-audit');
  const progressEl  = document.getElementById('sf-progress');
  const resultsArea = document.getElementById('sf-results-area');
  const statsRow    = document.getElementById('sf-stats-row');
  const issuesList  = document.getElementById('sf-issues-list');
  const selCount    = document.getElementById('sf-selected-count');
  const btnNotion   = document.getElementById('sf-btn-notion');
  const btnSlack    = document.getElementById('sf-btn-slack');

  // Notion modal
  const notionModal   = document.getElementById('sf-notion-modal');
  const notionCancel  = document.getElementById('sf-notion-cancel');
  const notionSubmit  = document.getElementById('sf-notion-submit');
  const notionStatus  = document.getElementById('sf-notion-status');

  // Slack modal
  const slackModal   = document.getElementById('sf-slack-modal');
  const slackCancel  = document.getElementById('sf-slack-cancel');
  const slackSubmit  = document.getElementById('sf-slack-submit');
  const slackStatus  = document.getElementById('sf-slack-status');
  const slackDest    = document.getElementById('sf-slack-destination');
  const slackFmt     = document.getElementById('sf-slack-format');

  let lastResults    = null;
  let selectedIssues = new Set();

  // ── Helpers ────────────────────────────────────────────────────────────────

  const ISSUE_LABELS = {
    '4xx_pages':                '4xx Pages (Client Errors)',
    'broken_links':             'Broken Internal Links',
    'redirection_loops':        'Redirection Loops',
    'redirection_links':        'Redirection Links',
    'redirect_chains':          'Redirect Chains',
    'missing_meta_titles':      'Missing Meta Titles',
    'duplicate_meta_titles':    'Duplicate Meta Titles',
    'multiple_meta_titles':     'Multiple Meta Titles',
    'missing_meta_description': 'Missing Meta Descriptions',
    'duplicate_meta_description':'Duplicate Meta Descriptions',
    'multiple_meta_description':'Multiple Meta Descriptions',
    'missing_h1':               'Missing H1 Tags',
    'duplicate_h1':             'Duplicate H1 Tags',
    'multiple_h1':              'Multiple H1 Tags',
    'sitemap_unavailable':      'Sitemap Unavailable',
    'non_indexable_in_sitemap': 'Non-Indexable URLs in Sitemap',
    'indexable_not_in_sitemap': 'Indexable URLs Missing from Sitemap',
    'noindex_pages':            'Noindex Pages',
    'missing_canonicals':       'Missing Canonical Tags',
    'missing_image_alt':        'Missing Image Alt Texts',
    'low_content_pages':        'Low Content Pages',
  };

  const CATEGORIES = [
    {
      key: 'response_code_issues',
      label: 'Response Code Issues',
      icon: '⚠️',
      issues: ['4xx_pages', 'broken_links', 'redirection_loops', 'redirection_links', 'redirect_chains'],
    },
    {
      key: 'meta_heading_issues',
      label: 'Meta Tag & Heading Issues',
      icon: '📝',
      issues: [
        'missing_meta_titles', 'duplicate_meta_titles', 'multiple_meta_titles',
        'missing_meta_description', 'duplicate_meta_description', 'multiple_meta_description',
        'missing_h1', 'duplicate_h1', 'multiple_h1',
      ],
    },
    {
      key: 'crawling_issues',
      label: 'Crawlability & Indexation',
      icon: '🔍',
      issues: ['sitemap_unavailable', 'non_indexable_in_sitemap', 'indexable_not_in_sitemap', 'noindex_pages', 'missing_canonicals'],
    },
    {
      key: 'image_issues',
      label: 'Image Issues',
      icon: '🖼️',
      issues: ['missing_image_alt'],
    },
    {
      key: 'content_issues',
      label: 'Content Issues',
      icon: '📄',
      issues: ['low_content_pages'],
    },
  ];

  function getUrlsForIssue(issueKey, issues) {
    const val = issues[issueKey];
    if (!val || !val.length) return [];
    // Flatten different formats into string URLs
    if (typeof val[0] === 'string') return val;
    if (val[0].url) return val.map(r => r.url);
    if (val[0].destination) return val.map(r => `${r.source} → ${r.destination}`);
    return val.map(r => JSON.stringify(r));
  }

  function updateSelectionUI() {
    const n = selectedIssues.size;
    if (n > 0) {
      selCount.textContent = `${n} issue${n > 1 ? 's' : ''} selected`;
      selCount.style.display = '';
      btnNotion.style.display = '';
      btnSlack.style.display  = '';
    } else {
      selCount.style.display  = 'none';
      btnNotion.style.display = 'none';
      btnSlack.style.display  = 'none';
    }
  }

  // ── Render results ─────────────────────────────────────────────────────────

  function renderResults(data) {
    const r = data.results;
    const counts   = r.counts || {};
    const issues   = r.issues || {};
    const totalIss = r.total_issues || 0;

    // Stats
    statsRow.innerHTML = `
      <div class="sf-stat-card">
        <div class="sf-stat-value">${totalIss}</div>
        <div class="sf-stat-label">Total Issues</div>
      </div>
      <div class="sf-stat-card">
        <div class="sf-stat-value">${r.crawled_count || 0}</div>
        <div class="sf-stat-label">Pages Crawled</div>
      </div>
      <div class="sf-stat-card" ${r.sitemap_error ? `title="${escapeHtml(r.sitemap_error)}"` : ''}>
        <div class="sf-stat-value">${r.sitemap_error ? '⚠️' : r.sitemap_url ? '✓' : '—'}</div>
        <div class="sf-stat-label">Sitemap</div>
      </div>
    `;

    // Issues by category
    issuesList.innerHTML = '';
    selectedIssues.clear();
    updateSelectionUI();

    CATEGORIES.forEach(cat => {
      const catTotal = cat.issues.reduce((s, k) => s + (counts[k] || 0), 0);

      const catDiv = document.createElement('div');
      catDiv.className = 'sf-category';

      const header = document.createElement('div');
      header.className = 'sf-category-header';
      header.innerHTML = `
        <span class="sf-cat-title">
          <span class="sf-cat-icon">${cat.icon}</span>
          ${cat.label}
        </span>
        <span style="display:flex;align-items:center;gap:8px;">
          <span class="sf-cat-total ${catTotal === 0 ? 'zero' : ''}">${catTotal}</span>
          <span class="sf-cat-arrow">▶</span>
        </span>
      `;

      const listDiv = document.createElement('div');
      listDiv.className = 'sf-issue-list';

      cat.issues.forEach(issueKey => {
        const count = counts[issueKey] || 0;
        const urls  = getUrlsForIssue(issueKey, issues);
        const label = ISSUE_LABELS[issueKey] || issueKey;

        const row = document.createElement('div');
        row.className = 'sf-issue-row';
        row.dataset.key = issueKey;
        row.innerHTML = `
          <input type="checkbox" data-key="${issueKey}">
          <span class="sf-issue-name">${label}</span>
          <span class="sf-issue-count ${count > 0 ? 'has-issues' : ''}">${count}</span>
          ${count > 0 ? '<span class="sf-issue-toggle">▶</span>' : '<span></span>'}
        `;

        // Checkbox toggle
        const cb = row.querySelector('input[type=checkbox]');
        cb.addEventListener('change', (e) => {
          e.stopPropagation();
          if (cb.checked) {
            selectedIssues.add(issueKey);
            row.classList.add('selected');
          } else {
            selectedIssues.delete(issueKey);
            row.classList.remove('selected');
          }
          updateSelectionUI();
        });

        // URL dropdown toggle (only if there are URLs)
        if (count > 0) {
          const urlDiv = document.createElement('div');
          urlDiv.className = 'sf-url-list';
          urls.slice(0, 100).forEach(u => {
            const item = document.createElement('div');
            item.className = 'sf-url-item';
            item.textContent = u;
            urlDiv.appendChild(item);
          });
          if (urls.length > 100) {
            const more = document.createElement('div');
            more.className = 'sf-url-item';
            more.style.fontStyle = 'italic';
            more.textContent = `… and ${urls.length - 100} more`;
            urlDiv.appendChild(more);
          }

          row.addEventListener('click', (e) => {
            if (e.target.type === 'checkbox') return;
            const open = urlDiv.classList.toggle('open');
            row.classList.toggle('urls-open', open);
          });

          // Insert url list after the row
          const wrapper = document.createDocumentFragment();
          wrapper.appendChild(row);
          wrapper.appendChild(urlDiv);
          listDiv.appendChild(wrapper);
        } else {
          listDiv.appendChild(row);
        }
      });

      // Toggle category open/close
      header.addEventListener('click', () => {
        const open = listDiv.classList.toggle('open');
        header.classList.toggle('open', open);
      });

      catDiv.appendChild(header);
      catDiv.appendChild(listDiv);
      issuesList.appendChild(catDiv);
    });

    resultsArea.style.display = '';
    showEnrichSection(); // reveal enrichment panel with collected URLs
  }

  // ── Form submit ────────────────────────────────────────────────────────────

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const websiteUrl = document.getElementById('sf-website-url').value.trim();
    const sitemapUrl = document.getElementById('sf-sitemap-url').value.trim();

    progressEl.style.display  = '';
    resultsArea.style.display  = 'none';
    form.querySelector('button[type=submit]').disabled = true;

    try {
      const res = await fetch('/api/sf-site-audit/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ website_url: websiteUrl, sitemap_url: sitemapUrl || null }),
      });
      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || data.message || 'Audit failed');
      }

      lastResults = data;
      renderResults(data);
    } catch (err) {
      document.getElementById('results-sf-site-audit').innerHTML =
        `<div class="error-msg">❌ ${err.message}</div>`;
    } finally {
      progressEl.style.display = 'none';
      form.querySelector('button[type=submit]').disabled = false;
    }
  });

  // ── Notion Modal ───────────────────────────────────────────────────────────

  btnNotion.addEventListener('click', () => {
    notionStatus.textContent = '';
    notionStatus.className   = 'sf-modal-status';
    notionModal.style.display = 'flex';
  });
  notionCancel.addEventListener('click',  () => { notionModal.style.display = 'none'; });
  notionModal.addEventListener('click', (e) => { if (e.target === notionModal) notionModal.style.display = 'none'; });

  notionSubmit.addEventListener('click', async () => {
    if (!selectedIssues.size) {
      notionStatus.textContent = 'No issues selected.';
      notionStatus.className   = 'sf-modal-status error';
      return;
    }
    notionSubmit.disabled    = true;
    notionStatus.textContent = 'Creating tasks…';
    notionStatus.className   = 'sf-modal-status';

    try {
      const res = await fetch('/api/sf-site-audit/generate-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selected_issues: [...selectedIssues],
          assignee: document.getElementById('sf-notion-assignee').value.trim(),
          due_date: document.getElementById('sf-notion-due').value || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || data.message || 'Task creation failed');

      notionStatus.textContent = `✓ Created ${data.total || 0} task${data.total !== 1 ? 's' : ''} in Notion`;
      notionStatus.className   = 'sf-modal-status success';
    } catch (err) {
      notionStatus.textContent = `❌ ${err.message}`;
      notionStatus.className   = 'sf-modal-status error';
    } finally {
      notionSubmit.disabled = false;
    }
  });

  // ── Slack Modal ────────────────────────────────────────────────────────────

  btnSlack.addEventListener('click', async () => {
    slackStatus.textContent  = '';
    slackStatus.className    = 'sf-modal-status';
    slackModal.style.display = 'flex';

    // Load destinations
    slackDest.innerHTML = '<option value="">Loading…</option>';
    try {
      const res  = await fetch('/api/sf-site-audit/slack/destinations');
      const data = await res.json();
      if (data.error) throw new Error(data.message);

      const all = [...(data.channels || []), ...(data.users || [])];
      slackDest.innerHTML = all.map(d =>
        `<option value="${d.id}">${d.name}</option>`
      ).join('');
    } catch (err) {
      slackDest.innerHTML = `<option value="">Error: ${err.message}</option>`;
    }
  });
  slackCancel.addEventListener('click',  () => { slackModal.style.display = 'none'; });
  slackModal.addEventListener('click',  (e) => { if (e.target === slackModal) slackModal.style.display = 'none'; });

  slackSubmit.addEventListener('click', async () => {
    const channelId = slackDest.value;
    if (!channelId) {
      slackStatus.textContent = 'Please select a channel or user.';
      slackStatus.className   = 'sf-modal-status error';
      return;
    }
    slackSubmit.disabled    = true;
    slackStatus.textContent = 'Sending…';
    slackStatus.className   = 'sf-modal-status';

    try {
      const res = await fetch('/api/sf-site-audit/slack/send-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_id: channelId, format_type: slackFmt.value }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || data.message || 'Send failed');

      slackStatus.textContent = '✓ Report sent successfully!';
      slackStatus.className   = 'sf-modal-status success';
    } catch (err) {
      slackStatus.textContent = `❌ ${err.message}`;
      slackStatus.className   = 'sf-modal-status error';
    } finally {
      slackSubmit.disabled = false;
    }
  });

  // ══════════════════════════════════════════════════════════════════════════
  // ENRICHMENT — GSC + GA4 + Ahrefs per URL
  // ══════════════════════════════════════════════════════════════════════════

  // DOM refs
  const enrichSection     = document.getElementById('sf-enrich-section');
  const enrichProps       = document.getElementById('sf-enrich-props');
  const enrichGscSite     = document.getElementById('sf-enrich-gsc-site');
  const enrichGa4Prop     = document.getElementById('sf-enrich-ga4-prop');
  const enrichFetchBtn    = document.getElementById('sf-enrich-fetch-btn');
  const enrichProgress    = document.getElementById('sf-enrich-progress');
  const enrichMsg         = document.getElementById('sf-enrich-msg');
  const enrichTableWrap   = document.getElementById('sf-enrich-table-wrap');
  const enrichAhrBadge    = document.getElementById('sf-enrich-ahrefs-badge');
  const enrichPropsStatus = document.getElementById('sf-enrich-props-status');

  // Enrichment state
  let auditUrls = [];     // collected unique URLs from last audit

  // ── Collect unique full URLs from audit results ───────────────────────────
  function collectAuditUrls(data) {
    const r = data.results;
    const issues = r.issues || {};
    const seen   = new Set();
    const out    = [];

    Object.keys(issues).forEach(key => {
      const val = issues[key];
      if (!Array.isArray(val) || !val.length) return;
      val.forEach(item => {
        let url = '';
        if (typeof item === 'string')     url = item;
        else if (item && item.url)        url = item.url;
        if (url.startsWith('http') && !seen.has(url)) {
          seen.add(url);
          out.push(url);
        }
      });
    });
    return out;
  }

  // ── Show enrichment section and auto-load properties ─────────────────────
  function showEnrichSection() {
    if (!lastResults) return;
    auditUrls = collectAuditUrls(lastResults);
    if (auditUrls.length === 0) return;
    enrichSection.style.display = '';
    enrichTableWrap.innerHTML   = '';
    // Check if Ahrefs data is already injected for this site
    const siteUrl = document.getElementById('sf-website-url').value.trim();
    if (siteUrl) {
      fetch(`/api/sf-site-audit/ahrefs-check/${encodeURIComponent(siteUrl)}`)
        .then(r => r.json())
        .then(d => {
          if (d.hasData && enrichAhrBadge) enrichAhrBadge.style.display = '';
        })
        .catch(() => {});
    }
    loadProperties();
  }

  // ── Auto-load properties from service account (no sign-in needed) ────────
  async function loadProperties() {
    if (enrichPropsStatus) enrichPropsStatus.textContent = '⏳ Loading properties…';
    enrichProps.style.display = 'none';
    try {
      const r    = await fetch('/api/sf-site-audit/properties');
      const data = await r.json();
      if (data.error) throw new Error(data.error);

      const websiteUrl = document.getElementById('sf-website-url').value.trim();
      const domain     = websiteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();

      // ── GSC: best-match by domain, fallback to first ──────────────────────
      const gscSites = data.gscSites || [];
      let bestGsc = gscSites.findIndex(s => domain && s.url.toLowerCase().includes(domain));
      if (bestGsc === -1 && gscSites.length > 0) bestGsc = 0;

      enrichGscSite.innerHTML = '<option value="">Select site…</option>' +
        gscSites.map((s, i) =>
          `<option value="${s.url}"${i === bestGsc ? ' selected' : ''}>${s.url}</option>`
        ).join('');

      // ── GA4: best-match by display name / domain stem, fallback to first ──
      const ga4Props = data.ga4Properties || [];
      const stem     = domain.split('.')[0];
      let bestGa4 = ga4Props.findIndex(p =>
        stem && (
          p.displayName.toLowerCase().includes(stem) ||
          stem.includes(p.displayName.toLowerCase().replace(/\s+/g, ''))
        )
      );
      if (bestGa4 === -1 && ga4Props.length > 0) bestGa4 = 0;

      enrichGa4Prop.innerHTML = '<option value="">Select property…</option>' +
        ga4Props.map((p, i) =>
          `<option value="${p.propertyId}"${i === bestGa4 ? ' selected' : ''}>${p.displayName} (${p.accountName})</option>`
        ).join('');

      if (enrichPropsStatus) enrichPropsStatus.textContent = '';
      enrichProps.style.display = '';
    } catch (err) {
      if (enrichPropsStatus) enrichPropsStatus.textContent = `⚠️ ${err.message}`;
    }
  }

  // ── Fetch enrichment data ─────────────────────────────────────────────────
  enrichFetchBtn.addEventListener('click', async () => {
    const gscSiteUrl    = enrichGscSite.value;
    const ga4PropertyId = enrichGa4Prop.value;

    if (!gscSiteUrl)    { alert('Please select a Search Console site.'); return; }
    if (!ga4PropertyId) { alert('Please select a GA4 property.'); return; }
    if (auditUrls.length === 0) { alert('No URLs found in the audit results.'); return; }

    enrichFetchBtn.disabled      = true;
    enrichProgress.style.display = '';
    enrichMsg.textContent        = `⏳ Fetching data for ${auditUrls.length} URL${auditUrls.length > 1 ? 's' : ''}…`;
    enrichTableWrap.innerHTML    = '';

    try {
      const res  = await fetch('/api/sf-site-audit/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gscSiteUrl,
          ga4PropertyId,
          urls: auditUrls,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Enrichment failed');

      renderEnrichTable(data);
    } catch (err) {
      enrichTableWrap.innerHTML = `<div class="error-msg">❌ ${err.message}</div>`;
    } finally {
      enrichFetchBtn.disabled      = false;
      enrichProgress.style.display = 'none';
    }
  });

  // ── Render enrichment table ───────────────────────────────────────────────
  function renderEnrichTable(data) {
    const rows       = data.enriched || [];
    const dateRange  = data.dateRange || {};
    const hasAhrefs  = data.hasAhrefs;

    const fmtN = n => (n === null || n === undefined || n === 0)
      ? '<span class="sf-enrich-zero">—</span>'
      : `<span class="sf-enrich-num">${Math.round(n).toLocaleString()}</span>`;

    const fmtDec = n => (n === null || n === undefined || n === 0)
      ? '<span class="sf-enrich-zero">—</span>'
      : `<span class="sf-enrich-num">${n.toFixed(1)}</span>`;

    const fmtDur = secs => {
      if (!secs) return '<span class="sf-enrich-zero">—</span>';
      const m = Math.floor(secs / 60);
      const s = Math.round(secs % 60);
      return `<span class="sf-enrich-num">${m}m ${s}s</span>`;
    };

    const fmtIndex = state => {
      if (!state) return '<span class="sf-badge sf-badge-unknown">—</span>';
      const s = state.toUpperCase();
      if (s === 'INDEXED')         return '<span class="sf-badge sf-badge-indexed">Indexed</span>';
      if (s === 'NOT_INDEXED')     return '<span class="sf-badge sf-badge-not-indexed">Not Indexed</span>';
      if (s === 'SUBMITTED_AND_INDEXED') return '<span class="sf-badge sf-badge-indexed">Indexed</span>';
      if (s === 'CRAWLED_CURRENTLY_NOT_INDEXED')
                                   return '<span class="sf-badge sf-badge-not-indexed">Not Indexed</span>';
      if (s === 'DISCOVERED_CURRENTLY_NOT_INDEXED')
                                   return '<span class="sf-badge sf-badge-not-indexed">Discovered</span>';
      if (s === 'PAGE_WITH_REDIRECT') return '<span class="sf-badge sf-badge-noindex">Redirect</span>';
      if (s.includes('NOINDEX') || s === 'EXCLUDED_BY_NOINDEX_TAG')
                                   return '<span class="sf-badge sf-badge-noindex">Noindex</span>';
      if (s === 'UNKNOWN')         return '<span class="sf-badge sf-badge-unknown">Unknown</span>';
      return `<span class="sf-badge sf-badge-unknown">${state}</span>`;
    };

    const fmtUrl = url => {
      try {
        const u = new URL(url);
        const display = (u.pathname === '/' ? url : u.pathname).substring(0, 55);
        return `<div class="sf-enrich-url-cell" title="${url}"><a href="${url}" target="_blank">${display}</a></div>`;
      } catch {
        return `<div class="sf-enrich-url-cell">${url.substring(0, 55)}</div>`;
      }
    };

    const dateStr = (dateRange.startDate && dateRange.endDate)
      ? ` (${dateRange.startDate} → ${dateRange.endDate})`
      : '';

    let html = `
      <div class="sf-enrich-summary">
        Showing enrichment data for <strong>${rows.length}</strong> URL${rows.length !== 1 ? 's' : ''}${dateStr}
        ${data.hasAhrefs ? ' · <span style="color:#2e7d32">✓ Ahrefs backlinks included</span>' : ''}
      </div>
      <div class="sf-enrich-table-container">
        <table class="sf-enrich-table">
          <thead>
            <tr>
              <th rowspan="2">URL</th>
              <th rowspan="2" class="col-sep group-gsc">Status</th>
              <th rowspan="2" class="group-gsc">Days Since Crawl</th>
              <th colspan="2" class="group-gsc" style="text-align:center;">GSC (12 mo)</th>
              <th colspan="3" class="col-sep group-ga4" style="text-align:center;">GA4 Sessions</th>
              <th colspan="6" class="col-sep group-ai" style="text-align:center;">AI &amp; Alt Search Sessions</th>
              ${hasAhrefs ? '<th rowspan="2" class="col-sep group-ahr">Backlinks</th>' : ''}
            </tr>
            <tr>
              <th class="group-gsc">Clicks</th>
              <th class="group-gsc">Impressions</th>
              <th class="col-sep group-ga4">Sessions</th>
              <th class="group-ga4">Users</th>
              <th class="group-ga4">Avg Duration</th>
              <th class="col-sep group-ai">ChatGPT</th>
              <th class="group-ai">Claude</th>
              <th class="group-ai">Gemini</th>
              <th class="group-ai">Bing</th>
              <th class="group-ai">Yahoo</th>
              <th class="group-ai">DuckDuckGo</th>
            </tr>
          </thead>
          <tbody>
    `;

    rows.forEach(row => {
      const src = row.sources || {};
      html += `
        <tr>
          <td>${fmtUrl(row.url)}</td>
          <td class="col-sep">${fmtIndex(row.indexingState)}</td>
          <td>${row.daysSinceCrawl !== null ? fmtN(row.daysSinceCrawl) : '<span class="sf-enrich-zero">—</span>'}</td>
          <td>${fmtN(row.gsc?.clicks)}</td>
          <td>${fmtN(row.gsc?.impressions)}</td>
          <td class="col-sep">${fmtN(row.ga4?.sessions)}</td>
          <td>${fmtN(row.ga4?.users)}</td>
          <td>${fmtDur(row.ga4?.avgDuration)}</td>
          <td class="col-sep">${fmtN(src.chatgpt)}</td>
          <td>${fmtN(src.claude)}</td>
          <td>${fmtN(src.gemini)}</td>
          <td>${fmtN(src.bing)}</td>
          <td>${fmtN(src.yahoo)}</td>
          <td>${fmtN(src.duckduckgo)}</td>
          ${hasAhrefs ? `<td class="col-sep">${fmtN(row.backlinks)}</td>` : ''}
        </tr>
      `;
    });

    html += `</tbody></table></div>`;
    enrichTableWrap.innerHTML = html;
  }

})();

// =============================================================================
// Google Ads Audit
// =============================================================================

(function initGoogleAdsAudit() {

  const btnLoadAccounts  = document.getElementById('gads-btn-load-accounts');
  const accountSelect    = document.getElementById('gads-account');
  const accountStatus    = document.getElementById('gads-account-status');
  const authBanner       = document.getElementById('gads-auth-banner');
  const form             = document.getElementById('form-google-ads-audit');
  const onboardingEl     = document.getElementById('gads-onboarding');
  const confirmStepEl    = document.getElementById('gads-step-confirm');
  const confirmCardEl    = document.getElementById('gads-confirm-card');
  const progressWrap     = document.getElementById('gads-progress');
  const progressText     = document.getElementById('gads-progress-text');
  const resultsWrap      = document.getElementById('gads-results');
  const btnEditDetails   = document.getElementById('gads-btn-edit-details');
  const btnGenerate      = document.getElementById('gads-btn-generate');
  const descEl           = document.getElementById('gads-description');
  const descCounterEl    = document.getElementById('gads-desc-counter');
  const descErrorEl      = document.getElementById('gads-desc-error');
  const industryEl       = document.getElementById('gads-industry');
  const industryBannerEl = document.getElementById('gads-industry-banner');
  const industryErrorEl  = document.getElementById('gads-industry-error');
  const exclusionsEl     = document.getElementById('gads-exclusions');
  const budgetEl         = document.getElementById('gads-budget');
  const budgetErrorEl    = document.getElementById('gads-budget-error');
  const auditBtn         = document.getElementById('gads-btn-audit');

  let extractedData    = null;
  let confirmedContext = null;
  let extractTimeout   = null;

  // ── Auth check ────────────────────────────────────────────────────────────────
  document.querySelector('[data-tool="google-ads-audit"]').addEventListener('click', checkAuthStatus);

  async function checkAuthStatus() {
    try {
      const r = await fetch('/api/google-ads/auth-status');
      const d = await r.json();
      authBanner.style.display = d.authenticated ? 'none' : 'flex';
    } catch (e) { /* silent */ }
  }

  // ── Load accounts ─────────────────────────────────────────────────────────────
  btnLoadAccounts.addEventListener('click', async () => {
    accountStatus.textContent = 'Loading…';
    accountStatus.className   = 'gads-account-status';
    accountSelect.innerHTML   = '<option value="">Loading…</option>';
    btnLoadAccounts.disabled  = true;

    try {
      const r = await fetch('/api/google-ads/accounts');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Failed to load accounts');

      const accounts = d.accounts || [];
      if (!accounts.length) {
        accountSelect.innerHTML   = '<option value="">No accounts found</option>';
        accountStatus.textContent = 'No accessible accounts found.';
        accountStatus.className   = 'gads-account-status gads-status-warn';
        return;
      }

      accountSelect.innerHTML = '<option value="">— Select account —</option>';
      const enabledAccs = accounts.filter(a => a.status === 'ENABLED');
      const otherAccs   = accounts.filter(a => a.status !== 'ENABLED');

      const addGroup = (label, list) => {
        if (!list.length) return;
        const grp = document.createElement('optgroup');
        grp.label = label;
        list.forEach(acc => {
          const opt = document.createElement('option');
          opt.value = acc.id;
          opt.dataset.mccId  = acc.mccId  || '';
          opt.dataset.status = acc.status || '';
          opt.textContent = `${acc.name} (${acc.id})${acc.isManager ? ' [MCC]' : ''} — ${acc.currency}`;
          grp.appendChild(opt);
        });
        accountSelect.appendChild(grp);
      };

      addGroup('Active Accounts', enabledAccs);
      addGroup('Inactive Accounts', otherAccs);
      accountStatus.textContent = `${accounts.length} account${accounts.length !== 1 ? 's' : ''} loaded`;
      accountStatus.className   = 'gads-account-status gads-status-ok';
    } catch (err) {
      accountSelect.innerHTML   = '<option value="">— Load accounts first —</option>';
      accountStatus.textContent = err.message;
      accountStatus.className   = 'gads-account-status gads-status-error';
    } finally {
      btnLoadAccounts.disabled = false;
    }
  });

  // ── Char counter + debounced extraction ───────────────────────────────────────
  descEl.addEventListener('input', () => {
    const len = descEl.value.length;
    descCounterEl.textContent = `${len} / 2000`;
    descCounterEl.classList.toggle('gads-counter-warn', len >= 1600);
    if (len >= 50) descErrorEl.textContent = '';
    clearTimeout(extractTimeout);
    if (len >= 50) extractTimeout = setTimeout(runExtraction, 1200);
    else industryBannerEl.style.display = 'none';
  });

  async function runExtraction() {
    const desc = descEl.value.trim();
    if (desc.length < 50) return;
    try {
      const r = await fetch('/api/google-ads/extract', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: desc }),
      });
      const d = await r.json();
      if (!r.ok || d.fallback) return;
      extractedData = d.extracted;
      const ic = extractedData?.industry_classification;
      if (ic?.primary) {
        industryEl.value = ic.primary;
        if (ic.confidence === 'low') {
          showIndustryBanner('warn', "We weren't sure about the industry — please confirm.");
        } else {
          showIndustryBanner('ok', '✓ Detected from your description. Change it if needed.');
        }
      }
    } catch (e) { /* silent fallback */ }
  }

  function showIndustryBanner(type, msg) {
    industryBannerEl.textContent = msg;
    industryBannerEl.className   = 'gads-industry-banner gads-industry-banner-' + type;
    industryBannerEl.style.display = 'block';
  }

  // ── Form validation ───────────────────────────────────────────────────────────
  function validateForm() {
    let valid = true;
    const desc = descEl.value.trim();
    if (!desc) {
      descErrorEl.textContent = 'Please describe your business so we can audit your ads accurately.';
      valid = false;
    } else if (desc.length < 50) {
      descErrorEl.textContent = 'We need a bit more detail. Try including your services, location, and who you serve.';
      valid = false;
    } else {
      descErrorEl.textContent = '';
    }
    if (!industryEl.value) {
      industryErrorEl.textContent = 'Please select an industry so we can apply the right benchmarks.';
      valid = false;
    } else {
      industryErrorEl.textContent = '';
    }
    if (budgetEl.value !== '') {
      const n = parseFloat(budgetEl.value);
      if (isNaN(n))    { budgetErrorEl.textContent = 'Please enter a number, no commas or symbols.'; valid = false; }
      else if (n < 0)  { budgetErrorEl.textContent = 'Budget must be a positive number.'; valid = false; }
      else if (n > 1000000) { budgetErrorEl.textContent = 'Please enter your monthly budget, not annual.'; valid = false; }
      else budgetErrorEl.textContent = '';
    }
    return valid;
  }

  // ── Form submit → show confirmation ──────────────────────────────────────────
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateForm()) return;
    confirmedContext = {
      description: descEl.value.trim(),
      industry:    industryEl.value,
      exclusions:  exclusionsEl.value.trim() || null,
      budget:      budgetEl.value ? parseFloat(budgetEl.value) : null,
      extracted:   extractedData,
    };
    renderConfirmCard(confirmedContext);
    onboardingEl.style.display  = 'none';
    confirmStepEl.style.display = 'block';
    confirmStepEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ── Confirmation card ─────────────────────────────────────────────────────────
  function renderConfirmCard(ctx) {
    const ex  = ctx.extracted || {};
    const loc = ex.physical_location || {};
    const sa  = ex.service_area     || {};

    const row = (icon, label, value) => value
      ? `<div class="gads-confirm-row"><span class="gads-confirm-icon">${icon}</span><div><span class="gads-confirm-label">${label}</span><span class="gads-confirm-value">${escHtml(String(value))}</span></div></div>`
      : '';

    const locStr = [loc.city, loc.state_or_region].filter(Boolean).join(', ');
    const saStr  = sa.scope && sa.geographic_markets?.length
      ? cap(sa.scope) + ' — ' + sa.geographic_markets.slice(0, 3).join(', ')
      : sa.scope ? cap(sa.scope) : null;
    const servicesStr = ex.primary_services?.length  ? ex.primary_services.slice(0, 5).join(' · ') : null;
    const specsStr    = ex.specializations?.length   ? ex.specializations.slice(0, 5).join(' · ')  : null;

    let disambig = '';
    if (ex.extraction_notes) {
      disambig = `<div class="gads-confirm-disambig">
        <p class="gads-confirm-disambig-label">One thing to confirm</p>
        <p class="gads-confirm-disambig-text">${escHtml(ex.extraction_notes)}</p>
        <label class="form-hint" style="margin-top:8px;display:block;">Your clarification (optional):</label>
        <textarea id="gads-disambiguation" class="gads-disambig-textarea" rows="2" placeholder="e.g. Adults only, no adolescents"></textarea>
      </div>`;
    }

    confirmCardEl.innerHTML = `
      <div class="gads-confirm-header">
        <h3>Here's what we understand about your business</h3>
        <p>Confirm or edit before we generate your audit.</p>
      </div>
      ${row('📍', 'Location', locStr)}
      ${row('🌐', 'Service area', saStr)}
      ${row('🏷', 'Industry', ctx.industry)}
      ${row('💼', 'Services', servicesStr)}
      ${row('⭐', 'Specializations', specsStr)}
      ${ctx.exclusions ? row('🚫', 'Not offered', ctx.exclusions) : ''}
      ${ctx.budget ? row('💰', 'Monthly budget', '$' + Number(ctx.budget).toLocaleString()) : ''}
      ${disambig}
    `;
  }

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  btnEditDetails.addEventListener('click', () => {
    confirmStepEl.style.display = 'none';
    onboardingEl.style.display  = 'block';
    onboardingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ── Generate audit ────────────────────────────────────────────────────────────
  btnGenerate.addEventListener('click', async () => {
    const customerId = accountSelect.value;
    if (!customerId) {
      confirmStepEl.style.display = 'none';
      onboardingEl.style.display  = 'block';
      accountStatus.textContent   = 'Please select an account first.';
      accountStatus.className     = 'gads-account-status gads-status-warn';
      return;
    }
    const disambigEl = document.getElementById('gads-disambiguation');
    if (disambigEl?.value.trim()) confirmedContext.disambiguationAnswers = disambigEl.value.trim();

    confirmStepEl.style.display = 'none';
    progressWrap.style.display  = 'block';
    progressText.textContent    = 'Fetching campaign & keyword data from Google Ads…';
    auditBtn.disabled = true;

    try {
      progressText.textContent = 'Analysing account with Claude AI… this may take 20–40 seconds';
      const selectedOpt     = accountSelect.options[accountSelect.selectedIndex];
      const loginCustomerId = selectedOpt?.dataset.mccId || null;

      const r = await fetch('/api/google-ads/audit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId, businessContext: confirmedContext, loginCustomerId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Audit failed');
      renderReport(d);
    } catch (err) {
      accountStatus.textContent = '❌ ' + err.message;
      accountStatus.className   = 'gads-account-status gads-status-error';
      onboardingEl.style.display = 'block';
    } finally {
      auditBtn.disabled          = false;
      progressWrap.style.display = 'none';
    }
  });

  // ── Report rendering ──────────────────────────────────────────────────────────
  const SECTION_META = {
    campaign_health:   'Campaign Health',
    performance_max:   'Performance Max',
    search_terms:      'Search Terms',
    keywords:          'Keywords',
    negative_keywords: 'Negative Keywords',
    ads_assets:        'Ads & Assets',
    landing_pages:     'Landing Pages',
    location:          'Location Performance',
    schedule:          'Schedule Performance',
  };

  const SEV = {
    critical:    { label: 'Critical',    color: '#DC2626', bg: '#FEF2F2', border: '#DC2626' },
    important:   { label: 'Important',   color: '#D97706', bg: '#FFFBEB', border: '#D97706' },
    improvement: { label: 'Improvement', color: '#2563EB', bg: '#EFF6FF', border: '#2563EB' },
  };
  const GRADE_COLORS = { A:'#059669', B:'#65A30D', C:'#D97706', D:'#EA580C', F:'#DC2626' };
  const STATUS_COLORS = { green:'#059669', yellow:'#D97706', red:'#DC2626' };

  function renderReport(data) {
    const report = data.report;
    if (!report) return;
    resultsWrap.style.display = 'block';

    const atg    = report.at_a_glance || {};
    const grade  = atg.grade || '—';
    const rubric = report.grade_rubric || {};

    // Header
    document.getElementById('gads-report-header').innerHTML = `
      <div class="gads-rpt-header">
        <div>
          <div class="gads-rpt-account">${escHtml(confirmedContext?.extracted?.business_name || 'Account Audit')}</div>
          <div class="gads-rpt-date">Last 30 days · ${new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</div>
        </div>
        <div class="gads-rpt-header-right">
          <div class="gads-view-toggle">
            <button class="gads-view-btn active" id="gads-view-exec" onclick="gadsSetView('executive')">Executive</button>
            <button class="gads-view-btn" id="gads-view-full" onclick="gadsSetView('full')">Full Audit</button>
          </div>
          <button class="btn-secondary gads-copy-btn" id="gads-copy-btn">Copy Report</button>
          <button class="btn-secondary gads-pdf-btn" id="gads-pdf-btn" onclick="gadsDownloadPdf()">⬇ Download PDF</button>
        </div>
      </div>`;

    // Verdict
    const rubricRows = Object.entries(rubric).map(([k, v]) =>
      `<div class="gads-rubric-row">
        <span class="gads-rubric-score" style="color:${GRADE_COLORS[v.score]||'#555'}">${v.score}</span>
        <div><div class="gads-rubric-key">${k.replace(/_/g,' ')}</div><div class="gads-rubric-note">${escHtml(v.note||'')}</div></div>
      </div>`).join('');

    document.getElementById('gads-verdict-block').innerHTML = `
      <div class="gads-verdict-card">
        <div class="gads-verdict-main">
          <div class="gads-verdict-grade" style="color:${GRADE_COLORS[grade]||'#555'}">${grade}</div>
          <div class="gads-verdict-text">
            <p class="gads-verdict-sentence">${escHtml(atg.verdict||'')}</p>
            <button class="gads-rubric-toggle" onclick="this.closest('.gads-verdict-card').querySelector('.gads-rubric-area').classList.toggle('gads-rubric-open');this.textContent=this.textContent.includes('▾')?'▴ Hide breakdown':'▾ See grade breakdown'">▾ See grade breakdown</button>
          </div>
        </div>
        <div class="gads-rubric-area">${rubricRows}</div>
      </div>`;

    // Health snapshot
    const tiles = (atg.health_snapshot || []).map(t => {
      const col = STATUS_COLORS[t.status] || '#6B7280';
      return `<div class="gads-snap-tile" style="border-left-color:${col}">
        <div class="gads-snap-metric">${escHtml(t.metric)}</div>
        <div class="gads-snap-value">${escHtml(t.value)}</div>
        <div class="gads-snap-benchmark">${escHtml(t.benchmark||'')}</div>
        <div class="gads-snap-label" style="color:${col}">${escHtml(t.label||'')}</div>
      </div>`;
    }).join('');

    document.getElementById('gads-health-snapshot').innerHTML =
      `<h3 class="gads-section-title">Health Snapshot</h3><div class="gads-snap-grid">${tiles}</div>`;

    // Top priorities
    const priCards = (atg.top_priorities || []).map(p => {
      const s = SEV[p.severity] || SEV.improvement;
      return `<div class="gads-priority-card" style="border-left-color:${s.border};background:${s.bg}">
        <div class="gads-priority-top">
          <span class="gads-priority-badge" style="color:${s.color}">${s.label.toUpperCase()}</span>
          ${p.estimated_impact ? `<span class="gads-priority-impact">${escHtml(p.estimated_impact)}</span>` : ''}
        </div>
        <div class="gads-priority-problem">${escHtml(p.problem)}</div>
        <div class="gads-priority-action">${escHtml(p.action)}</div>
        ${p.section_ref ? `<button class="gads-view-detail-btn" onclick="gadsExpandSection('${p.section_ref}')">View details →</button>` : ''}
      </div>`;
    }).join('');

    document.getElementById('gads-priorities-section').innerHTML =
      `<h3 class="gads-section-title">Top Priorities</h3><div class="gads-priorities-list">${priCards}</div>`;

    // Detailed accordions
    const detEl = document.getElementById('gads-detailed-sections');
    detEl.innerHTML = `<h3 class="gads-section-title gads-detailed-title">Detailed Audit</h3><div class="gads-accordions" id="gads-accordions"></div>`;
    const accWrap = document.getElementById('gads-accordions');
    const sections = report.sections || {};

    Object.entries(SECTION_META).forEach(([key, title]) => {
      const sec      = sections[key];
      if (!sec) return;
      const findings  = sec.findings || [];
      const isSkipped = sec.skip;
      const worstSev  = findings.reduce((w, f) => {
        const ord = { critical:3, important:2, improvement:1 };
        return (ord[f.severity]||0) > (ord[w]||0) ? f.severity : w;
      }, 'improvement');
      const ws = SEV[worstSev] || SEV.improvement;
      const badge = isSkipped
        ? `<span class="gads-acc-badge gads-acc-passed">✓ Passed</span>`
        : `<span class="gads-acc-badge" style="color:${ws.color}">${findings.length} issue${findings.length!==1?'s':''}</span>`;

      const findingsHtml = findings.map(f => {
        const fs = SEV[f.severity] || SEV.improvement;
        return `<div class="gads-finding-card" style="border-left-color:${fs.border}">
          <div class="gads-finding-title"><span style="color:${fs.color}">${fs.label}</span> ${escHtml(f.title)}</div>
          <div class="gads-finding-section"><span class="gads-finding-label">Evidence</span>${escHtml(f.evidence)}</div>
          <div class="gads-finding-section"><span class="gads-finding-label">Action</span>${escHtml(f.action)}</div>
          <span class="gads-confidence-pill">Confidence: ${escHtml(f.confidence||'')}</span>
        </div>`;
      }).join('');

      const div = document.createElement('div');
      div.className    = 'gads-accordion';
      div.id           = `gads-acc-${key}`;
      div.dataset.key  = key;
      div.innerHTML = `
        <button class="gads-acc-header" ${isSkipped ? 'disabled' : ''} onclick="gadsToggleSection('${key}')">
          <div class="gads-acc-left">
            <span class="gads-acc-chevron" id="gads-chev-${key}">▶</span>
            <span class="gads-acc-title">${title}</span>
          </div>
          ${badge}
        </button>
        <div class="gads-acc-body" id="gads-acc-body-${key}" style="display:none;">
          ${sec.summary ? `<p class="gads-acc-summary">${escHtml(sec.summary)}</p>` : ''}
          <div class="gads-findings-list">${findingsHtml}</div>
        </div>`;
      accWrap.appendChild(div);
    });

    // Copy button
    setTimeout(() => {
      const cb = document.getElementById('gads-copy-btn');
      if (cb) cb.addEventListener('click', () => {
        const txt = buildPlainText(report);
        navigator.clipboard.writeText(txt).then(() => {
          cb.textContent = 'Copied!';
          setTimeout(() => { cb.textContent = 'Copy Report'; }, 2000);
        });
      });
    }, 0);

    chatHistory = [];
    initChat();

    resultsWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function buildPlainText(report) {
    const atg = report.at_a_glance || {};
    let out = `Google Ads Audit\n${'='.repeat(40)}\n\nGrade: ${atg.grade}\n${atg.verdict}\n\nTop Priorities:\n`;
    (atg.top_priorities || []).forEach((p, i) => {
      out += `${i+1}. [${(p.severity||'').toUpperCase()}] ${p.problem}\n   ${p.action}\n`;
    });
    out += '\nDetailed Findings:\n';
    const sections = report.sections || {};
    Object.entries(SECTION_META).forEach(([key, title]) => {
      const sec = sections[key];
      if (!sec || sec.skip) return;
      out += `\n${title}\n${'-'.repeat(title.length)}\n`;
      (sec.findings || []).forEach(f => {
        out += `[${(f.severity||'').toUpperCase()}] ${f.title}\nEvidence: ${f.evidence}\nAction: ${f.action}\n\n`;
      });
    });
    return out;
  }

  // ── Global helpers for inline onclick ─────────────────────────────────────────
  window.gadsToggleSection = function(key) {
    const body = document.getElementById(`gads-acc-body-${key}`);
    const chev = document.getElementById(`gads-chev-${key}`);
    if (!body) return;
    const open = body.style.display === 'none';
    body.style.display = open ? 'block' : 'none';
    if (chev) chev.textContent = open ? '▼' : '▶';
  };

  window.gadsExpandSection = function(key) {
    gadsSetView('full');
    setTimeout(() => {
      const body = document.getElementById(`gads-acc-body-${key}`);
      const chev = document.getElementById(`gads-chev-${key}`);
      if (body && body.style.display === 'none') {
        body.style.display = 'block';
        if (chev) chev.textContent = '▼';
      }
      const acc = document.getElementById(`gads-acc-${key}`);
      if (acc) acc.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  window.gadsDownloadPdf = function() {
    // Expand all non-skipped accordions before printing
    const states = [];
    document.querySelectorAll('.gads-accordion').forEach(acc => {
      const k    = acc.dataset.key;
      const body = document.getElementById(`gads-acc-body-${k}`);
      const chev = document.getElementById(`gads-chev-${k}`);
      const hdr  = acc.querySelector('.gads-acc-header');
      if (!body) return;
      states.push({ body, chev, wasHidden: body.style.display === 'none', disabled: hdr?.disabled });
      if (!hdr?.disabled) {
        body.style.display = 'block';
        if (chev) chev.textContent = '▼';
      }
    });
    // Also ensure the detailed sections block is visible
    const detEl = document.getElementById('gads-detailed-sections');
    const detWasHidden = detEl && detEl.style.display === 'none';
    if (detEl) detEl.style.display = 'block';

    window.print();

    // Restore state after print dialog closes
    setTimeout(() => {
      states.forEach(({ body, chev, wasHidden, disabled }) => {
        if (!disabled && wasHidden) {
          body.style.display = 'none';
          if (chev) chev.textContent = '▶';
        }
      });
      if (detEl && detWasHidden) detEl.style.display = 'none';
    }, 500);
  };

  // ── Chat ─────────────────────────────────────────────────────────────────────
  let chatHistory = [];

  function initChat() {
    const form      = document.getElementById('gads-chat-form');
    const input     = document.getElementById('gads-chat-input');
    const send      = document.getElementById('gads-chat-send');
    const msgWrap   = document.getElementById('gads-chat-messages');
    const chips     = document.querySelectorAll('.gads-chip');

    if (!form) return;

    async function sendMessage(text) {
      if (!text.trim()) return;
      input.value = '';
      send.disabled = true;

      appendBubble('user', text);
      const thinking = appendBubble('assistant', '…', true);

      try {
        const r = await fetch('/api/google-ads/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: text, history: chatHistory }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Chat failed');
        thinking.remove();
        const answerEl = appendBubble('assistant', d.answer);
        chatHistory.push({ role: 'user', content: text });
        chatHistory.push({ role: 'assistant', content: d.answer });
        answerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        thinking.remove();
        appendBubble('assistant', '❌ ' + err.message);
      } finally {
        send.disabled = false;
        input.focus();
      }
    }

    function appendBubble(role, text, isThinking = false) {
      const div = document.createElement('div');
      div.className = `gads-bubble gads-bubble-${role}${isThinking ? ' gads-bubble-thinking' : ''}`;
      div.innerHTML = formatAnswer(text);
      msgWrap.appendChild(div);
      return div;
    }

    function formatAnswer(text) {
      return escHtml(text)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');
    }

    form.addEventListener('submit', e => {
      e.preventDefault();
      sendMessage(input.value.trim());
    });

    chips.forEach(chip => {
      chip.addEventListener('click', () => sendMessage(chip.dataset.q));
    });
  }

  window.gadsSetView = function(mode) {
    const execBtn = document.getElementById('gads-view-exec');
    const fullBtn = document.getElementById('gads-view-full');
    const detEl   = document.getElementById('gads-detailed-sections');
    if (!execBtn || !fullBtn) return;
    if (mode === 'full') {
      execBtn.classList.remove('active'); fullBtn.classList.add('active');
      if (detEl) detEl.style.display = 'block';
      document.querySelectorAll('.gads-accordion').forEach(acc => {
        const k    = acc.dataset.key;
        const body = document.getElementById(`gads-acc-body-${k}`);
        const chev = document.getElementById(`gads-chev-${k}`);
        const hdr  = acc.querySelector('.gads-acc-header');
        if (body && !hdr?.disabled && body.style.display === 'none') {
          body.style.display = 'block';
          if (chev) chev.textContent = '▼';
        }
      });
    } else {
      execBtn.classList.add('active'); fullBtn.classList.remove('active');
      if (detEl) detEl.style.display = 'none';
    }
  };

})();
