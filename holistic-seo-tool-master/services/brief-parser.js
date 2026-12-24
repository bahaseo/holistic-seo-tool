/**
 * Brief Parser
 *
 * Parses a content brief (plain text) into structured JSON.
 * Generic — works with any brief that follows section-based formatting.
 */

// ── Regex patterns ───────────────────────────────────────────────────────────

const SECTION_RE      = /^SECTION\s+(\d+)\s*:\s*(.+)$/i;
const FIGMA_LAYOUT_RE = /^FIGMA\s+LAYOUT\s*:\s*(.+)$/i;
const VARIABLE_DEF_RE = /^\{([A-Z][A-Z0-9_]*)\}\s*=\s*(.*)$/;
const VARIABLE_USE_RE = /\{([A-Z][A-Z0-9_]*)\}/g;
const FAQ_RE          = /^FAQ\s+(\d+)\s*[\s:(]/i;
const FAQ_QUESTION_RE = /^(?:\*\*)?H3\s*:\s*(?:\*\*)?(.+?)(?:\*\*)?$/i;
const H2_RE           = /^(?:\*\*)?H2\s*:\s*(?:\*\*)?(.+?)(?:\*\*)?$/i;
const H1_RE           = /^(?:\*\*)?H1\s*:\s*(?:\*\*)?(.+?)(?:\*\*)?$/i;
const META_TITLE_RE   = /^Meta\s+[Tt]itle\s*:\s*"?(.+?)"?\s*$/i;
const META_DESC_RE    = /^Meta\s+[Dd]escription\s*:\s*"?(.+?)"?\s*$/i;
const SLUG_RE         = /^[Ss]lug\s*:\s*(.+)$/;
const CTA_BRACKET_RE  = /\[([^\]]+)\]/g;
const SERVICE_CARD_RE = /^(.+?)\s*[—–-]{1,3}\s*(.+)$/;
const BULLET_RE       = /^[\s]*[-•*]\s+(.+)$/;
const AI_NOTE_RE      = /^AI\s+Note\s*:/i;
const HEADING_MARKER  = /^#{1,3}\s+(.+)$/;

// ── Section boundary keywords (top-level blocks outside SECTION N:) ──────────

const TOP_LEVEL_BLOCKS = [
  'VARIABLES', 'VARIABLE DEFINITIONS',
  'FRONT MATTER', 'FRONTMATTER',
  'PAGE STRUCTURE',
  'WRITING RULES', 'WRITING STYLE GUIDELINES',
  'FIGMA MCP LAYOUT INSTRUCTIONS',
  'QUALITY CHECKLIST',
  'SCHEMA MARKUP',
  'DATA REQUIREMENTS',
  'OUTPUT FORMAT',
  'TARGET LOCATIONS',
  'SECTIONS REMOVED',
];

// ── Parser ───────────────────────────────────────────────────────────────────

function parseBrief(text) {
  const lines = text.split(/\r?\n/);

  const result = {
    variables: { fixed: {}, dynamic: {} },
    frontMatter: { metaTitle: '', metaDescription: '', slug: '' },
    sections: [],
    writingRules: { do: [], dont: [], tone: '' },
    figmaLayoutInstructions: '',
    qualityChecklist: [],
  };

  let currentBlock = null;   // top-level block name
  let currentSection = null; // current SECTION object
  let currentFaq = null;     // current FAQ item being built
  let inServiceCards = false;
  let currentCard = null;
  let varGroup = 'fixed';    // which variable group we're in
  let writingSubBlock = null; // 'do' | 'dont' | 'tone'

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    // Skip empty lines and horizontal rules
    if (line === '' || /^-{3,}$/.test(line)) continue;

    // ── Detect top-level block headers ──────────────────────────────────

    const upperLine = line.toUpperCase().replace(/[*#]/g, '').trim();

    // Check if this is a top-level block header
    const isTopBlock = TOP_LEVEL_BLOCKS.some(b => upperLine === b || upperLine.startsWith(b + ' '));
    if (isTopBlock) {
      // Flush any open section/FAQ
      flushFaq(currentSection, currentFaq);
      currentFaq = null;
      flushCard(currentSection, currentCard);
      currentCard = null;
      inServiceCards = false;

      currentBlock = upperLine.split(/\s/)[0]; // first word as key
      currentSection = null;

      // Detect variable sub-groups
      if (upperLine.includes('VARIABLE')) {
        currentBlock = 'VARIABLES';
        varGroup = 'fixed';
      }
      if (upperLine.includes('WRITING') || upperLine.includes('STYLE')) {
        currentBlock = 'WRITING';
        writingSubBlock = null;
      }
      if (upperLine.includes('QUALITY') || upperLine.includes('CHECKLIST')) {
        currentBlock = 'CHECKLIST';
      }
      if (upperLine.includes('FIGMA MCP') || upperLine.includes('LAYOUT INSTRUCTION')) {
        currentBlock = 'FIGMA_INSTRUCTIONS';
      }
      if (upperLine.includes('FRONT MATTER') || upperLine.includes('FRONTMATTER')) {
        currentBlock = 'FRONTMATTER';
      }
      continue;
    }

    // ── Detect SECTION N: ───────────────────────────────────────────────

    const sectionMatch = line.match(SECTION_RE);
    if (sectionMatch) {
      // Flush previous section's open items
      flushFaq(currentSection, currentFaq);
      currentFaq = null;
      flushCard(currentSection, currentCard);
      currentCard = null;
      inServiceCards = false;

      currentSection = {
        number: parseInt(sectionMatch[1], 10),
        name: sectionMatch[2].trim(),
        figmaLayout: '',
        heading: '',
        subtitle: '',
        content: '',
        ctas: [],
        serviceCards: [],
        faqs: [],
      };
      result.sections.push(currentSection);
      currentBlock = 'SECTION';
      continue;
    }

    // ── VARIABLES block ─────────────────────────────────────────────────

    if (currentBlock === 'VARIABLES') {
      // Detect sub-group labels
      const subLabel = line.toLowerCase().replace(/[*()]/g, '').trim();
      if (subLabel.includes('fixed') || subLabel.includes('same for all')) {
        varGroup = 'fixed';
        continue;
      }
      if (subLabel.includes('dynamic') || subLabel.includes('change per')) {
        varGroup = 'dynamic';
        continue;
      }

      // Parse variable definition
      const varMatch = line.match(VARIABLE_DEF_RE);
      if (varMatch) {
        const key = varMatch[1];
        const val = varMatch[2].trim();
        result.variables[varGroup][key] = val || null;
        continue;
      }

      // Also detect inline variable mentions like {VAR} without =
      const inlineVarMatch = line.match(/^\{([A-Z][A-Z0-9_]*)\}/);
      if (inlineVarMatch && !line.includes('=')) {
        result.variables[varGroup][inlineVarMatch[1]] = null;
        continue;
      }
      continue;
    }

    // ── FRONT MATTER block ──────────────────────────────────────────────

    if (currentBlock === 'FRONTMATTER') {
      const metaTitleMatch = line.match(META_TITLE_RE);
      if (metaTitleMatch) {
        result.frontMatter.metaTitle = metaTitleMatch[1].trim().replace(/"/g, '');
        continue;
      }
      const metaDescMatch = line.match(META_DESC_RE);
      if (metaDescMatch) {
        result.frontMatter.metaDescription = metaDescMatch[1].trim().replace(/"/g, '');
        continue;
      }
      const slugMatch = line.match(SLUG_RE);
      if (slugMatch) {
        result.frontMatter.slug = slugMatch[1].trim();
        continue;
      }
      continue;
    }

    // ── WRITING RULES block ─────────────────────────────────────────────

    if (currentBlock === 'WRITING') {
      const lowerLine = line.toLowerCase().replace(/[*#]/g, '').trim();
      if (lowerLine === 'do' || lowerLine === 'do:') {
        writingSubBlock = 'do';
        continue;
      }
      if (lowerLine === "don't" || lowerLine === "don't:" || lowerLine === 'dont' || lowerLine === 'dont:') {
        writingSubBlock = 'dont';
        continue;
      }
      if (lowerLine.startsWith('tone')) {
        writingSubBlock = 'tone';
        // Check if tone is on the same line
        const toneVal = line.replace(/^[Tt]one\s*:?\s*/i, '').trim();
        if (toneVal) result.writingRules.tone = toneVal;
        continue;
      }

      const bulletMatch = line.match(BULLET_RE);
      if (bulletMatch && writingSubBlock === 'do') {
        result.writingRules.do.push(bulletMatch[1]);
      } else if (bulletMatch && writingSubBlock === 'dont') {
        result.writingRules.dont.push(bulletMatch[1]);
      } else if (writingSubBlock === 'tone' && line) {
        result.writingRules.tone += (result.writingRules.tone ? ' ' : '') + line;
      }
      continue;
    }

    // ── QUALITY CHECKLIST block ─────────────────────────────────────────

    if (currentBlock === 'CHECKLIST') {
      const cleaned = line.replace(/^[\s✅☐☑•\-*]+/, '').trim();
      if (cleaned) result.qualityChecklist.push(cleaned);
      continue;
    }

    // ── FIGMA INSTRUCTIONS block ────────────────────────────────────────

    if (currentBlock === 'FIGMA_INSTRUCTIONS') {
      result.figmaLayoutInstructions += line + '\n';
      continue;
    }

    // ── Inside a SECTION ────────────────────────────────────────────────

    if (currentBlock === 'SECTION' && currentSection) {

      // Skip AI Notes
      if (AI_NOTE_RE.test(line)) continue;

      // Figma layout hint
      const figmaMatch = line.match(FIGMA_LAYOUT_RE);
      if (figmaMatch) {
        currentSection.figmaLayout = figmaMatch[1].trim();
        continue;
      }

      // H1 heading
      const h1Match = line.match(H1_RE);
      if (h1Match) {
        currentSection.heading = h1Match[1].trim().replace(/\*\*/g, '');
        continue;
      }

      // H2 heading
      const h2Match = line.match(H2_RE);
      if (h2Match) {
        currentSection.heading = h2Match[1].trim().replace(/\*\*/g, '');
        continue;
      }

      // Markdown heading
      const mdHeadingMatch = line.match(HEADING_MARKER);
      if (mdHeadingMatch && !currentSection.heading) {
        currentSection.heading = mdHeadingMatch[1].trim();
        continue;
      }

      // Subtitle detection
      const subtitleLower = line.toLowerCase();
      if (subtitleLower.startsWith('subtitle')) {
        const subVal = line.replace(/^[Ss]ubtitle\s*[\(:]\s*/i, '').replace(/[):]$/, '').trim();
        if (subVal && subVal.length > 10) {
          currentSection.subtitle = subVal;
        }
        continue;
      }

      // CTA detection
      const ctaMatches = [...line.matchAll(CTA_BRACKET_RE)];
      if (ctaMatches.length > 0 && (line.toLowerCase().includes('cta') || line.startsWith('['))) {
        ctaMatches.forEach(m => {
          const ctaText = m[1].trim();
          if (ctaText && !currentSection.ctas.includes(ctaText)) {
            currentSection.ctas.push(ctaText);
          }
        });
        continue;
      }

      // FAQ detection
      const faqMatch = line.match(FAQ_RE);
      if (faqMatch) {
        flushFaq(currentSection, currentFaq);
        currentFaq = { question: '', answer: '' };
        inServiceCards = false;
        // Check if question is on the same line after the FAQ N: marker
        const afterMarker = line.replace(FAQ_RE, '').trim();
        if (afterMarker) {
          currentFaq.question = afterMarker.replace(/\*\*/g, '').replace(/`/g, '');
        }
        continue;
      }

      // Inside a FAQ: collect question and answer
      if (currentFaq) {
        const h3Match = line.match(FAQ_QUESTION_RE);
        if (h3Match) {
          currentFaq.question = h3Match[1].trim().replace(/\*\*/g, '').replace(/`/g, '');
          continue;
        }

        // If question is in backticks or bold on its own line
        const backtickQ = line.match(/^`(.+)`$/);
        if (backtickQ && !currentFaq.question) {
          currentFaq.question = backtickQ[1].trim();
          continue;
        }

        // Content lines → answer
        if (line.toLowerCase().startsWith('answer') || line.toLowerCase().startsWith('content')) {
          const ansVal = line.replace(/^(?:Answer|Content)\s*[\(:]\s*/i, '').replace(/[):]$/, '').trim();
          if (ansVal.length > 10) currentFaq.answer += ansVal + ' ';
          continue;
        }

        // Bullet points or regular text as answer content
        const bullet = line.match(BULLET_RE);
        if (bullet) {
          currentFaq.answer += bullet[1] + ' ';
          continue;
        }

        // Skip labels like "Example:", "Keyword target:", etc.
        if (/^(Example|Keyword|Statistics|Customization)/i.test(line)) continue;

        // Quoted text as answer
        const quoted = line.match(/^"(.+)"$/);
        if (quoted) {
          currentFaq.answer += quoted[1] + ' ';
          continue;
        }

        // Regular sentence → answer (if it looks like content, not a label)
        if (line.length > 20 && /[a-z]/.test(line)) {
          currentFaq.answer += line.replace(/\*\*/g, '') + ' ';
        }
        continue;
      }

      // Service card detection (line with em-dash separator)
      const cardMatch = line.match(SERVICE_CARD_RE);
      if (cardMatch && cardMatch[1].length < 60 && cardMatch[2].length > 10) {
        flushCard(currentSection, currentCard);
        inServiceCards = true;
        currentCard = {
          name: cardMatch[1].replace(/\*\*/g, '').trim(),
          description: cardMatch[2].replace(/\*\*/g, '').trim(),
          bullets: [],
        };
        continue;
      }

      // Bullets inside a service card
      if (inServiceCards && currentCard) {
        const bullet = line.match(BULLET_RE);
        if (bullet) {
          currentCard.bullets.push(bullet[1]);
          continue;
        }
        // If it's not a bullet and not empty, might be continuation or new content
        if (line.length > 5 && !line.startsWith('**') && !/^Service Cards/i.test(line)) {
          // Flush card if this looks like a new block
          if (line.match(SERVICE_CARD_RE)) {
            flushCard(currentSection, currentCard);
            const newCardMatch = line.match(SERVICE_CARD_RE);
            currentCard = {
              name: newCardMatch[1].replace(/\*\*/g, '').trim(),
              description: newCardMatch[2].replace(/\*\*/g, '').trim(),
              bullets: [],
            };
            continue;
          }
        }
      }

      // Skip known label-only lines
      if (/^(Service Cards|Content|Display|Driving|Statistics|Include)/i.test(line) && line.length < 80) {
        continue;
      }

      // Regular content line
      if (line.length > 5) {
        // Clean up bold markers and label prefixes
        let cleaned = line.replace(/\*\*/g, '');
        // Remove "Content:" prefix
        cleaned = cleaned.replace(/^Content\s*[\(:]\s*/i, '').trim();
        if (cleaned.length > 5) {
          currentSection.content += cleaned + '\n';
        }
      }
    }
  }

  // Flush any remaining open items
  flushFaq(currentSection, currentFaq);
  flushCard(currentSection, currentCard);

  // ── Auto-detect variables from all text ─────────────────────────────────

  const allText = JSON.stringify(result);
  const detectedVars = new Set();
  let varUseMatch;
  while ((varUseMatch = VARIABLE_USE_RE.exec(allText)) !== null) {
    detectedVars.add(varUseMatch[1]);
  }
  // Add any that weren't explicitly declared
  for (const v of detectedVars) {
    if (!result.variables.fixed[v] && !result.variables.dynamic[v]) {
      result.variables.dynamic[v] = null;
    }
  }

  // ── Trim content strings ────────────────────────────────────────────────

  for (const section of result.sections) {
    section.content = section.content.trim();
    section.subtitle = (section.subtitle || '').trim();
    for (const faq of section.faqs) {
      faq.answer = faq.answer.trim();
    }
  }

  result.figmaLayoutInstructions = result.figmaLayoutInstructions.trim();

  return result;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function flushFaq(section, faq) {
  if (section && faq && faq.question) {
    section.faqs.push({
      question: faq.question.trim(),
      answer: faq.answer.trim(),
    });
  }
}

function flushCard(section, card) {
  if (section && card && card.name) {
    section.serviceCards.push({
      name: card.name,
      description: card.description || '',
      bullets: card.bullets || [],
    });
  }
}

module.exports = { parseBrief };
