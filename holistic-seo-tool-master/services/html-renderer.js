/**
 * HTML Renderer
 *
 * Converts a parsed brief + brand kit + filled variables into a
 * fully standalone HTML page (inline CSS, no external dependencies).
 * The output is suitable for Figma MCP capture.
 */

// ── Defaults ─────────────────────────────────────────────────────────────────

const DEFAULT_BRAND = {
  name: 'Brand',
  url: '',
  logoB64: null,
  colors: {
    primary:    '#2C5F7C',
    secondary:  '#1B3A4D',
    accent:     '#E8A838',
    background: '#FFFFFF',
    text:       '#333333',
  },
  fonts: {
    heading: 'Georgia, serif',
    body: "'Segoe UI', -apple-system, sans-serif",
  },
};

// ── Main renderer ────────────────────────────────────────────────────────────

function renderLandingPage(parsed, brandKit, variables) {
  const brand = mergeBrand(DEFAULT_BRAND, brandKit || {});
  const filename = `brief-${Date.now()}.html`;

  // Substitute variables in all text
  const sub = (text) => substituteVariables(text, variables || {});

  const metaTitle = sub(parsed.frontMatter.metaTitle || brand.name);
  const metaDesc  = sub(parsed.frontMatter.metaDescription || '');

  // Render sections
  const sectionsHtml = parsed.sections.map(section => {
    const layout = resolveLayout(section.figmaLayout);
    return renderSection(section, brand, sub, layout);
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(metaTitle)}</title>
  <meta name="description" content="${esc(metaDesc)}">
  <style>
${generateCSS(brand)}
  </style>
</head>
<body>
  ${renderHeader(brand, sub)}
  <main>
    ${sectionsHtml}
  </main>
  ${renderFooter(brand, sub)}
</body>
</html>`;

  return { html, filename };
}

// ── Brand merging ────────────────────────────────────────────────────────────

function mergeBrand(defaults, overrides) {
  return {
    name:    overrides.name || defaults.name,
    url:     overrides.url  || defaults.url,
    logoB64: overrides.logoB64 || defaults.logoB64,
    colors: { ...defaults.colors, ...(overrides.colors || {}) },
    fonts:  { ...defaults.fonts,  ...(overrides.fonts || {}) },
  };
}

// ── Variable substitution ────────────────────────────────────────────────────

function substituteVariables(text, variables) {
  if (!text) return '';
  return text.replace(/\{([A-Z][A-Z0-9_]*)\}/g, (match, key) => {
    return (variables[key] !== undefined && variables[key] !== null)
      ? variables[key]
      : match;
  });
}

// ── Layout resolution ────────────────────────────────────────────────────────

function resolveLayout(figmaLayoutHint) {
  if (!figmaLayoutHint) return 'default';
  const hint = figmaLayoutHint.toLowerCase();
  if (hint.includes('hero') || hint.includes('full-width'))   return 'hero';
  if (hint.includes('grid'))                                    return 'grid';
  if (hint.includes('split'))                                   return 'split';
  if (hint.includes('accordion') || hint.includes('faq'))       return 'accordion';
  if (hint.includes('cta') || hint.includes('banner'))          return 'cta-banner';
  if (hint.includes('icon') || hint.includes('list'))           return 'icon-list';
  return 'default';
}

// ── Section renderers ────────────────────────────────────────────────────────

function renderSection(section, brand, sub, layout) {
  switch (layout) {
    case 'hero':       return renderHero(section, brand, sub);
    case 'grid':       return renderGrid(section, brand, sub);
    case 'split':      return renderSplit(section, brand, sub);
    case 'accordion':  return renderAccordion(section, brand, sub);
    case 'cta-banner': return renderCtaBanner(section, brand, sub);
    case 'icon-list':  return renderIconList(section, brand, sub);
    default:           return renderDefault(section, brand, sub);
  }
}

// ── HERO section ─────────────────────────────────────────────────────────────

function renderHero(section, brand, sub) {
  const heading  = sub(section.heading);
  const subtitle = sub(section.subtitle || section.content);
  const ctas     = section.ctas.map(c => sub(c));

  const ctaHtml = ctas.map(c =>
    `<a href="#" class="cta-btn">${esc(c)}</a>`
  ).join('');

  return `
  <section class="hero-section">
    <div class="hero-content">
      <h1>${esc(heading)}</h1>
      ${subtitle ? `<p class="hero-subtitle">${esc(truncate(subtitle, 300))}</p>` : ''}
      ${ctaHtml ? `<div class="cta-group">${ctaHtml}</div>` : ''}
    </div>
  </section>`;
}

// ── GRID section (service cards) ─────────────────────────────────────────────

function renderGrid(section, brand, sub) {
  const heading = sub(section.heading);
  const cards = section.serviceCards.length > 0
    ? section.serviceCards
    : extractCardsFromContent(section.content);

  const cardsHtml = cards.map((card, i) => {
    const iconLetter = card.name.charAt(0).toUpperCase();
    const desc = sub(card.description || '');
    const bullets = (card.bullets || []).map(b =>
      `<li>${esc(sub(b))}</li>`
    ).join('');

    return `
      <div class="service-card">
        <div class="card-icon">${iconLetter}</div>
        <h3>${esc(sub(card.name))}</h3>
        <p>${esc(truncate(desc, 150))}</p>
        ${bullets ? `<ul>${bullets}</ul>` : ''}
      </div>`;
  }).join('');

  return `
  <section class="grid-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      <div class="cards-grid">
        ${cardsHtml}
      </div>
    </div>
  </section>`;
}

// ── ICON LIST section (trust signals / why choose) ───────────────────────────

function renderIconList(section, brand, sub) {
  const heading = sub(section.heading);
  const items = extractBullets(section.content);

  const itemsHtml = items.map(item => `
    <div class="trust-item">
      <span class="trust-check">&#10003;</span>
      <span>${esc(sub(item))}</span>
    </div>
  `).join('');

  return `
  <section class="icon-list-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      <div class="trust-grid">
        ${itemsHtml}
      </div>
    </div>
  </section>`;
}

// ── SPLIT section (directions + map) ─────────────────────────────────────────

function renderSplit(section, brand, sub) {
  const heading = sub(section.heading);
  const content = sub(section.content);

  // Split content into paragraphs / numbered list
  const lines = content.split('\n').filter(l => l.trim());
  let contentHtml = '';
  let inOl = false;

  for (const line of lines) {
    const numMatch = line.match(/^\d+[\.\)]\s*(.+)/);
    if (numMatch) {
      if (!inOl) { contentHtml += '<ol>'; inOl = true; }
      contentHtml += `<li>${esc(numMatch[1])}</li>`;
    } else {
      if (inOl) { contentHtml += '</ol>'; inOl = false; }
      contentHtml += `<p>${esc(line)}</p>`;
    }
  }
  if (inOl) contentHtml += '</ol>';

  return `
  <section class="split-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      <div class="split-layout">
        <div class="split-text">
          ${contentHtml}
        </div>
        <div class="split-media">
          <div class="map-placeholder">
            <span>&#128205;</span>
            <p>Google Map Embed</p>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

// ── ACCORDION section (FAQs) ─────────────────────────────────────────────────

function renderAccordion(section, brand, sub) {
  const heading = sub(section.heading);
  const faqs = section.faqs;

  const faqsHtml = faqs.map(faq => `
    <details class="faq-item">
      <summary>${esc(sub(faq.question))}</summary>
      <div class="faq-answer">
        <p>${esc(sub(faq.answer))}</p>
      </div>
    </details>
  `).join('');

  return `
  <section class="accordion-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      <div class="faq-list">
        ${faqsHtml}
      </div>
    </div>
  </section>`;
}

// ── CTA BANNER section ───────────────────────────────────────────────────────

function renderCtaBanner(section, brand, sub) {
  const heading = sub(section.heading);
  const content = sub(section.content);
  const ctas    = section.ctas.map(c => sub(c));

  const ctaHtml = ctas.map(c =>
    `<a href="#" class="cta-btn cta-btn-light">${esc(c)}</a>`
  ).join('');

  return `
  <section class="cta-banner-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      ${content ? `<p>${esc(truncate(content, 200))}</p>` : ''}
      ${ctaHtml ? `<div class="cta-group">${ctaHtml}</div>` : ''}
    </div>
  </section>`;
}

// ── DEFAULT section ──────────────────────────────────────────────────────────

function renderDefault(section, brand, sub) {
  const heading = sub(section.heading);
  const content = sub(section.content);

  // Check if section has service cards or FAQs — render them
  if (section.serviceCards.length > 0) {
    return renderGrid(section, brand, sub);
  }
  if (section.faqs.length > 0) {
    return renderAccordion(section, brand, sub);
  }

  // Check content for bullets
  const items = extractBullets(content);
  if (items.length >= 3) {
    return renderIconList(section, brand, sub);
  }

  // Plain content
  const paragraphs = content.split('\n').filter(l => l.trim()).map(l =>
    `<p>${esc(l)}</p>`
  ).join('');

  return `
  <section class="default-section">
    <div class="container">
      <h2>${esc(heading)}</h2>
      ${paragraphs}
    </div>
  </section>`;
}

// ── Header & Footer ──────────────────────────────────────────────────────────

function renderHeader(brand, sub) {
  const logoHtml = brand.logoB64
    ? `<img src="${brand.logoB64}" alt="${esc(brand.name)} logo" class="header-logo">`
    : `<span class="header-brand-name">${esc(brand.name)}</span>`;

  return `
  <header class="site-header">
    <div class="container header-inner">
      ${logoHtml}
      <nav class="header-nav">
        <a href="#" class="header-link">Services</a>
        <a href="#" class="header-link">About</a>
        <a href="#" class="header-link">Contact</a>
        <a href="#" class="cta-btn cta-btn-sm">Book Consultation</a>
      </nav>
    </div>
  </header>`;
}

function renderFooter(brand, sub) {
  return `
  <footer class="site-footer">
    <div class="container footer-inner">
      <p>&copy; ${new Date().getFullYear()} ${esc(brand.name)}. All rights reserved.</p>
      ${brand.url ? `<p><a href="https://${esc(brand.url)}">${esc(brand.url)}</a></p>` : ''}
    </div>
  </footer>`;
}

// ── CSS generation ───────────────────────────────────────────────────────────

function generateCSS(brand) {
  const c = brand.colors;
  const f = brand.fonts;

  return `
    :root {
      --primary: ${c.primary};
      --secondary: ${c.secondary};
      --accent: ${c.accent};
      --bg: ${c.background};
      --text: ${c.text};
      --font-heading: ${f.heading};
      --font-body: ${f.body};
    }

    * { margin: 0; padding: 0; box-sizing: border-box; }

    body {
      font-family: var(--font-body);
      color: var(--text);
      background: var(--bg);
      line-height: 1.6;
    }

    .container {
      max-width: 1200px;
      margin: 0 auto;
      padding: 0 24px;
    }

    h1, h2, h3 {
      font-family: var(--font-heading);
      color: var(--primary);
      line-height: 1.2;
    }

    h1 { font-size: 2.8rem; margin-bottom: 16px; }
    h2 { font-size: 2rem; margin-bottom: 24px; }
    h3 { font-size: 1.25rem; margin-bottom: 8px; }

    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }

    /* ── Header ──────────────────────────────── */
    .site-header {
      background: var(--primary);
      padding: 16px 0;
      position: sticky;
      top: 0;
      z-index: 100;
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .header-logo {
      max-height: 48px;
      width: auto;
    }
    .header-brand-name {
      font-family: var(--font-heading);
      font-size: 1.5rem;
      font-weight: 700;
      color: #fff;
    }
    .header-nav {
      display: flex;
      align-items: center;
      gap: 24px;
    }
    .header-link {
      color: rgba(255,255,255,0.85);
      font-size: 0.95rem;
      font-weight: 500;
    }
    .header-link:hover { color: #fff; text-decoration: none; }

    /* ── CTA Buttons ─────────────────────────── */
    .cta-btn {
      display: inline-block;
      padding: 14px 32px;
      background: var(--accent);
      color: #fff;
      font-weight: 700;
      font-size: 1rem;
      border-radius: 8px;
      text-decoration: none;
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .cta-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 16px rgba(0,0,0,0.2);
      text-decoration: none;
    }
    .cta-btn-sm {
      padding: 10px 20px;
      font-size: 0.9rem;
    }
    .cta-btn-light {
      background: #fff;
      color: var(--primary);
    }
    .cta-group {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      margin-top: 24px;
    }

    /* ── Hero ─────────────────────────────────── */
    .hero-section {
      background: linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%);
      color: #fff;
      padding: 80px 24px;
      text-align: center;
    }
    .hero-content {
      max-width: 800px;
      margin: 0 auto;
    }
    .hero-section h1 {
      color: #fff;
      font-size: 3rem;
      margin-bottom: 20px;
    }
    .hero-subtitle {
      font-size: 1.15rem;
      opacity: 0.9;
      line-height: 1.7;
      max-width: 680px;
      margin: 0 auto;
    }

    /* ── Grid (Service Cards) ────────────────── */
    .grid-section {
      padding: 64px 0;
      background: #f8f9fa;
    }
    .grid-section h2 {
      text-align: center;
      margin-bottom: 40px;
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 24px;
    }
    .service-card {
      background: #fff;
      border-radius: 12px;
      padding: 28px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.06);
      border-left: 4px solid var(--accent);
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .service-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 6px 20px rgba(0,0,0,0.1);
    }
    .card-icon {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--accent);
      color: #fff;
      font-family: var(--font-heading);
      font-size: 1.4rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 16px;
    }
    .service-card h3 {
      color: var(--primary);
      margin-bottom: 8px;
    }
    .service-card p {
      font-size: 0.95rem;
      color: #555;
      margin-bottom: 12px;
    }
    .service-card ul {
      list-style: none;
      padding: 0;
    }
    .service-card ul li {
      font-size: 0.9rem;
      color: #666;
      padding: 4px 0 4px 18px;
      position: relative;
    }
    .service-card ul li::before {
      content: '\\2713';
      color: var(--accent);
      font-weight: 700;
      position: absolute;
      left: 0;
    }

    /* ── Icon List (Trust Signals) ───────────── */
    .icon-list-section {
      padding: 64px 0;
    }
    .icon-list-section h2 {
      text-align: center;
      margin-bottom: 40px;
    }
    .trust-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 20px;
      max-width: 900px;
      margin: 0 auto;
    }
    .trust-item {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 16px;
      border-radius: 8px;
      background: #f8f9fa;
    }
    .trust-check {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--accent);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.9rem;
      flex-shrink: 0;
    }

    /* ── Split (Directions + Map) ────────────── */
    .split-section {
      padding: 64px 0;
      background: #f8f9fa;
    }
    .split-layout {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      align-items: start;
    }
    .split-text p { margin-bottom: 12px; }
    .split-text ol {
      padding-left: 24px;
      margin: 16px 0;
    }
    .split-text ol li {
      padding: 8px 0;
      font-size: 0.95rem;
    }
    .map-placeholder {
      background: #e9ecef;
      border-radius: 12px;
      height: 360px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: #888;
      font-size: 1rem;
      border: 2px dashed #ccc;
    }
    .map-placeholder span { font-size: 3rem; margin-bottom: 8px; }

    /* ── Accordion (FAQ) ─────────────────────── */
    .accordion-section {
      padding: 64px 0;
    }
    .accordion-section h2 {
      text-align: center;
      margin-bottom: 40px;
    }
    .faq-list {
      max-width: 800px;
      margin: 0 auto;
    }
    .faq-item {
      border: 1px solid #e0e0e0;
      border-radius: 8px;
      margin-bottom: 12px;
      overflow: hidden;
    }
    .faq-item summary {
      padding: 18px 24px;
      font-weight: 600;
      font-size: 1.05rem;
      cursor: pointer;
      background: #fff;
      color: var(--primary);
      transition: background 0.15s;
      list-style: none;
    }
    .faq-item summary::-webkit-details-marker { display: none; }
    .faq-item summary::before {
      content: '+';
      font-size: 1.3rem;
      font-weight: 700;
      color: var(--accent);
      margin-right: 12px;
    }
    .faq-item[open] summary::before { content: '\\2212'; }
    .faq-item summary:hover { background: #f8f9fa; }
    .faq-answer {
      padding: 16px 24px 20px;
      background: #fafafa;
      border-top: 1px solid #eee;
    }
    .faq-answer p {
      font-size: 0.95rem;
      line-height: 1.7;
      color: #555;
    }

    /* ── CTA Banner ──────────────────────────── */
    .cta-banner-section {
      background: linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%);
      color: #fff;
      text-align: center;
      padding: 64px 24px;
    }
    .cta-banner-section h2 {
      color: #fff;
      margin-bottom: 16px;
    }
    .cta-banner-section p {
      font-size: 1.1rem;
      opacity: 0.9;
      max-width: 600px;
      margin: 0 auto;
    }

    /* ── Default Section ─────────────────────── */
    .default-section {
      padding: 64px 0;
    }
    .default-section p {
      margin-bottom: 16px;
      font-size: 1rem;
      line-height: 1.7;
    }

    /* ── Footer ──────────────────────────────── */
    .site-footer {
      background: var(--secondary);
      color: rgba(255,255,255,0.7);
      padding: 32px 0;
      text-align: center;
      font-size: 0.9rem;
    }
    .footer-inner p { margin: 4px 0; }
    .site-footer a { color: var(--accent); }

    /* ── Responsive ──────────────────────────── */
    @media (max-width: 768px) {
      h1 { font-size: 2rem; }
      .hero-section { padding: 48px 16px; }
      .hero-section h1 { font-size: 2.2rem; }
      .split-layout { grid-template-columns: 1fr; }
      .cards-grid { grid-template-columns: 1fr; }
      .header-nav { gap: 12px; }
      .header-link { display: none; }
    }
  `;
}

// ── Utility functions ────────────────────────────────────────────────────────

function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(text, max) {
  if (!text || text.length <= max) return text;
  return text.substring(0, max).replace(/\s\S*$/, '') + '...';
}

function extractBullets(content) {
  if (!content) return [];
  return content.split('\n')
    .map(l => l.trim())
    .filter(l => /^[-•*]\s+/.test(l) || /^[A-Z]/.test(l))
    .map(l => l.replace(/^[-•*]\s+/, '').trim())
    .filter(l => l.length > 5 && l.length < 200);
}

function extractCardsFromContent(content) {
  if (!content) return [];
  const cards = [];
  const lines = content.split('\n').filter(l => l.trim());
  for (const line of lines) {
    const match = line.match(/^(.+?)\s*[—–-]{1,3}\s*(.+)$/);
    if (match && match[1].length < 60) {
      cards.push({
        name: match[1].trim(),
        description: match[2].trim(),
        bullets: [],
      });
    }
  }
  return cards;
}

module.exports = { renderLandingPage };
