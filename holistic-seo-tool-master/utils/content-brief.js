// =============================================================================
// Content Upgrader v3 — Core Logic (pure functions, no Express/axios deps)
// =============================================================================

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
  'of', 'with', 'by', 'from', 'is', 'it', 'that', 'this', 'was', 'are',
  'be', 'has', 'had', 'have', 'not', 'do', 'does', 'did', 'will', 'would',
  'could', 'should', 'may', 'might', 'can', 'your', 'you', 'we', 'our',
  'their', 'its', 'my', 'his', 'her', 'i', 'me', 'us', 'them', 'he', 'she',
  'as', 'if', 'so', 'no', 'up', 'out', 'about', 'into', 'than', 'then',
  'when', 'what', 'which', 'who', 'how', 'all', 'each', 'every', 'both',
  'more', 'most', 'other', 'some', 'such', 'only', 'also', 'just', 'over',
  'after', 'before', 'between', 'through', 'very', 'any', 'here', 'there',
  'been', 'being', 'were', 'am', 'get', 'got', 'getting', 'make', 'made',
  'one', 'two', 'new', 'like', 'even', 'way', 'these', 'those', 'own',
  '|', '-', '...', '&', '--',
]);

// Generic/noise words that aren't meaningful as "power words" or topic labels.
// These are common adjectives, adverbs, and filler words that appear in titles
// but don't describe real subtopics or differentiators.
const NOISE_WORDS = new Set([
  // Generic adjectives
  'best', 'top', 'good', 'great', 'complete', 'full', 'entire', 'whole',
  'total', 'ultimate', 'comprehensive', 'definitive', 'essential', 'simple',
  'easy', 'quick', 'fast', 'first', 'last', 'right', 'real', 'true',
  'big', 'small', 'large', 'little', 'long', 'short', 'high', 'low',
  'free', 'cheap', 'inexpensive', 'affordable', 'expensive',
  // Generic adverbs / filler
  'really', 'actually', 'definitely', 'absolutely', 'simply', 'exactly',
  'highly', 'truly', 'nearly', 'fully', 'finally', 'basically',
  // Common title filler
  'guide', 'tips', 'list', 'things', 'ways', 'steps', 'ideas',
  'review', 'reviews', 'picks', 'options', 'solutions', 'resources',
  'tools', 'services', 'products', 'companies', 'providers',
  // Language / locale words (don't belong in power words)
  'english', 'spanish', 'french', 'german', 'chinese', 'japanese',
  'american', 'british', 'european', 'international', 'global', 'local',
  'online', 'digital', 'virtual', 'modern', 'latest', 'current',
  // Numbers as words + year strings
  'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  '2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027', '2028',
  // Common verbs/adjectives that aren't meaningful topics
  'going', 'looking', 'need', 'find', 'read', 'see', 'use', 'used',
  'streamline', 'entire', 'manage', 'help', 'work', 'works', 'working',
  'know', 'want', 'take', 'come', 'give', 'keep', 'let', 'put', 'run',
  'say', 'set', 'show', 'try', 'turn', 'ask', 'call', 'start', 'play',
  'move', 'live', 'leave', 'open', 'close', 'stop', 'pay', 'learn',
  'change', 'follow', 'create', 'grow', 'bring', 'hold', 'write',
  'provide', 'stand', 'lose', 'mean', 'build', 'stay', 'fall', 'cut',
  'reach', 'remain', 'suggest', 'raise', 'pass', 'sell', 'require',
  'report', 'decide', 'pull', 'develop', 'receive', 'agree', 'serve',
  'happen', 'offer', 'consider', 'appear', 'cover', 'check', 'share',
  // Plural/possessive variants of common words
  'businesses', 'companies', 'users', 'customers', 'people', 'teams',
  // Structural/layout words from AI Mode responses
  'highlights', 'pros', 'cons', 'features', 'benefits', 'overview',
  'summary', 'details', 'conclusion', 'introduction', 'comparison',
  'rating', 'ratings', 'pricing', 'plans', 'plan', 'cost', 'costs',
  'verdict', 'recommendation', 'analysis', 'results', 'data',
  // Common noise from autocomplete
  'lyrics', 'cast', 'near', 'reddit', 'wiki', 'wikipedia', 'meaning',
  'synonym', 'definition', 'map', 'weather', 'news', 'images', 'video',
  'videos', 'youtube', 'download', 'app', 'login', 'sign',
  // Short numeric fragments
  '365', '247', '360',
  // Time/generic words
  'year', 'years', 'month', 'months', 'week', 'weeks', 'day', 'days',
  'today', 'tonight', 'yesterday', 'tomorrow',
  // Action words that are too vague for topics
  'shed', 'stuff', 'thing', 'things', 'take', 'makes', 'make',
  // Website/source names shouldn't be topics
  'medlineplus', 'encyclopedia', 'healthline', 'webmd', 'mayoclinic',
  'forbes', 'pcmag', 'techradar', 'wirecutter', 'tomsguide',
]);

// ---------------------------------------------------------------------------
// Text utilities
// ---------------------------------------------------------------------------

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
}

function countFrequency(words) {
  const freq = {};
  words.forEach(w => { freq[w] = (freq[w] || 0) + 1; });
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .map(([word, count]) => ({ word, count }));
}

function extractDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// Known acronyms that should stay uppercase in titles/headings
const KNOWN_ACRONYMS = new Set([
  'crm', 'seo', 'saas', 'erp', 'hr', 'api', 'ai', 'ml', 'ui', 'ux',
  'roi', 'kpi', 'b2b', 'b2c', 'cro', 'cta', 'cpc', 'cpm', 'ppc',
  'smb', 'cms', 'cdn', 'dns', 'ssl', 'tls', 'url', 'sql', 'css',
  'html', 'json', 'pdf', 'csv', 'vpn', 'ip', 'iot', 'usa', 'gdpr',
  'hipaa', 'iso', 'qa', 'it', 'os', 'cpu', 'gpu', 'ram', 'ssd',
  'nft', 'etf', 'ipo', 'ceo', 'cfo', 'cto', 'coo', 'vp', 'llc',
  'hvac', 'dui', 'thc', 'cbd', 'adhd', 'ptsd', 'ocd',
]);

/**
 * Smart title-case that preserves known acronyms (CRM not Crm).
 */
function smartCapitalize(text) {
  return text.split(' ').map(w => {
    const lower = w.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (KNOWN_ACRONYMS.has(lower)) return w.replace(/[a-z]+/i, lower.toUpperCase());
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join(' ');
}

// ---------------------------------------------------------------------------
// 1. Parse Google SERP — enriched top 10
// ---------------------------------------------------------------------------

function parseGoogleItems(items) {
  const empty = {
    organicResults: [], paaQuestions: [], relatedSearches: [],
    aiOverview: null, featuredSnippets: [], autocomplete: [],
  };
  if (!Array.isArray(items)) return empty;

  const organicResults = items
    .filter(i => i.type === 'organic')
    .slice(0, 10)
    .map(i => ({
      position: i.rank_absolute,
      title: i.title || '',
      url: i.url || '',
      domain: i.domain || '',
      description: i.description || '',
      breadcrumb: i.breadcrumb || '',
      // Enriched fields
      isFeaturedSnippet: false, // will be set below
      richSnippet: extractRichSnippet(i),
      hasSitelinks: !!(i.links && i.links.length > 0),
      sitelinks: i.links ? i.links.slice(0, 6).map(l => ({ title: l.title || '', url: l.url || '' })) : [],
      isVideo: !!(i.url && (i.url.includes('youtube.com/watch') || i.url.includes('youtu.be/'))),
      isImage: !!(i.type === 'images' || (i.items && i.items.some && i.items.some(sub => sub.type === 'images'))),
    }));

  // Mark featured snippet results
  const fsUrls = new Set();
  items.filter(i => i.type === 'featured_snippet' || i.type === 'answer_box').forEach(i => {
    if (i.url) fsUrls.add(i.url);
  });
  organicResults.forEach(r => { if (fsUrls.has(r.url)) r.isFeaturedSnippet = true; });

  // PAA
  const paaQuestions = [];
  items.filter(i => i.type === 'people_also_ask').forEach(block => {
    if (Array.isArray(block.items)) {
      block.items.forEach(q => {
        paaQuestions.push({
          question: q.title || '',
          url: q.url || '',
          domain: q.domain || '',
          snippet: q.description || '',
        });
      });
    }
  });

  // Related Searches (People Also Search For)
  const relatedSearches = [];
  items.filter(i => i.type === 'related_searches').forEach(block => {
    if (Array.isArray(block.items)) {
      block.items.forEach(rs => { if (rs.title) relatedSearches.push(rs.title); });
    }
  });

  // Featured Snippets
  const featuredSnippets = items
    .filter(i => i.type === 'featured_snippet' || i.type === 'answer_box')
    .map(i => ({
      title: i.title || '',
      description: i.description || '',
      url: i.url || '',
      snippetType: i.featured_snippet_type || i.type,
    }));

  return { organicResults, paaQuestions, relatedSearches, featuredSnippets };
}

function extractRichSnippet(item) {
  const snippet = {};
  if (item.rating) snippet.rating = item.rating;
  if (item.price) snippet.price = item.price;
  if (item.faq) snippet.faq = true;
  if (item.about_this_result) snippet.aboutThisResult = true;
  if (item.rich_result) snippet.richResult = item.rich_result;
  return Object.keys(snippet).length > 0 ? snippet : null;
}

// ---------------------------------------------------------------------------
// 2. Parse Bing SERP — full first page with features
// ---------------------------------------------------------------------------

function parseBingItems(items) {
  if (!Array.isArray(items)) return { organicResults: [], relatedSearches: [], features: [] };

  const organicResults = items
    .filter(i => i.type === 'organic')
    .slice(0, 10)
    .map(i => ({
      position: i.rank_absolute,
      title: i.title || '',
      url: i.url || '',
      domain: i.domain || '',
      description: i.description || '',
      breadcrumb: i.breadcrumb || '',
    }));

  // Bing related_searches items are plain strings, not objects with .title
  const relatedSearches = [];
  const seenRelated = new Set();
  items.filter(i => i.type === 'related_searches').forEach(block => {
    if (Array.isArray(block.items)) {
      block.items.forEach(rs => {
        const text = typeof rs === 'string' ? rs.trim() : (rs && rs.title ? rs.title : '');
        if (text && !seenRelated.has(text.toLowerCase())) {
          seenRelated.add(text.toLowerCase());
          relatedSearches.push(text);
        }
      });
    }
  });

  // Also extract extended_people_also_search from organic items
  items.filter(i => i.type === 'organic' && Array.isArray(i.extended_people_also_search)).forEach(i => {
    i.extended_people_also_search.forEach(rs => {
      const text = typeof rs === 'string' ? rs.trim() : (rs && rs.title ? rs.title : '');
      if (text && !seenRelated.has(text.toLowerCase())) {
        seenRelated.add(text.toLowerCase());
        relatedSearches.push(text);
      }
    });
  });

  // Collect SERP features
  const featureTypes = new Set(['featured_snippet', 'answer_box', 'knowledge_panel', 'video', 'images', 'local_pack', 'top_stories']);
  const features = items
    .filter(i => featureTypes.has(i.type))
    .map(i => ({ type: i.type, title: i.title || '', url: i.url || '' }));

  return { organicResults, relatedSearches, features };
}

// ---------------------------------------------------------------------------
// 3. Parse Google Autocomplete
// ---------------------------------------------------------------------------

function parseAutocomplete(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter(i => i.type === 'autocomplete' || i.type === 'suggestion' || i.suggestion)
    .map(i => i.title || i.suggestion || '')
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 4. Parse Google Trends — top + rising queries
// ---------------------------------------------------------------------------

function parseTrendsQueries(items) {
  if (!Array.isArray(items)) return { topQueries: [], risingQueries: [] };

  const queriesList = items.find(i => i.type === 'google_trends_queries_list');
  if (!queriesList || !queriesList.data) return { topQueries: [], risingQueries: [] };

  const topQueries = Array.isArray(queriesList.data.top)
    ? queriesList.data.top.map(q => ({ query: q.query || '', value: parseInt(q.value, 10) || 0 }))
    : [];

  const risingQueries = Array.isArray(queriesList.data.rising)
    ? queriesList.data.rising.map(q => ({ query: q.query || '', value: q.value || '0' }))
    : [];

  return { topQueries, risingQueries };
}

// ---------------------------------------------------------------------------
// 5. Parse Google AI Mode — markdown + references
// ---------------------------------------------------------------------------

function parseAiMode(items) {
  if (!Array.isArray(items)) return null;

  const aiItem = items.find(i => i.type === 'ai_overview');
  if (!aiItem) return null;

  // Top-level markdown
  const markdown = aiItem.markdown || '';

  // Collect all references from top-level and nested items
  const allReferences = [];
  const seenUrls = new Set();

  const addRefs = (refs) => {
    if (!Array.isArray(refs)) return;
    refs.forEach(ref => {
      if (ref.url && !seenUrls.has(ref.url)) {
        seenUrls.add(ref.url);
        allReferences.push({
          source: ref.source || '',
          domain: ref.domain || '',
          url: ref.url || '',
          title: ref.title || '',
          text: ref.text || '',
        });
      }
    });
  };

  // Top-level references
  addRefs(aiItem.references);

  // Nested item references
  if (Array.isArray(aiItem.items)) {
    aiItem.items.forEach(sub => {
      addRefs(sub.references);
      // Also collect links from ai_overview_element
      if (Array.isArray(sub.links)) {
        sub.links.forEach(link => {
          if (link.url && !seenUrls.has(link.url)) {
            seenUrls.add(link.url);
            allReferences.push({
              source: link.title || '',
              domain: link.domain || extractDomain(link.url),
              url: link.url,
              title: link.title || link.description || '',
              text: link.description || '',
            });
          }
        });
      }
    });
  }

  // Analyze AI text structure
  const structureAnalysis = analyzeAiStructure(markdown);

  return { markdown, references: allReferences, structureAnalysis };
}

function analyzeAiStructure(markdown) {
  if (!markdown) return { pattern: 'unknown', subtopics: [], tone: 'informational' };

  const lower = markdown.toLowerCase();
  const lines = markdown.split('\n').filter(l => l.trim());

  // Detect structure pattern
  let pattern = 'paragraph';
  if (lower.match(/^-\s|^\*\s|^\d+\./m)) pattern = 'list';
  if (lines[0] && lines[0].length < 200 && lines.length > 3) {
    if (/^(there is|it is|a |the |an )/i.test(lines[0])) pattern = 'definition_first';
  }
  if (lower.includes('warning') || lower.includes('caution') || lower.includes('danger')) pattern = 'warning';

  // Extract subtopics from bold text and headings
  const subtopics = [];
  const boldMatches = markdown.match(/\*\*([^*]+)\*\*/g) || [];
  boldMatches.forEach(m => {
    const text = m.replace(/\*\*/g, '').trim();
    if (text.length > 3 && text.length < 100 && !text.startsWith('[')) {
      subtopics.push(text);
    }
  });

  // Detect tone
  let tone = 'informational';
  if (/buy|price|cost|deal|cheap|affordable|\$|£|€/i.test(lower)) tone = 'commercial';
  if (/symptom|treatment|diagnos|doctor|medical|health/i.test(lower)) tone = 'medical';
  if (/warning|danger|risk|avoid|caution/i.test(lower)) tone = 'cautionary';

  return { pattern, subtopics: subtopics.slice(0, 15), tone };
}

// ---------------------------------------------------------------------------
// 6. Parse crawled URL content (cheerio result)
// ---------------------------------------------------------------------------

function analyzePageContent(pageData, keyword, serpData) {
  if (!pageData) return null;

  const kwLower = keyword.toLowerCase();
  const kwWords = kwLower.split(/\s+/);

  // Keyword usage analysis
  const titleHasKw = pageData.title.toLowerCase().includes(kwLower);
  const descHasKw = pageData.metaDescription.toLowerCase().includes(kwLower);
  const h1HasKw = pageData.h1.some(h => h.toLowerCase().includes(kwLower));
  const bodyText = pageData.bodyText.toLowerCase();
  const kwCount = (bodyText.match(new RegExp(kwLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  const kwDensity = pageData.wordCount > 0 ? ((kwCount / pageData.wordCount) * 100).toFixed(2) : 0;

  // Semantic coverage — how many SERP-derived terms appear in the page
  const allSerpWords = new Set();
  if (serpData.trends) {
    serpData.trends.topQueries.forEach(q => tokenize(q.query).forEach(w => allSerpWords.add(w)));
    serpData.trends.risingQueries.forEach(q => tokenize(q.query).forEach(w => allSerpWords.add(w)));
  }
  if (serpData.paaQuestions) {
    serpData.paaQuestions.forEach(q => tokenize(q.question).forEach(w => allSerpWords.add(w)));
  }
  if (serpData.relatedSearches) {
    serpData.relatedSearches.forEach(rs => tokenize(rs).forEach(w => allSerpWords.add(w)));
  }

  const bodyWords = new Set(tokenize(bodyText));
  const coveredTerms = [];
  const missingTerms = [];
  allSerpWords.forEach(w => {
    if (bodyWords.has(w)) coveredTerms.push(w);
    else missingTerms.push(w);
  });

  const semanticCoverage = allSerpWords.size > 0
    ? Math.round((coveredTerms.length / allSerpWords.size) * 100)
    : 0;

  // Compare against SERP averages
  const avgSerpWordCount = serpData.organicResults.length > 0
    ? Math.round(serpData.organicResults.slice(0, 5).reduce((s, r) => s + (r.description || '').split(/\s+/).length, 0) / Math.min(5, serpData.organicResults.length) * 20)
    : 0;

  return {
    title: pageData.title,
    metaDescription: pageData.metaDescription,
    h1: pageData.h1,
    h2: pageData.h2,
    h3: pageData.h3,
    wordCount: pageData.wordCount,
    internalLinks: pageData.internalLinks,
    externalLinks: pageData.externalLinks,
    keywordUsage: {
      titleHasKw,
      descHasKw,
      h1HasKw,
      kwCount,
      kwDensity: parseFloat(kwDensity),
    },
    semanticCoverage,
    coveredTerms: coveredTerms.slice(0, 30),
    missingTerms: missingTerms.slice(0, 30),
    avgSerpWordCount,
  };
}

// ---------------------------------------------------------------------------
// Competitive Intelligence — Study what actually ranks
// ---------------------------------------------------------------------------

function extractQuestions(paaQuestions, autocompleteSuggestions) {
  const questionWords = ['who', 'what', 'where', 'when', 'why', 'how', 'can', 'does', 'is', 'are', 'should', 'will', 'do', 'which'];

  const fromPaa = paaQuestions.map(q => ({
    question: q.question, source: 'people_also_ask', url: q.url, snippet: q.snippet,
  }));

  const fromAutocomplete = autocompleteSuggestions
    .filter(s => {
      const lower = s.toLowerCase().trim();
      return lower.includes('?') || questionWords.some(w => lower.startsWith(w + ' '));
    })
    .map(s => ({ question: s, source: 'autocomplete', url: null, snippet: null }));

  const seen = new Set();
  const merged = [];
  [...fromPaa, ...fromAutocomplete].forEach(q => {
    const normalized = q.question.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (!seen.has(normalized) && normalized.length > 0) {
      seen.add(normalized);
      merged.push(q);
    }
  });
  return merged;
}

function analyzeTitlePatterns(organicResults) {
  const titles = organicResults.map(r => r.title);
  const avgTitleLength = titles.length > 0
    ? Math.round(titles.reduce((sum, t) => sum + t.length, 0) / titles.length) : 0;

  const patterns = { listicle: 0, howTo: 0, question: 0, yearInTitle: 0, guideFormat: 0, comparison: 0, branded: 0, actionVerb: 0 };
  const currentYear = new Date().getFullYear();
  const yearStrings = [String(currentYear), String(currentYear - 1), String(currentYear + 1)];

  titles.forEach(t => {
    const lower = t.toLowerCase();
    if (/^\d+\s/.test(t)) patterns.listicle++;
    if (lower.startsWith('how to') || lower.startsWith('how ')) patterns.howTo++;
    if (/^(what|why|where|when|who|which|is|are|can|does|do)\s/i.test(t)) patterns.question++;
    if (yearStrings.some(y => t.includes(y))) patterns.yearInTitle++;
    if (/guide|complete|ultimate|definitive|comprehensive/i.test(t)) patterns.guideFormat++;
    if (/\bvs\b|versus|comparison|compare/i.test(t)) patterns.comparison++;
    if (/\b(get|find|learn|discover|explore|understand|start)\b/i.test(t)) patterns.actionVerb++;
  });

  const commonFormats = Object.entries(patterns)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([format, count]) => ({ format, count, pct: Math.round((count / titles.length) * 100) }));

  return { avgTitleLength, commonFormats, yearInTitle: patterns.yearInTitle, titles };
}

function detectSearchIntent(organicResults, featuredSnippets, paaQuestions, bingFeatures) {
  let informational = 0, commercial = 0, transactional = 0, navigational = 0;

  organicResults.forEach(r => {
    const lower = (r.title + ' ' + r.description).toLowerCase();
    if (/buy|shop|price|deal|coupon|discount|order|cart|purchase|pricing/i.test(lower)) transactional += 2;
    if (/best|top|review|compare|vs|alternative|rated|recommended/i.test(lower)) commercial += 2;
    if (/what|how|why|guide|tutorial|learn|definition|meaning|signs|symptoms|types/i.test(lower)) informational += 2;
    if (r.hasSitelinks) navigational += 1;
    if (r.richSnippet?.price) transactional += 1;
    if (r.richSnippet?.rating) commercial += 1;
  });

  if (featuredSnippets.length > 0) informational += 3;
  if (paaQuestions.length > 0) informational += 2;

  const scores = { informational, commercial, transactional, navigational };
  const primary = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];

  return { primary, scores };
}

// ---------------------------------------------------------------------------
// Deep Competitive Analysis — Extract real patterns from top pages
// ---------------------------------------------------------------------------

/**
 * Analyze top-ranking titles to extract the actual language patterns,
 * power words, and structural elements competitors use.
 */
function analyzeCompetitorTitles(googleResults, bingResults, keyword) {
  const kwLower = keyword.toLowerCase();
  const kwWords = new Set(kwLower.split(/\s+/).filter(w => w.length > 2));

  // Collect all titles from both engines (prioritize Google top 5)
  const allTitles = [];
  googleResults.slice(0, 10).forEach((r, i) => {
    allTitles.push({ title: r.title, weight: i < 3 ? 3 : (i < 5 ? 2 : 1), source: 'google', position: r.position });
  });
  bingResults.slice(0, 5).forEach(r => {
    if (!allTitles.some(t => t.title.toLowerCase() === r.title.toLowerCase())) {
      allTitles.push({ title: r.title, weight: 1, source: 'bing', position: r.position });
    }
  });

  // Extract power words (non-keyword, non-noise words that appear in multiple titles)
  // These are meaningful differentiators like brand names, specific features, etc.
  const powerWordCounts = {};
  allTitles.forEach(({ title, weight }) => {
    const words = title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter(w => w.length > 2 && !STOP_WORDS.has(w) && !NOISE_WORDS.has(w) && !kwWords.has(w));
    const seen = new Set();
    words.forEach(w => {
      if (!seen.has(w)) { seen.add(w); powerWordCounts[w] = (powerWordCounts[w] || 0) + weight; }
    });
  });
  const powerWords = Object.entries(powerWordCounts)
    .filter(([, count]) => count >= 2) // Must appear in at least 2 titles (weighted)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word]) => word);

  // Extract structural patterns from top 3 titles
  const top3Titles = allTitles.slice(0, 3).map(t => t.title);

  // Find numbers used (e.g., "10 Best...", "7 Signs...")
  const numbersUsed = [];
  allTitles.forEach(({ title }) => {
    const match = title.match(/^(\d+)\s/);
    if (match) numbersUsed.push(parseInt(match[1], 10));
  });

  // Extract separators used (|, -, –, :, —)
  const separators = {};
  allTitles.forEach(({ title }) => {
    [' | ', ' - ', ' – ', ': ', ' — '].forEach(sep => {
      if (title.includes(sep)) separators[sep.trim()] = (separators[sep.trim()] || 0) + 1;
    });
  });
  const dominantSeparator = Object.entries(separators).sort((a, b) => b[1] - a[1])[0]?.[0] || '|';

  // Extract brand suffixes (text after the last separator)
  const suffixes = [];
  allTitles.forEach(({ title }) => {
    const parts = title.split(/\s*[\|–—]\s*/);
    if (parts.length > 1) {
      const suffix = parts[parts.length - 1].trim();
      if (suffix.length < 30) suffixes.push(suffix);
    }
  });

  return { powerWords, top3Titles, numbersUsed, dominantSeparator, suffixes, allTitles };
}

/**
 * Analyze descriptions from top-ranking pages to extract patterns
 */
function analyzeCompetitorDescriptions(googleResults) {
  const descriptions = googleResults.slice(0, 5).map(r => r.description).filter(Boolean);
  const avgLength = descriptions.length > 0
    ? Math.round(descriptions.reduce((s, d) => s + d.length, 0) / descriptions.length) : 0;

  // Find common opening phrases
  const openings = {};
  descriptions.forEach(d => {
    const firstWords = d.split(/\s+/).slice(0, 3).join(' ').toLowerCase();
    openings[firstWords] = (openings[firstWords] || 0) + 1;
  });

  // Check for CTA patterns
  const hasCta = descriptions.some(d => /learn more|find out|discover|get|read|explore|call|contact/i.test(d));

  return { avgLength, descriptions, hasCta };
}

/**
 * Extract topic clusters from all data sources.
 * Groups related themes together instead of treating each data point independently.
 */
function buildTopicClusters(keyword, google, bing, trends, aiMode, autocomplete) {
  const kwLower = keyword.toLowerCase();
  const kwTokens = new Set(tokenize(kwLower));

  // Collect ALL topic signals from every source
  const topicSignals = [];

  // From Google organic titles + descriptions (highest weight)
  google.organicResults.slice(0, 10).forEach((r, i) => {
    const weight = i < 3 ? 5 : (i < 5 ? 3 : 1);
    // Extract 2-3 word phrases from title segments (split by separators first)
    const titleSegments = r.title.split(/\s*[-|–:—]\s*/);
    titleSegments.forEach(segment => {
      const segWords = segment.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 0);
      for (let j = 0; j < segWords.length - 1; j++) {
        const bigram = segWords.slice(j, j + 2).join(' ').trim();
        if (bigram.length > 4 && !STOP_WORDS.has(segWords[j]) && !NOISE_WORDS.has(segWords[j])) {
          topicSignals.push({ text: bigram, weight, source: 'google_title' });
        }
        if (j < segWords.length - 2) {
          const trigram = segWords.slice(j, j + 3).join(' ').trim();
          if (trigram.length > 6) topicSignals.push({ text: trigram, weight: weight - 1, source: 'google_title' });
        }
      }
    });
  });

  // From PAA questions — these reveal subtopics Google deems important
  google.paaQuestions.forEach(q => {
    topicSignals.push({ text: q.question.toLowerCase(), weight: 4, source: 'paa' });
  });

  // From autocomplete — reveals user search behavior
  autocomplete.forEach(s => {
    const clean = s.toLowerCase().replace(kwLower, '').trim();
    if (clean.length > 2) topicSignals.push({ text: clean, weight: 3, source: 'autocomplete' });
  });

  // From Google Trends — reveals what's trending NOW
  if (trends) {
    trends.topQueries.forEach(q => {
      const clean = q.query.toLowerCase().replace(kwLower, '').trim();
      if (clean.length > 2) topicSignals.push({ text: clean, weight: 2 + Math.floor(q.value / 25), source: 'trends' });
    });
    trends.risingQueries.forEach(q => {
      topicSignals.push({ text: q.query.toLowerCase(), weight: 4, source: 'trends_rising' });
    });
  }

  // From AI Mode subtopics — reveals AI's understanding of the topic
  if (aiMode && aiMode.structureAnalysis.subtopics.length > 0) {
    aiMode.structureAnalysis.subtopics.forEach(sub => {
      topicSignals.push({ text: sub.toLowerCase(), weight: 3, source: 'ai_mode' });
    });
  }

  // From related searches (Google + Bing)
  [...google.relatedSearches, ...bing.relatedSearches].forEach(rs => {
    const clean = rs.toLowerCase().replace(kwLower, '').trim();
    if (clean.length > 2) topicSignals.push({ text: clean, weight: 2, source: 'related' });
  });

  // From Bing organic — fills gaps Google might miss
  bing.organicResults.slice(0, 5).forEach(r => {
    const words = tokenize(r.title);
    words.filter(w => !kwTokens.has(w)).forEach(w => {
      topicSignals.push({ text: w, weight: 1, source: 'bing' });
    });
  });

  // Now cluster signals by similarity
  // Filter out noise words from becoming cluster tokens — they're too generic
  const clusterMap = {};
  topicSignals.forEach(signal => {
    // Use tokenize() which properly strips punctuation, then also filter NOISE_WORDS
    const tokens = tokenize(signal.text).filter(t => !NOISE_WORDS.has(t));
    tokens.forEach(token => {
      if (!kwTokens.has(token)) {
        if (!clusterMap[token]) clusterMap[token] = { weight: 0, sources: new Set(), phrases: [] };
        clusterMap[token].weight += signal.weight;
        clusterMap[token].sources.add(signal.source);
        if (signal.text.length > 4) {
          // Clean the phrase before storing
          const cleanPhrase = signal.text.replace(/\s+/g, ' ').replace(/[?!]+$/, '').trim();
          if (cleanPhrase.length > 4) clusterMap[token].phrases.push(cleanPhrase);
        }
      }
    });
  });

  // Score clusters: more sources = more important, higher weight = more important
  const clusters = Object.entries(clusterMap)
    .map(([token, data]) => ({
      token,
      weight: data.weight,
      sourceCount: data.sources.size,
      sources: Array.from(data.sources),
      score: data.weight * (1 + data.sources.size * 0.5),
      phrases: [...new Set(data.phrases)].slice(0, 5),
    }))
    .sort((a, b) => b.score - a.score);

  return clusters;
}

// ---------------------------------------------------------------------------
// Smart Generation — Titles, descriptions, headings based on competitive data
// ---------------------------------------------------------------------------

/**
 * Generate a title modeled after what actually ranks #1-3.
 * Strategy: Analyze the actual structure of top-ranking titles, then
 * construct one that fits the dominant SERP pattern while being unique.
 * Never blindly prefix random words — study what real titles look like.
 */
function generateSmartTitle(keyword, competitorAnalysis, titlePatterns, intent) {
  const { top3Titles, powerWords, numbersUsed, dominantSeparator, suffixes } = competitorAnalysis;
  const kwLower = keyword.toLowerCase();
  const capitalizedKeyword = smartCapitalize(keyword);
  const currentYear = new Date().getFullYear();
  const useYear = titlePatterns.yearInTitle >= 3;
  const dominantFormat = titlePatterns.commonFormats[0]?.format;

  // Analyze what #1-3 titles actually look like structurally
  const top3Lower = top3Titles.map(t => t.toLowerCase());

  // Count how many of top 10 use numbers
  const medianNumber = numbersUsed.length >= 3
    ? numbersUsed.sort((a, b) => a - b)[Math.floor(numbersUsed.length / 2)]
    : (numbersUsed.length > 0 ? numbersUsed[0] : null);

  // Find the most common brand/site suffix pattern (e.g., " | Forbes", " - PCMag")
  const commonSuffix = suffixes.length >= 2
    ? suffixes.reduce((acc, s) => { acc[s] = (acc[s] || 0) + 1; return acc; }, {})
    : {};
  const topSuffix = Object.entries(commonSuffix).sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  let title;

  if (dominantFormat === 'listicle' && medianNumber) {
    // Listicle pattern: "N Best/Top/Ways [Keyword] (Year)"
    // Valid list-type prefix words (not random nouns like "weight")
    const VALID_LIST_PREFIXES = new Set(['best', 'top', 'ways', 'tips', 'signs', 'steps', 'types', 'reasons', 'things', 'methods', 'strategies', 'mistakes', 'examples', 'benefits', 'facts', 'myths']);
    const listPrefixes = [];
    top3Titles.forEach(t => {
      const match = t.match(/^\d+\s+(\w+)/i);
      if (match && VALID_LIST_PREFIXES.has(match[1].toLowerCase())) {
        listPrefixes.push(match[1].toLowerCase());
      }
    });
    const prefixWord = listPrefixes[0] || (intent.primary === 'commercial' ? 'best' : 'top');
    const prefixCap = prefixWord.charAt(0).toUpperCase() + prefixWord.slice(1);

    // Check if the keyword ALREADY starts with the prefix word (e.g., "best crm...")
    const kwStartsWithPrefix = kwLower.startsWith(prefixWord + ' ');
    // Special: for "how to X" keywords with listicle format, use "N Ways to X"
    const isHowTo = kwLower.startsWith('how to ');
    if (isHowTo) {
      const coreTopic = smartCapitalize(kwLower.replace(/^how to\s+/i, ''));
      title = `${medianNumber} ${prefixCap} to ${coreTopic}`;
    } else if (kwStartsWithPrefix) {
      title = `${medianNumber} ${capitalizedKeyword}`;
    } else {
      title = `${medianNumber} ${prefixCap} ${capitalizedKeyword}`;
    }
    if (useYear) title += ` (${currentYear})`;

  } else if (dominantFormat === 'howTo') {
    // For "how to X" keywords, just use the keyword directly
    if (kwLower.startsWith('how to ')) {
      title = `${capitalizedKeyword}: A Step-by-Step Guide`;
    } else {
      title = `How to ${capitalizedKeyword}`;
    }
    if (useYear) title += ` (${currentYear})`;

  } else if (dominantFormat === 'question') {
    // Mirror question format from top pages
    const questionTitle = top3Titles.find(t => /^(what|why|how|is|are|can|does|do)\s/i.test(t));
    if (questionTitle) {
      // Extract just the question word and rebuild around our keyword
      const qWord = questionTitle.split(/\s/)[0];
      title = `${qWord} ${capitalizedKeyword}?`;
      if (title.length < 40) title += ' Here\'s What to Know';
    } else {
      title = `${capitalizedKeyword}: What You Need to Know`;
    }

  } else if (dominantFormat === 'comparison') {
    title = `${capitalizedKeyword}: Compared & Reviewed`;
    if (useYear) title += ` (${currentYear})`;

  } else if (dominantFormat === 'guideFormat') {
    title = `${capitalizedKeyword}: A Complete Guide`;
    if (useYear) title += ` (${currentYear})`;

  } else {
    // Default strategy: Study the #1 title's structure and create a parallel version
    const rank1 = top3Titles[0] || '';
    const sepMatch = rank1.match(/^(.+?)\s*([-|–:—])\s*(.+)$/);

    if (sepMatch) {
      // #1 uses "Main Part [sep] Suffix" — use same separator pattern
      const sep = sepMatch[2];
      if (intent.primary === 'commercial') {
        title = `${capitalizedKeyword} ${sep} Compare & Choose`;
      } else if (intent.primary === 'transactional') {
        title = `${capitalizedKeyword} ${sep} Options & Pricing`;
      } else {
        title = `${capitalizedKeyword} ${sep} Expert Guide`;
      }
    } else {
      // No separator pattern — use clean keyword + intent modifier
      if (intent.primary === 'commercial') {
        title = `${capitalizedKeyword}: Top Picks Compared`;
      } else if (intent.primary === 'transactional') {
        title = `${capitalizedKeyword}: Find the Right Option`;
      } else if (intent.primary === 'informational') {
        title = `${capitalizedKeyword}: What You Need to Know`;
      } else {
        title = capitalizedKeyword;
      }
    }
    if (useYear && !title.includes(String(currentYear))) title += ` (${currentYear})`;
  }

  // Ensure title length is under 60 chars
  if (title.length > 60) {
    // Strip year parenthetical first
    const noYear = title.replace(/\s*\(\d{4}\)\s*$/, '');
    if (noYear.length <= 60) {
      title = noYear;
    } else {
      // Truncate at word boundary
      const words = noYear.split(' ');
      let truncated = '';
      for (const w of words) {
        if ((truncated + ' ' + w).trim().length <= 57) {
          truncated = (truncated + ' ' + w).trim();
        } else break;
      }
      title = truncated || noYear.substring(0, 57) + '...';
    }
  }

  return title;
}

/**
 * Generate a meta description modeled after top-ranking pages.
 * Strategy: Extract the VALUE PROPOSITION pattern from competitors
 * (not random words), then construct a natural, compelling description.
 */
function generateSmartDescription(keyword, competitorAnalysis, descriptionAnalysis, intent) {
  const descriptions = descriptionAnalysis.descriptions;
  const kwLower = keyword.toLowerCase();
  const capitalizedKeyword = smartCapitalize(keyword);

  // Extract what competitors promise in their descriptions
  // Look for benefit phrases: "help you X", "learn X", "find X", etc.
  const valueProps = [];
  descriptions.forEach(d => {
    // Clean description before extraction — remove list artifacts (· 1. 2. etc.)
    const cleanDesc = d.replace(/[·•]\s*\d*\.?\s*/g, ' ').replace(/\s+/g, ' ').trim();
    // Extract "verb + benefit" patterns (require at least 3 meaningful words)
    const patterns = cleanDesc.match(/(?:help you|learn about|find the|discover|compare|choose the|understand|explore|save you|improve your|grow your|manage your|build your|track your)\s+([^,.!?]{8,50})/gi);
    if (patterns) {
      patterns.forEach(p => {
        const clean = p.trim();
        const wordCount = clean.split(/\s+/).length;
        // Filter out fragments: require 3+ words, no stray numbers, no truncation
        if (clean.length > 12 && clean.length < 50 && wordCount >= 3 && !/^\d/.test(clean) && !/\.\.\.$/.test(clean)) {
          valueProps.push(clean);
        }
      });
    }
  });

  // Extract CTA phrases from competitors
  const ctaPhrases = [];
  descriptions.forEach(d => {
    const matches = d.match(/(learn more|find out|get started|start free|try free|read more|see pricing|compare now|sign up|start today)/gi);
    if (matches) ctaPhrases.push(...matches);
  });
  const cta = ctaPhrases[0]
    ? ctaPhrases[0].charAt(0).toUpperCase() + ctaPhrases[0].slice(1)
    : null;

  // Build description based on search intent
  let metaDesc;

  if (intent.primary === 'commercial') {
    // Commercial: focus on comparison and decision-making
    // Avoid "the best best..." if keyword already starts with "best"
    if (kwLower.startsWith('best ') || kwLower.startsWith('top ')) {
      metaDesc = `Looking for the ${kwLower}? `;
    } else {
      metaDesc = `Looking for the best ${kwLower}? `;
    }
    if (valueProps.length > 0) {
      metaDesc += `We ${valueProps[0]}. `;
    } else {
      metaDesc += `We compare features, pricing, and real user reviews. `;
    }
    metaDesc += cta ? `${cta}.` : 'Find the right fit for your needs.';

  } else if (intent.primary === 'transactional') {
    metaDesc = `${capitalizedKeyword} — `;
    if (valueProps.length > 0) {
      metaDesc += `${valueProps[0]}. `;
    } else {
      metaDesc += `compare options and pricing side by side. `;
    }
    metaDesc += cta ? `${cta} today.` : 'Get started today.';

  } else if (intent.primary === 'informational') {
    // Different opening for "how to" queries vs definitional queries
    if (kwLower.startsWith('how to ')) {
      metaDesc = `Want to know ${kwLower}? `;
      if (valueProps.length > 0) {
        metaDesc += `${valueProps[0].charAt(0).toUpperCase() + valueProps[0].slice(1)}. `;
      } else {
        metaDesc += `Science-backed strategies, expert tips, and step-by-step methods that work. `;
      }
    } else {
      metaDesc = `What is ${kwLower}? `;
      if (valueProps.length > 0) {
        metaDesc += `${valueProps[0].charAt(0).toUpperCase() + valueProps[0].slice(1)}. `;
      } else {
        metaDesc += `Covers causes, symptoms, treatments, and expert insights. `;
      }
    }
    metaDesc += cta ? `${cta}.` : 'Evidence-based and up to date.';

  } else {
    // Navigational or mixed
    metaDesc = `${capitalizedKeyword}: `;
    if (valueProps.length > 0) {
      metaDesc += `${valueProps[0]}. `;
    } else {
      metaDesc += `everything you need to know in one place. `;
    }
    metaDesc += cta ? `${cta}.` : 'Expert-reviewed and comprehensive.';
  }

  // Trim to 155 chars max (at word boundary)
  if (metaDesc.length > 155) {
    metaDesc = metaDesc.substring(0, 152).replace(/\s+\S*$/, '') + '...';
  }

  return metaDesc;
}

/**
 * Build an intelligent heading outline by:
 * 1. Identifying the core subtopics from competitor content
 * 2. Grouping PAA/trends/AI mode into coherent sections
 * 3. Ordering logically (intro → core → details → FAQ → conclusion)
 */
function buildSmartHeadings(keyword, topicClusters, google, bing, trends, aiMode, autocomplete, intent, pageAnalysis) {
  const kwLower = keyword.toLowerCase();
  const capitalizedKeyword = smartCapitalize(keyword);
  const questions = extractQuestions(google.paaQuestions, autocomplete);

  // Step 1: Identify core subtopics from weighted topic clusters
  // These are the themes that appear across multiple sources — the "must cover" topics
  const coreTopics = topicClusters
    .filter(c => c.sourceCount >= 2 && c.weight >= 4)
    .slice(0, 12);

  // Step 2: Group questions by theme
  const questionsByTheme = {};
  questions.forEach(q => {
    const qTokens = tokenize(q.question);
    let bestCluster = null;
    let bestOverlap = 0;
    coreTopics.forEach(cluster => {
      const overlap = qTokens.filter(t => cluster.phrases.some(p => p.includes(t))).length;
      if (overlap > bestOverlap) { bestOverlap = overlap; bestCluster = cluster.token; }
    });
    const theme = bestCluster || 'general';
    if (!questionsByTheme[theme]) questionsByTheme[theme] = [];
    questionsByTheme[theme].push(q);
  });

  // Opposite-intent word pairs (reused across sections)
  const OPPOSITES = [['lose', 'gain'], ['buy', 'sell'], ['start', 'stop'], ['increase', 'decrease'], ['build', 'destroy']];

  // Step 3: Determine content structure based on intent
  const headings = [];
  const usedTopics = new Set();

  // H1 — Generated by the smart title function (will be set externally)
  // We don't add H1 here; it comes from the metaTitle

  // ---- Opening section ----
  // Intro section: Based on what top pages open with
  if (intent.primary === 'informational') {
    // Different opening for "how to" vs definitional queries
    if (kwLower.startsWith('how to ')) {
      headings.push({ level: 2, text: `Quick Overview: ${smartCapitalize(kwLower.replace(/^how to\s+/i, ''))}`, rationale: 'Quick overview opening for how-to guides' });
    } else {
      headings.push({ level: 2, text: `What Is ${capitalizedKeyword}?`, rationale: 'Definitional opening matches informational intent' });
    }
  } else if (intent.primary === 'commercial') {
    headings.push({ level: 2, text: `${capitalizedKeyword} Overview`, rationale: 'Overview section for commercial comparison queries' });
  } else if (intent.primary === 'transactional') {
    headings.push({ level: 2, text: `Finding the Right ${capitalizedKeyword}`, rationale: 'Action-oriented opening for transactional intent' });
  } else {
    headings.push({ level: 2, text: `Understanding ${capitalizedKeyword}`, rationale: 'General opening section' });
  }
  usedTopics.add(headings[0].text.toLowerCase());

  // ---- Core sections from topic clusters ----
  // These are the topics that SERP data proves are important
  // Cap: max 6 topic cluster H2s to keep outline focused
  let clusterHeadingCount = 0;
  const MAX_CLUSTER_HEADINGS = 6;
  coreTopics.forEach(cluster => {
    if (clusterHeadingCount >= MAX_CLUSTER_HEADINGS) return;
    if (usedTopics.has(cluster.token)) return;

    // Find the best phrase representation for this topic
    // Prefer medium-length phrases (not too short, not too long)
    // and prefer phrases that read naturally as headings
    let headingText = '';
    const candidatePhrases = cluster.phrases
      .filter(p => p.length > 4 && p.length < 55)
      .map(p => p.replace(/\.\s*$/, '').trim()) // strip trailing periods
      .filter(p => p.length > 4);

    // Score phrases: prefer those that read naturally as headings
    const scoredPhrases = candidatePhrases.map(p => {
      let score = 0;
      const words = p.split(/\s+/);
      if (p.length >= 15 && p.length <= 45) score += 2;
      else if (p.length >= 8 && p.length <= 55) score += 1;
      if (p.toLowerCase().includes(cluster.token)) score += 1;
      // Penalize raw question-format phrases for H2 use
      if (/^(what|why|how|is|are|can|do|does)\s/i.test(p)) score -= 1;
      // Heavily penalize phrases that start or end with prepositions/articles/conjunctions
      if (/^(to|for|in|on|at|of|a|an|the|with|from|by|and|or|but|that|without|into|about)\s/i.test(p)) score -= 3;
      if (/\s(to|for|in|on|at|of|a|an|the|with|from|by|and|or|but|that|keep|without)$/i.test(p)) score -= 3;
      // Penalize very short (2 words or less) phrases
      if (words.length <= 2) score -= 1;
      // Penalize phrases containing "and" in the middle (usually fragments like "X and Y")
      if (words.length <= 3 && /\band\b/i.test(p)) score -= 2;
      return { phrase: p, score };
    }).filter(p => p.score > -2).sort((a, b) => b.score - a.score);

    const bestPhrase = scoredPhrases[0]?.phrase;

    if (bestPhrase && bestPhrase.length > 4 && bestPhrase.length < 50) {
      headingText = smartCapitalize(bestPhrase);
    } else {
      // Create a heading from the token and keyword
      const tokenCap = cluster.token.charAt(0).toUpperCase() + cluster.token.slice(1);
      headingText = `${capitalizedKeyword} ${tokenCap}`;
    }

    // Skip headings that are just fragments/subsets of the keyword itself
    const headingTokens = new Set(tokenize(headingText));
    const kwTokensForCheck = new Set(tokenize(kwLower));
    const nonKwTokens = [...headingTokens].filter(t => !kwTokensForCheck.has(t));
    if (nonKwTokens.length === 0) return; // heading adds nothing beyond the keyword

    // Don't add if it's too similar to existing headings
    const headingLower = headingText.toLowerCase();
    if (!usedTopics.has(headingLower) && !headings.some(h => similarity(h.text.toLowerCase(), headingLower) > 0.6)) {
      usedTopics.add(headingLower);
      usedTopics.add(cluster.token);

      const heading = {
        level: 2,
        text: headingText,
        rationale: `Appears in ${cluster.sources.join(', ')} (score: ${Math.round(cluster.score)})`,
      };
      headings.push(heading);
      clusterHeadingCount++;

      // Add H3s from questions that relate to this topic (max 1 per cluster to control size)
      const relatedQs = questionsByTheme[cluster.token] || [];
      let h3Added = 0;
      relatedQs.forEach(q => {
        if (h3Added >= 1) return; // limit H3s per section
        const qLower = q.question.toLowerCase();
        // Check both exact match AND similarity against all existing headings
        if (usedTopics.has(qLower)) return;
        if (headings.some(h => similarity(h.text.toLowerCase(), qLower) > 0.5)) return;
        usedTopics.add(qLower);
        headings.push({
          level: 3,
          text: q.question,
          rationale: `PAA question grouped under ${cluster.token}`,
        });
        h3Added++;
      });
    }
  });

  // ---- AI Mode-derived sections (if they add something new) ----
  // Cap: allow at most 8 AI Mode headings to prevent bloat
  let aiModeHeadingCount = 0;
  const MAX_AI_MODE_HEADINGS = 8;
  if (aiMode && aiMode.structureAnalysis.subtopics.length > 0) {
    aiMode.structureAnalysis.subtopics.forEach(sub => {
      if (aiModeHeadingCount >= MAX_AI_MODE_HEADINGS) return;

      // Clean up: strip trailing periods, extra whitespace, leading numbers/bullets
      let cleanSub = sub.replace(/\.\s*$/, '').replace(/\s+/g, ' ').trim();
      // Strip leading numbered list markers like "1. ", "2) ", "• "
      cleanSub = cleanSub.replace(/^[\d]+[.)]\s+/, '').replace(/^[•·–—-]\s+/, '').trim();
      if (!cleanSub) return;

      // Skip non-heading content: prices, numbers, very short/generic fragments
      if (/^\$[\d,.]+/.test(cleanSub)) return; // prices like "$14/user/month"
      if (/^[\d,.]+$/.test(cleanSub)) return; // pure numbers
      if (/[\$€£]\d/.test(cleanSub)) return; // contains pricing
      if (/^\d+\//.test(cleanSub)) return; // "14/user/month" style
      // Skip fragments with numeric ranges like "500–750 calories"
      if (/\d+[–—-]\d+/.test(cleanSub)) return;
      if (cleanSub.length < 8) return; // too short to be a meaningful heading
      // Clean trailing colons
      cleanSub = cleanSub.replace(/:\s*$/, '').trim();
      if (!cleanSub || cleanSub.length < 8) return;
      // Skip generic/vague fragments (less than 3 words and no proper nouns)
      const subWords = cleanSub.split(/\s+/);
      if (subWords.length < 2) return; // single word isn't a heading
      // Skip headings that are just generic labels
      if (/^(best|key|main|top|more|other)\s+(for|of|in|on|at|about)$/i.test(cleanSub)) return;
      if (/^(best for|key features|main features|how to|what is)$/i.test(cleanSub)) return;
      // Skip headings that look like source/website names
      if (/(encyclopedia|dictionary|\.com|\.org|\.net|medline|healthline|webmd|wikipedia|mayoclinic|forbes|pcmag|techradar)/i.test(cleanSub)) return;

      // Opposite intent filter: if keyword says "lose" don't accept "gain" (and vice versa)
      const subLower = cleanSub.toLowerCase();
      const hasOpposite = OPPOSITES.some(([a, b]) => {
        return (kwLower.includes(a) && subLower.includes(b)) || (kwLower.includes(b) && subLower.includes(a));
      });
      if (hasOpposite) return;

      // Apply smartCapitalize for proper heading casing
      const capitalizedSub = smartCapitalize(cleanSub);

      // Check similarity — use stricter threshold for short headings
      const simThreshold = capitalizedSub.split(/\s+/).length <= 3 ? 0.5 : 0.4;
      if (!usedTopics.has(subLower) && !headings.some(h => similarity(h.text.toLowerCase(), subLower) > simThreshold)) {
        usedTopics.add(subLower);
        headings.push({
          level: 2,
          text: capitalizedSub,
          rationale: 'Subtopic from Google AI Mode analysis',
        });
        aiModeHeadingCount++;
      }
    });
  }

  // ---- Standalone PAA questions not yet covered ----
  // Only add if we haven't hit total heading cap
  const MAX_TOTAL_BODY_HEADINGS = 14;
  questions.forEach(q => {
    if (headings.length >= MAX_TOTAL_BODY_HEADINGS) return;
    const qLower = q.question.toLowerCase();
    // Opposite intent filter for questions too
    const hasOpposite = OPPOSITES.some(([a, b]) => {
      return (kwLower.includes(a) && qLower.includes(b)) || (kwLower.includes(b) && qLower.includes(a));
    });
    if (hasOpposite) return;
    if (!usedTopics.has(qLower) && !headings.some(h => similarity(h.text.toLowerCase(), qLower) > 0.5)) {
      usedTopics.add(qLower);
      headings.push({ level: 2, text: smartCapitalize(q.question), rationale: 'Unmatched PAA question — standalone section' });
    }
  });

  // ---- FAQ section ----
  // Collect questions NOT already used as headings, filtered for quality
  const faqItems = questions
    .filter(q => {
      const qLower = q.question.toLowerCase();
      if (usedTopics.has(qLower)) return false;
      // Opposite intent filter
      const hasOpposite = OPPOSITES.some(([a, b]) => {
        return (kwLower.includes(a) && qLower.includes(b)) || (kwLower.includes(b) && qLower.includes(a));
      });
      if (hasOpposite) return false;
      return true;
    })
    .slice(0, 8)
    .map(q => q.question);

  if (faqItems.length > 0) {
    headings.push({ level: 2, text: 'Frequently Asked Questions', rationale: 'FAQ section for PAA targeting + featured snippet potential' });
  }

  // ---- Conclusion ----
  if (intent.primary === 'informational') {
    headings.push({ level: 2, text: `Key Takeaways`, rationale: 'Conclusion section' });
  } else if (intent.primary === 'commercial' || intent.primary === 'transactional') {
    headings.push({ level: 2, text: `How to Make Your Final Decision`, rationale: 'Decision-making conclusion for commercial intent' });
  } else {
    headings.push({ level: 2, text: 'Conclusion', rationale: 'Standard conclusion' });
  }

  return { headings, faqItems };
}

/** Simple Jaccard-like similarity between two strings */
function similarity(a, b) {
  const tokensA = new Set(a.toLowerCase().split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w)));
  const tokensB = new Set(b.toLowerCase().split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w)));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  tokensA.forEach(t => { if (tokensB.has(t)) intersection++; });
  return intersection / Math.max(tokensA.size, tokensB.size);
}

// ---------------------------------------------------------------------------
// Generation functions — Smart versions
// ---------------------------------------------------------------------------

function generateArticleOutline(keyword, google, bing, trends, aiMode, autocomplete, pageAnalysis) {
  const titlePatterns = analyzeTitlePatterns(google.organicResults);
  const intent = detectSearchIntent(google.organicResults, google.featuredSnippets, google.paaQuestions, bing.features || []);

  // Deep competitive analysis
  const competitorAnalysis = analyzeCompetitorTitles(google.organicResults, bing.organicResults, keyword);
  const descriptionAnalysis = analyzeCompetitorDescriptions(google.organicResults);
  const topicClusters = buildTopicClusters(keyword, google, bing, trends, aiMode, autocomplete);

  // Smart title & description (modeled after what actually ranks)
  const metaTitle = generateSmartTitle(keyword, competitorAnalysis, titlePatterns, intent);
  const metaDescription = generateSmartDescription(keyword, competitorAnalysis, descriptionAnalysis, intent);

  // H1: clean version of the meta title (strip separators and year parenthetical)
  const h1Text = metaTitle.replace(/\s*\(.*?\)\s*$/g, '').replace(/\s*[-|–:—]\s*.{0,20}$/g, '').trim();

  // URL slug
  const suggestedUrl = '/' + keyword.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '-');

  // SERP density analysis (top 3 weighted higher)
  const top3Words = google.organicResults.slice(0, 3).flatMap(r => tokenize(r.title + ' ' + r.description));
  const allWords = google.organicResults.flatMap(r => tokenize(r.title + ' ' + r.description));
  const densityMap = {};
  countFrequency(allWords).forEach(({ word, count }) => { densityMap[word] = count; });
  countFrequency(top3Words).forEach(({ word, count }) => { densityMap[word] = (densityMap[word] || 0) + count * 2; });
  const topDensityWords = Object.entries(densityMap)
    .sort((a, b) => b[1] - a[1]).slice(0, 20).map(([word]) => word);

  // Smart heading structure
  const { headings: bodyHeadings, faqItems } = buildSmartHeadings(
    keyword, topicClusters, google, bing, trends, aiMode, autocomplete, intent, pageAnalysis
  );

  // Prepend H1
  const headings = [{ level: 1, text: h1Text, rationale: 'Primary heading — mirrors SEO title pattern' }, ...bodyHeadings];

  // Internal linking suggestions (from topic clusters + related searches)
  const internalLinkIdeas = [];
  const seenLinks = new Set();
  seenLinks.add(keyword.toLowerCase());

  // From related searches (direct link opportunities)
  [...google.relatedSearches, ...bing.relatedSearches].forEach(rs => {
    const norm = rs.toLowerCase();
    if (!seenLinks.has(norm)) { seenLinks.add(norm); internalLinkIdeas.push(rs); }
  });
  // From trends queries
  if (trends) {
    trends.topQueries.forEach(t => {
      const norm = t.query.toLowerCase();
      if (!seenLinks.has(norm)) { seenLinks.add(norm); internalLinkIdeas.push(t.query); }
    });
  }
  // From autocomplete (non-question suggestions)
  autocomplete.filter(s => !s.includes('?')).forEach(s => {
    const norm = s.toLowerCase();
    if (!seenLinks.has(norm)) { seenLinks.add(norm); internalLinkIdeas.push(s); }
  });

  // Recommended resources from AI Mode references
  const aiResources = aiMode ? aiMode.references.map(ref => ({
    source: ref.source, domain: ref.domain, url: ref.url, title: ref.title,
  })) : [];

  // Competitor title analysis for display
  const competitorTitles = competitorAnalysis.top3Titles.map((t, i) => ({
    position: i + 1, title: t,
  }));

  // Topic cluster summary for display
  const topicSummary = topicClusters.slice(0, 15).map(c => ({
    topic: c.token,
    score: Math.round(c.score),
    sources: c.sources,
    sourceCount: c.sourceCount,
  }));

  return {
    suggestedUrl, metaTitle, metaDescription, h1Text,
    headings, faqItems, titlePatterns, topDensityWords,
    intent, internalLinkIdeas: internalLinkIdeas.slice(0, 15),
    aiResources: aiResources.slice(0, 15),
    competitorTitles, topicSummary,
  };
}

function generateImprovements(pageAnalysis, articleOutline, keyword) {
  if (!pageAnalysis) return [];

  const improvements = [];
  const kwLower = keyword.toLowerCase();

  // ---- Title Analysis ----
  if (pageAnalysis.title) {
    const currentTitle = pageAnalysis.title;
    if (!pageAnalysis.keywordUsage.titleHasKw) {
      improvements.push({
        area: 'Title',
        issue: `Current title "${currentTitle}" does not contain the target keyword "${keyword}"`,
        fix: `Suggested title: "${articleOutline.metaTitle}"`,
        impact: 'high',
      });
    } else if (currentTitle.length > 65) {
      improvements.push({
        area: 'Title',
        issue: `Title is ${currentTitle.length} chars (too long — may be truncated in SERPs)`,
        fix: `Suggested title: "${articleOutline.metaTitle}" (${articleOutline.metaTitle.length} chars)`,
        impact: 'medium',
      });
    } else {
      // Check if title matches the competitive pattern
      const topTitles = articleOutline.competitorTitles || [];
      if (topTitles.length > 0) {
        const topSim = topTitles.map(t => similarity(currentTitle.toLowerCase(), t.title.toLowerCase()));
        const maxSim = Math.max(...topSim);
        if (maxSim < 0.2) {
          improvements.push({
            area: 'Title',
            issue: `Title format differs significantly from top-ranking competitors`,
            fix: `Suggested: "${articleOutline.metaTitle}" (models top 3 SERP patterns)`,
            impact: 'medium',
          });
        }
      }
    }
  }

  // ---- Meta Description ----
  if (!pageAnalysis.metaDescription || pageAnalysis.metaDescription.length < 50) {
    improvements.push({
      area: 'Meta Description',
      issue: pageAnalysis.metaDescription ? `Description is only ${pageAnalysis.metaDescription.length} chars (too short)` : 'No meta description found',
      fix: `Suggested: "${articleOutline.metaDescription}"`,
      impact: 'high',
    });
  } else if (!pageAnalysis.keywordUsage.descHasKw) {
    improvements.push({
      area: 'Meta Description',
      issue: 'Meta description does not contain the target keyword',
      fix: `Suggested: "${articleOutline.metaDescription}"`,
      impact: 'medium',
    });
  }

  // ---- H1 Analysis ----
  if (pageAnalysis.h1.length === 0) {
    improvements.push({ area: 'H1', issue: 'No H1 heading found on the page', fix: `Add H1: "${articleOutline.h1Text}"`, impact: 'high' });
  } else if (!pageAnalysis.keywordUsage.h1HasKw) {
    improvements.push({ area: 'H1', issue: `H1 "${pageAnalysis.h1[0]}" doesn't contain the target keyword`, fix: `Suggested H1: "${articleOutline.h1Text}"`, impact: 'high' });
  }

  // ---- Content Depth ----
  if (pageAnalysis.wordCount < 800) {
    improvements.push({
      area: 'Content Depth',
      issue: `Page has only ${pageAnalysis.wordCount} words — significantly thinner than competing pages`,
      fix: 'Expand content to at least 1,200+ words covering the topic clusters identified in the outline',
      impact: 'high',
    });
  } else if (pageAnalysis.wordCount < 1200) {
    improvements.push({
      area: 'Content Depth',
      issue: `Page has ${pageAnalysis.wordCount} words — below the typical top-ranking page depth`,
      fix: 'Consider expanding to 1,500+ words by covering missing subtopics',
      impact: 'medium',
    });
  }

  // ---- Heading Structure ----
  const existingH2Count = pageAnalysis.h2 ? pageAnalysis.h2.length : 0;
  const suggestedH2Count = articleOutline.headings.filter(h => h.level === 2).length;
  if (existingH2Count < 3) {
    improvements.push({
      area: 'Heading Structure',
      issue: `Only ${existingH2Count} H2 headings found — weak content structure`,
      fix: `Expand to ${suggestedH2Count} H2 sections as shown in the recommended outline`,
      impact: 'high',
    });
  }

  // ---- Missing Subtopics (from topic clusters) ----
  if (pageAnalysis.missingTerms && pageAnalysis.missingTerms.length > 5) {
    // Find the most important missing terms (ones that appear in topic clusters)
    const topClusters = articleOutline.topicSummary || [];
    const importantMissing = pageAnalysis.missingTerms.filter(term =>
      topClusters.some(c => c.topic === term || c.topic.includes(term))
    );
    const otherMissing = pageAnalysis.missingTerms.filter(term => !importantMissing.includes(term));

    if (importantMissing.length > 0) {
      improvements.push({
        area: 'Missing Topics',
        issue: `${importantMissing.length} key subtopics are not covered that appear in top-ranking pages`,
        fix: `Add sections covering: ${importantMissing.slice(0, 8).join(', ')}`,
        impact: 'high',
      });
    }
    if (otherMissing.length > 3) {
      improvements.push({
        area: 'Semantic Coverage',
        issue: `Semantic coverage is ${pageAnalysis.semanticCoverage}% — ${otherMissing.length} related terms missing`,
        fix: `Naturally incorporate: ${otherMissing.slice(0, 8).join(', ')}`,
        impact: 'medium',
      });
    }
  }

  // ---- Keyword Density ----
  if (pageAnalysis.keywordUsage.kwDensity < 0.3) {
    improvements.push({
      area: 'Keyword Usage',
      issue: `Keyword density is only ${pageAnalysis.keywordUsage.kwDensity}% (${pageAnalysis.keywordUsage.kwCount} occurrences)`,
      fix: `Increase to 0.5-1.5% — add "${keyword}" naturally in key sections`,
      impact: 'medium',
    });
  } else if (pageAnalysis.keywordUsage.kwDensity > 3) {
    improvements.push({
      area: 'Keyword Usage',
      issue: `Keyword density is ${pageAnalysis.keywordUsage.kwDensity}% — potential over-optimization`,
      fix: 'Reduce keyword stuffing; use synonyms and related terms instead',
      impact: 'medium',
    });
  }

  // ---- Internal Linking ----
  if (pageAnalysis.internalLinks < 3) {
    improvements.push({
      area: 'Internal Links',
      issue: `Only ${pageAnalysis.internalLinks} internal links found`,
      fix: `Add internal links to related pages: ${articleOutline.internalLinkIdeas.slice(0, 4).join(', ')}`,
      impact: 'medium',
    });
  }

  // ---- FAQ opportunity ----
  if (articleOutline.faqItems.length > 0) {
    const existingHeadings = [...(pageAnalysis.h2 || []), ...(pageAnalysis.h3 || [])].map(h => h.toLowerCase());
    const hasFaq = existingHeadings.some(h => h.includes('faq') || h.includes('frequently asked'));
    if (!hasFaq) {
      improvements.push({
        area: 'FAQ Section',
        issue: 'No FAQ section found — missing featured snippet opportunity',
        fix: `Add FAQ with ${articleOutline.faqItems.length} questions from People Also Ask`,
        impact: 'medium',
      });
    }
  }

  // ---- External Links / Citations ----
  if (pageAnalysis.externalLinks < 2 && articleOutline.aiResources.length > 0) {
    improvements.push({
      area: 'Authority Signals',
      issue: `Only ${pageAnalysis.externalLinks} external links — weak E-E-A-T signals`,
      fix: `Add citations to authority sources: ${articleOutline.aiResources.slice(0, 3).map(r => r.domain).join(', ')}`,
      impact: 'low',
    });
  }

  // Sort by impact
  const impactOrder = { high: 0, medium: 1, low: 2 };
  improvements.sort((a, b) => impactOrder[a.impact] - impactOrder[b.impact]);

  return improvements;
}

// ---------------------------------------------------------------------------
// Main orchestrator
// ---------------------------------------------------------------------------

function generateContentBrief(keyword, location, rawData, sources, pageData) {
  // 1. Parse all data sources
  const google = parseGoogleItems(rawData.google);
  const autocomplete = sources.autocomplete ? parseAutocomplete(rawData.autocomplete) : [];
  const bing = sources.bing ? parseBingItems(rawData.bing) : { organicResults: [], relatedSearches: [], features: [] };
  const trends = sources.trends ? parseTrendsQueries(rawData.trends) : null;
  const aiMode = sources.aiMode ? parseAiMode(rawData.aiMode) : null;

  // 2. Analyze existing page if URL provided
  const serpDataForAnalysis = {
    organicResults: google.organicResults,
    paaQuestions: google.paaQuestions,
    relatedSearches: google.relatedSearches,
    trends,
  };
  const pageAnalysis = pageData ? analyzePageContent(pageData, keyword, serpDataForAnalysis) : null;

  // 3. Generate article outline
  const articleOutline = generateArticleOutline(
    keyword, google, bing, trends, aiMode, autocomplete, pageAnalysis
  );

  // 4. Generate improvements list (only if URL was provided)
  const improvements = generateImprovements(pageAnalysis, articleOutline, keyword);

  // 5. Assemble brief
  const brief = {
    keyword,
    location,
    generatedAt: new Date().toISOString(),
    sources,
    hasUrlAnalysis: !!pageAnalysis,

    // Section 1: Optimized Article / Full Outline
    article: {
      ...articleOutline,
      pageAnalysis,
    },

    // Section 2: What Did It Improve
    improvements,

    // Section 3: Raw SERP Data
    rawSerpData: {
      googleOrganic: google.organicResults,
      bingOrganic: bing.organicResults,
      bingFeatures: bing.features,
      paaQuestions: google.paaQuestions,
      relatedSearches: google.relatedSearches,
      bingRelatedSearches: bing.relatedSearches,
      autocomplete,
      trendsTop: trends ? trends.topQueries : [],
      trendsRising: trends ? trends.risingQueries : [],
      aiOverviewMarkdown: aiMode ? aiMode.markdown : null,
      aiReferences: aiMode ? aiMode.references : [],
      aiStructure: aiMode ? aiMode.structureAnalysis : null,
      featuredSnippets: google.featuredSnippets,
    },

    markdown: null,
  };

  brief.markdown = formatBriefMarkdown(brief);
  return brief;
}

// ---------------------------------------------------------------------------
// Markdown export
// ---------------------------------------------------------------------------

function formatBriefMarkdown(brief) {
  const lines = [];
  const a = brief.article;

  lines.push(`# Content Upgrade: "${brief.keyword}"`);
  lines.push(`**Location:** ${brief.location} | **Generated:** ${brief.generatedAt}`);
  lines.push('');

  // Section 1
  lines.push(`## 1. ${brief.hasUrlAnalysis ? 'Optimized Article' : 'Full Article Outline'}`);
  lines.push('');
  lines.push(`**SEO Title:** ${a.metaTitle} (${a.metaTitle.length} chars)`);
  lines.push(`**Meta Description:** ${a.metaDescription} (${a.metaDescription.length} chars)`);
  lines.push(`**Suggested URL:** \`${a.suggestedUrl}\``);
  lines.push(`**Search Intent:** ${a.intent.primary}`);
  lines.push('');

  if (a.competitorTitles && a.competitorTitles.length > 0) {
    lines.push('**Top Competitor Titles (what ranks #1-3):**');
    a.competitorTitles.forEach(ct => { lines.push(`  ${ct.position}. ${ct.title}`); });
    lines.push('');
  }

  if (a.topDensityWords.length > 0) {
    lines.push(`**Priority Keywords (SERP Density):** ${a.topDensityWords.join(', ')}`);
    lines.push('');
  }

  if (a.topicSummary && a.topicSummary.length > 0) {
    lines.push('**Topic Clusters (cross-source importance):**');
    a.topicSummary.slice(0, 10).forEach(t => {
      lines.push(`  - ${t.topic} (score: ${t.score}, sources: ${t.sources.join(', ')})`);
    });
    lines.push('');
  }

  lines.push('### Heading Structure');
  a.headings.forEach(h => {
    const indent = '  '.repeat(h.level - 1);
    const rationale = h.rationale ? ` *(${h.rationale})*` : '';
    lines.push(`${indent}- H${h.level}: ${h.text}${rationale}`);
  });
  lines.push('');

  if (a.faqItems.length > 0) {
    lines.push('### FAQ Section');
    a.faqItems.forEach((q, i) => { lines.push(`${i + 1}. ${q}`); });
    lines.push('');
  }

  if (a.internalLinkIdeas.length > 0) {
    lines.push('### Internal Linking Suggestions');
    a.internalLinkIdeas.forEach(l => { lines.push(`- ${l}`); });
    lines.push('');
  }

  if (a.aiResources.length > 0) {
    lines.push('### Recommended Resources (Based on Google AI Mode)');
    a.aiResources.forEach(r => { lines.push(`- [${r.title || r.source}](${r.url}) — ${r.domain}`); });
    lines.push('');
  }

  // Section 2 (only if URL was provided)
  if (brief.hasUrlAnalysis && brief.improvements.length > 0) {
    lines.push('## 2. What Needs Improvement');
    brief.improvements.forEach(imp => {
      const impactTag = imp.impact ? `[${imp.impact.toUpperCase()}]` : '';
      lines.push(`### ${impactTag} ${imp.area}`);
      lines.push(`- **Issue:** ${imp.issue}`);
      lines.push(`- **Fix:** ${imp.fix}`);
      lines.push('');
    });
  }

  // Section 3: Raw data summary
  lines.push(`## ${brief.hasUrlAnalysis ? '3' : '2'}. Raw SERP Data`);
  lines.push('');

  const rd = brief.rawSerpData;
  if (rd.googleOrganic.length > 0) {
    lines.push('### Google Top 10');
    rd.googleOrganic.forEach(r => { lines.push(`${r.position}. [${r.title}](${r.url}) — ${r.domain}`); });
    lines.push('');
  }
  if (rd.bingOrganic.length > 0) {
    lines.push('### Bing First Page');
    rd.bingOrganic.forEach(r => { lines.push(`${r.position}. [${r.title}](${r.url}) — ${r.domain}`); });
    lines.push('');
  }
  if (rd.paaQuestions.length > 0) {
    lines.push('### People Also Ask');
    rd.paaQuestions.forEach(q => { lines.push(`- ${q.question}`); });
    lines.push('');
  }
  if (rd.relatedSearches.length > 0) {
    lines.push('### People Also Search For');
    rd.relatedSearches.forEach(rs => { lines.push(`- ${rs}`); });
    lines.push('');
  }
  if (rd.trendsTop.length > 0) {
    lines.push('### Google Trends — Top Queries');
    rd.trendsTop.forEach(t => { lines.push(`- ${t.query} (${t.value})`); });
    lines.push('');
  }
  if (rd.trendsRising.length > 0) {
    lines.push('### Google Trends — Rising Queries');
    rd.trendsRising.forEach(t => { lines.push(`- ${t.query} (+${t.value}%)`); });
    lines.push('');
  }
  if (rd.aiOverviewMarkdown) {
    lines.push('### AI Mode Overview');
    lines.push('*(Truncated to 500 chars)*');
    lines.push(rd.aiOverviewMarkdown.substring(0, 500));
    lines.push('');
  }
  if (rd.aiReferences.length > 0) {
    lines.push('### AI Mode Cited Sources');
    rd.aiReferences.forEach(r => { lines.push(`- [${r.title || r.source}](${r.url}) — ${r.domain}`); });
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  STOP_WORDS,
  tokenize,
  countFrequency,
  extractDomain,
  parseGoogleItems,
  parseBingItems,
  parseAutocomplete,
  parseTrendsQueries,
  parseAiMode,
  analyzeAiStructure,
  analyzePageContent,
  extractQuestions,
  analyzeTitlePatterns,
  detectSearchIntent,
  analyzeCompetitorTitles,
  analyzeCompetitorDescriptions,
  buildTopicClusters,
  buildSmartHeadings,
  generateSmartTitle,
  generateSmartDescription,
  similarity,
  generateArticleOutline,
  generateImprovements,
  generateContentBrief,
  formatBriefMarkdown,
};
