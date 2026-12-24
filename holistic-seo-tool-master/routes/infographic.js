const express = require('express');
const router  = express.Router();
const { spawn } = require('child_process');
const path = require('path');
const fs   = require('fs');
const os   = require('os');

const SKILL_DIR   = path.join(__dirname, '..', 'infographic-skill');
const OUTPUT_DIR  = path.join(__dirname, '..', 'infographic-output');
const BRAND_PATH  = path.join(SKILL_DIR, 'config', 'brand.json');
const GENERATE_PY = path.join(SKILL_DIR, 'generate.py');

// Ensure output directory exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

/**
 * Build a merged brand config from the default brand.json + UI overrides.
 * Writes the result to a temp file and returns its path.
 * Returns BRAND_PATH unchanged if no overrides are provided.
 */
function buildBrandFile(overrides) {
  if (!overrides) return { brandFile: BRAND_PATH, tempFiles: [] };

  const tempFiles = [];
  const base = JSON.parse(fs.readFileSync(BRAND_PATH, 'utf8'));

  const { name, url, primary, accent, cta, logoB64 } = overrides;

  // Apply color overrides
  if (primary) base.colors.primary = primary;
  if (accent) {
    base.colors.accent       = accent;
    base.colors.accent_light = accent;
  }

  // Apply site overrides
  if (name) base.site.name = name;
  if (url)  base.site.url  = url;
  if (cta) {
    base.site.cta      = cta;
    base.site.cta_dark = cta;
  }

  // Handle logo upload (base64 data URL -> temp file)
  if (logoB64 && logoB64.startsWith('data:image')) {
    const matches = logoB64.match(/^data:image\/(jpeg|jpg|png);base64,(.+)$/);
    if (matches) {
      const ext      = matches[1] === 'jpeg' ? 'jpg' : matches[1];
      const buffer   = Buffer.from(matches[2], 'base64');
      const logoTemp = path.join(os.tmpdir(), `ig-logo-${Date.now()}.${ext}`);
      fs.writeFileSync(logoTemp, buffer);
      base.logo.path = logoTemp;
      tempFiles.push(logoTemp);
    }
  }

  // Write merged brand to temp file
  const brandTemp = path.join(os.tmpdir(), `ig-brand-${Date.now()}.json`);
  fs.writeFileSync(brandTemp, JSON.stringify(base, null, 2), 'utf8');
  tempFiles.push(brandTemp);

  return { brandFile: brandTemp, tempFiles };
}

/** Clean up temp files after generation */
function cleanupTemp(tempFiles) {
  for (const f of tempFiles) {
    try { fs.unlinkSync(f); } catch (_) {}
  }
}

/** Clear the output directory before each run */
function clearOutputDir() {
  try {
    const existing = fs.readdirSync(OUTPUT_DIR);
    for (const f of existing) {
      fs.unlinkSync(path.join(OUTPUT_DIR, f));
    }
  } catch (_) {}
}

/** Collect generated image files from output dir */
function collectImages() {
  return fs.readdirSync(OUTPUT_DIR)
    .filter(f => f.endsWith('.png') || f.endsWith('.webp') || f.endsWith('.avif'))
    .map(f => ({
      filename: f,
      url: `/infographic-output/${f}`,
      size_kb: Math.round(fs.statSync(path.join(OUTPUT_DIR, f)).size / 1024),
    }));
}

/** Spawn Python generate.py and return a Promise resolving with { code, stdout, stderr } */
function runPython(extraArgs, brandFile) {
  return new Promise((resolve) => {
    const args = [
      GENERATE_PY,
      ...extraArgs,
      '--brand', brandFile,
      '--output', OUTPUT_DIR,
      '--format', 'png',
    ];

    const proc = spawn('python', args, {
      cwd: SKILL_DIR,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', d => { stdout += d.toString('utf8'); });
    proc.stderr.on('data', d => { stderr += d.toString('utf8'); });
    proc.on('close', code => resolve({ code, stdout, stderr }));
  });
}

// ── POST /api/infographic/generate  (URL mode) ────────────────────────────
router.post('/generate', async (req, res) => {
  const { url, maxImages = 2, brand: brandOverrides } = req.body;

  if (!url) return res.status(400).json({ error: 'url is required' });

  clearOutputDir();

  const { brandFile, tempFiles } = buildBrandFile(brandOverrides);
  const { code, stdout, stderr } = await runPython(
    ['--url', url, '--max-images', String(maxImages)],
    brandFile
  );
  cleanupTemp(tempFiles);

  if (code !== 0) {
    const msg = stderr || stdout || 'Python script failed';
    if (msg.includes('403')) {
      return res.status(422).json({
        error: '403 - Site blocked automated access. Paste the article text instead.',
        detail: msg,
      });
    }
    return res.status(500).json({ error: 'Generation failed', detail: msg });
  }

  return res.json({ ok: true, images: collectImages(), log: stdout });
});

// ── POST /api/infographic/generate-text  (paste mode) ────────────────────
router.post('/generate-text', async (req, res) => {
  const { text, maxImages = 2, brand: brandOverrides } = req.body;

  if (!text || text.trim().length < 50) {
    return res.status(400).json({ error: 'Provide at least 50 characters of article text' });
  }

  clearOutputDir();

  const { brandFile, tempFiles } = buildBrandFile(brandOverrides);
  const { code, stdout, stderr } = await runPython(
    ['--text', text, '--max-images', String(maxImages)],
    brandFile
  );
  cleanupTemp(tempFiles);

  if (code !== 0) {
    return res.status(500).json({ error: 'Generation failed', detail: stderr || stdout });
  }

  return res.json({ ok: true, images: collectImages(), log: stdout });
});

module.exports = router;
