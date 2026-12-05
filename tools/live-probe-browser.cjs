#!/usr/bin/env node
// Live quiz check in a real browser (v3.77): opens the live-quiz page on the main
// site, tries to join a room with a fake session and records every WebSocket event,
// CSP violation and console error. A healthy setup ends with the banner
// "User not found" (the fake account is refused by the server).
// Usage: npm i puppeteer && node tools/live-probe-browser.cjs [site]
// BLOCK_WORKERS_DEV=1 simulates a network that blocks *.workers.dev (v3.77).
const puppeteer = require('puppeteer');
const SITE = (process.argv[2] || 'https://aushadhi.cprecnepal.org.np').replace(/\/+$/, '');
(async () => {
  const block = process.env.BLOCK_WORKERS_DEV === '1';
  console.log(block ? 'Scenario: network blocks *.workers.dev' : 'Scenario: normal network');
  const b = await puppeteer.launch({ headless: true, args: ['--no-sandbox'].concat(block ? ['--host-resolver-rules=MAP *.workers.dev ~NOTFOUND'] : []) });
  const p = await b.newPage();
  const log = (...a) => console.log(...a);
  p.on('console', m => { if (!/cloudflareinsights/.test(m.text())) log('console.' + m.type() + ':', m.text().slice(0, 300)); });
  p.on('pageerror', e => log('pageerror:', String(e).slice(0, 300)));
  p.on('requestfailed', r => { if (!/cloudflareinsights/.test(r.url())) log('requestfailed:', r.url().slice(0, 120), r.failure() && r.failure().errorText); });
  const cdp = await p.target().createCDPSession();
  await cdp.send('Network.enable');
  cdp.on('Network.webSocketCreated', e => log('ws created:', e.url));
  cdp.on('Network.webSocketHandshakeResponseReceived', e => log('ws handshake:', e.response.status, e.response.statusText));
  cdp.on('Network.webSocketFrameReceived', e => log('ws ←', e.response.payloadData.slice(0, 200)));
  cdp.on('Network.webSocketFrameError', e => log('ws frame error:', e.errorMessage));
  cdp.on('Network.webSocketClosed', () => log('ws closed'));
  p.on('response', r => { if (/live-quiz(\.html)?(\?|$)/.test(r.url())) log('page', r.status(), r.url(), '| csp header:', r.headers()['content-security-policy'] || '(none)'); });
  await p.goto(SITE + '/privacy', { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => { localStorage.setItem('mcq_email', 'probe@example.com'); localStorage.setItem('mcq_token', 'not-a-real-token'); localStorage.setItem('mcq_role', 'User');
    localStorage.setItem('mcq_profile', JSON.stringify({ email: 'probe@example.com', fullName: 'Probe' })); });
  await p.goto(SITE + '/live-quiz?standalone', { waitUntil: 'networkidle2' });
  log('meta live-server:', await p.$eval('meta[name=live-server]', m => m.content).catch(() => '(none)'));
  log('meta csp:', await p.$eval('meta[http-equiv=Content-Security-Policy]', m => m.content).catch(() => '(none)'));
  await p.click('#btn-show-join'); await p.type('#join-code', 'PROBE2'); await p.click('#btn-join');
  await new Promise(r => setTimeout(r, 12000));
  const banner = await p.$eval('#banner', e => e.textContent.trim()).catch(() => '');
  log('banner:', banner || '(empty)');
  log('\nRESULT:', /User not found|Sign-in failed|session/i.test(banner) ? 'OK — the browser reaches the live server' : 'PROBLEM — see the log above');
  await b.close();
})().catch(e => { console.log('probe crashed:', e.message); process.exit(1); });
