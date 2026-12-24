/**
 * Google Ads OAuth setup — runs inside the main server on port 4000.
 *
 * Step 1: Visit http://localhost:4000/api/google-ads/auth
 * Step 2: Sign in with your Google Ads account
 * Step 3: Refresh token auto-saved to .env — done!
 */

const express = require('express');
const { google } = require('googleapis');
const fs   = require('fs');
const path = require('path');

const router = express.Router();

const CLIENT_SECRET_FILE = path.join(
  __dirname, '..',
  'client_secret_739410604544-elf35ij3v0riujg6kgb258g2vefctent.apps.googleusercontent.com.json'
);
const ENV_FILE     = path.join(__dirname, '..', '.env');
const REDIRECT_URI = 'http://localhost:4000/api/google-ads/oauth2callback';
const SCOPES       = ['https://www.googleapis.com/auth/adwords'];

function getOAuthClient() {
  const secret = JSON.parse(fs.readFileSync(CLIENT_SECRET_FILE)).web;
  return new google.auth.OAuth2(secret.client_id, secret.client_secret, REDIRECT_URI);
}

function saveRefreshToken(token) {
  let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const line = `GOOGLE_ADS_REFRESH_TOKEN=${token}`;
  if (/^GOOGLE_ADS_REFRESH_TOKEN=/m.test(env)) {
    env = env.replace(/^GOOGLE_ADS_REFRESH_TOKEN=.*$/m, line);
  } else {
    env = env.trimEnd() + '\n' + line + '\n';
  }
  fs.writeFileSync(ENV_FILE, env);
  // Hot-reload into process.env so server restart isn't required
  process.env.GOOGLE_ADS_REFRESH_TOKEN = token;
}

// ── Step 1: Start auth flow ───────────────────────────────────────────────────
router.get('/auth', (req, res) => {
  const oauth2Client = getOAuthClient();
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt:      'consent',
    scope:       SCOPES,
  });
  res.redirect(authUrl);
});

// ── Step 2: Handle callback ───────────────────────────────────────────────────
router.get('/oauth2callback', async (req, res) => {
  const { code, error } = req.query;

  if (error) {
    return res.send(`<h2>❌ Auth error: ${error}</h2><p>Close this tab and try again.</p>`);
  }
  if (!code) {
    return res.status(400).send('<h2>❌ No authorization code received.</h2>');
  }

  try {
    const oauth2Client = getOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      return res.send(`
        <h2>⚠️ No refresh token returned.</h2>
        <p>Google already issued one. To fix:</p>
        <ol>
          <li>Go to <a href="https://myaccount.google.com/permissions">Google Account Permissions</a></li>
          <li>Revoke access for your OAuth app</li>
          <li>Visit <a href="/api/google-ads/auth">http://localhost:4000/api/google-ads/auth</a> again</li>
        </ol>
      `);
    }

    saveRefreshToken(tokens.refresh_token);

    res.send(`
      <h2>✅ Google Ads Auth Complete!</h2>
      <p>Refresh token saved to <code>.env</code>.</p>
      <p>You can close this tab and start using the <strong>Google Ads Audit</strong> feature.</p>
    `);

    console.log('\n✅ Google Ads refresh token saved to .env\n');

  } catch (err) {
    console.error('Google Ads OAuth error:', err.message);
    res.status(500).send(`<h2>❌ Error: ${err.message}</h2>`);
  }
});

// ── Auth status check ─────────────────────────────────────────────────────────
router.get('/auth-status', (req, res) => {
  res.json({ authenticated: !!process.env.GOOGLE_ADS_REFRESH_TOKEN });
});

module.exports = router;
