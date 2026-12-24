/**
 * One-time setup: get a Google OAuth refresh token for Google Ads API.
 *
 * Run once:   node scripts/setup-google-ads-auth.js
 * Then restart the server. No login popup will ever be needed again.
 *
 * Uses the existing client_secret file already in the project.
 * Redirect URI: http://localhost:4000/api/google-ads/oauth2callback
 * Make sure this is added in Google Cloud Console → OAuth credentials.
 */

require('dotenv').config();

const { google } = require('googleapis');
const http       = require('http');
const url        = require('url');
const fs         = require('fs');
const path       = require('path');
const { exec }   = require('child_process');

// ── Config ────────────────────────────────────────────────────────────────────

const CLIENT_SECRET_FILE = path.join(
  __dirname, '..',
  'client_secret_739410604544-elf35ij3v0riujg6kgb258g2vefctent.apps.googleusercontent.com.json'
);
const ENV_FILE      = path.join(__dirname, '..', '.env');
const REDIRECT_URI  = 'http://localhost:4000/api/google-ads/oauth2callback';
const CALLBACK_PATH = '/api/google-ads/oauth2callback';

// Google Ads API scope
const SCOPES = ['https://www.googleapis.com/auth/adwords'];

// ── Load client secret ────────────────────────────────────────────────────────

if (!fs.existsSync(CLIENT_SECRET_FILE)) {
  console.error('❌ Client secret file not found:', CLIENT_SECRET_FILE);
  process.exit(1);
}
const secret       = JSON.parse(fs.readFileSync(CLIENT_SECRET_FILE)).web;
const oauth2Client = new google.auth.OAuth2(secret.client_id, secret.client_secret, REDIRECT_URI);

// ── Generate auth URL ─────────────────────────────────────────────────────────

const authUrl = oauth2Client.generateAuthUrl({
  access_type: 'offline',
  prompt:      'consent',  // forces refresh_token every time
  scope:       SCOPES,
});

// ── Save refresh token to .env ────────────────────────────────────────────────

function saveRefreshToken(token) {
  let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';

  const line = `GOOGLE_ADS_REFRESH_TOKEN=${token}`;
  if (/^GOOGLE_ADS_REFRESH_TOKEN=/m.test(env)) {
    env = env.replace(/^GOOGLE_ADS_REFRESH_TOKEN=.*$/m, line);
  } else {
    env = env.trimEnd() + '\n' + line + '\n';
  }

  fs.writeFileSync(ENV_FILE, env);
}

// ── Mini HTTP server on port 3000 to capture callback ────────────────────────

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);

  if (parsed.pathname !== CALLBACK_PATH) {
    res.writeHead(404); res.end('Not found'); return;
  }

  const code  = parsed.query.code;
  const error = parsed.query.error;

  if (error) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<h2>❌ Auth error: ${error}</h2><p>Close this tab and try again.</p>`);
    server.close();
    return;
  }

  if (!code) {
    res.writeHead(400, { 'Content-Type': 'text/html' });
    res.end('<h2>❌ No authorization code received.</h2>');
    server.close();
    return;
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <h2>⚠️ No refresh token returned.</h2>
        <p>Google already issued one previously. To fix:</p>
        <ol>
          <li>Go to <a href="https://myaccount.google.com/permissions">Google Account Permissions</a></li>
          <li>Find and revoke access for your OAuth app</li>
          <li>Run <code>node scripts/setup-google-ads-auth.js</code> again</li>
        </ol>
      `);
      server.close();
      return;
    }

    saveRefreshToken(tokens.refresh_token);

    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`
      <h2>✅ Google Ads Auth Complete!</h2>
      <p>Refresh token saved to <code>.env</code>.</p>
      <p><strong>Restart the server</strong> (<code>npm run dev</code>) and the Google Ads Audit feature will be ready.</p>
      <p>You can close this tab.</p>
    `);

    console.log('\n✅ Refresh token saved to .env');
    console.log('👉 Restart the server: npm run dev\n');
    server.close();

  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/html' });
    res.end(`<h2>❌ Error exchanging code: ${err.message}</h2>`);
    console.error('Error:', err.message);
    server.close();
  }
});

server.listen(4000, () => {
  console.log('\n🔑  Google Ads API — One-time Auth Setup');
  console.log('=========================================');
  console.log('Opening browser for Google sign-in...\n');
  console.log('Sign in with the Google account that HAS ACCESS to your Google Ads accounts.\n');
  console.log('If the browser does not open automatically, paste this URL:');
  console.log(authUrl + '\n');

  const cmd =
    process.platform === 'win32' ? `start "" "${authUrl}"` :
    process.platform === 'darwin' ? `open "${authUrl}"` :
    `xdg-open "${authUrl}"`;

  exec(cmd, err => { if (err) console.error('Could not open browser:', err.message); });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error('\n❌ Port 4000 is already in use.');
    console.error('Stop the dev server (Ctrl+C) before running this script.');
  } else {
    console.error('Server error:', err.message);
  }
  process.exit(1);
});
