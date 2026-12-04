// 重跑：node tests/bilibili-native/live-probe.mjs > /tmp/bili-live-redacted.json
// 僅輸出去識別量測；signed URL 僅存在記憶體，不寫入磁碟。
import { chromium } from '/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs';
import https from 'node:https';
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['BV1xx411c7mD', 'BV1mK4y1C7Bz', 'BV1Q541167Qg'];
const hosts = ['upos-sz-mirrorcosov.bilivideo.com'];
export function isValidContentRange(value) {
  const match = /^bytes 0-16383\/(\d+)$/.exec(value || '');
  return !!match && BigInt(match[1]) > 16383n;
}
if (process.argv[2] === '--self-test') {
  const fixtures = [['bytes 0-16383/16384', true], ['bytes 0-16383/53332971', true], ['bytes 0-16383/16383', false], ['bytes 0-16383/10', false], ['bytes 1-16383/53332971', false], [undefined, false]];
  const failed = fixtures.filter(([value, expected]) => isValidContentRange(value) !== expected);
  if (failed.length) throw new Error(`Content-Range fixture failed: ${JSON.stringify(failed)}`);
  console.log(`Content-Range fixtures passed: ${fixtures.length}`);
  process.exit(0);
}
const browser = await chromium.launch({ executablePath: '/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', headless: true });
const output = { at: new Date().toISOString(), browser: browser.version(), range: 'bytes=0-16383', concurrency: 1, timeoutMs: 6000, videos: [] };
function probe(url) {
  return new Promise(resolve => {
    const start = performance.now(); let done = false;
    const finish = result => { if (!done) { done = true; resolve({ ...result, totalMs: Math.round(performance.now() - start) }); } };
    const req = https.get(url, { headers: { Range: 'bytes=0-16383', Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36' } }, res => {
      const status = res.statusCode, contentRange = res.headers['content-range'];
      const contentType = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (status !== 206 || !isValidContentRange(contentRange)) {
        finish({ status, contentRange, contentType, validation: 'invalid-range', accepted: false, abortedAtHeaders: true }); res.destroy(); req.destroy(); return;
      }
      let bytes = 0;
      const chunks = [];
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 16384) { finish({ status, contentRange, contentType, bytes, validation: 'over-limit', accepted: false, overLimit: true }); res.destroy(); req.destroy(); return; }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        const boxes = [];
        for (let offset = 0; offset + 8 <= body.length;) {
          let size = body.readUInt32BE(offset);
          const type = body.toString('ascii', offset + 4, offset + 8);
          let header = 8;
          if (size === 1) {
            if (offset + 16 > body.length) break;
            const large = body.readBigUInt64BE(offset + 8);
            if (large > BigInt(Number.MAX_SAFE_INTEGER)) break;
            size = Number(large); header = 16;
          }
          if (size === 0) size = body.length - offset;
          if (size < header || !/^[a-zA-Z0-9 ]{4}$/.test(type)) break;
          boxes.push({ type, size, complete: offset + size <= body.length });
          if (offset + size > body.length) break;
          offset += size;
        }
        const mimeValid = ['video/mp4', 'audio/mp4', 'application/mp4', 'video/iso.segment', 'audio/iso.segment'].includes(contentType);
        const bmffValid = boxes.some(box => ['ftyp', 'styp', 'moof', 'sidx'].includes(box.type) && box.complete);
        const accepted = bytes === 16384 && mimeValid && bmffValid;
        finish({ status, contentRange, contentType, bytes, boxes, mimeValid, bmffValid, validation: accepted ? 'range-mime-bmff-valid' : 'media-validation-failed', accepted });
      });
      res.on('error', () => finish({ status, accepted: false, error: 'response-error' }));
    });
    const timer = setTimeout(() => { finish({ accepted: false, error: 'timeout' }); req.destroy(); }, 6000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', e => finish({ accepted: false, error: e.code || 'request-error' }));
  });
}
try {
  for (const id of ids) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => {
      const report = window.__probe = { assigned: [], counts: {}, captures: [], errors: [] };
      const installed = new WeakSet(), captured = new WeakMap();
      const attach = ctor => {
        if (typeof ctor !== 'function' || !ctor.prototype || installed.has(ctor)) return;
        installed.add(ctor);
        report.assigned.push(Object.fromEntries(['initialize','on','fire'].map(k => [k, typeof ctor.prototype[k]])));
        for (const key of ['initialize','on','fire']) {
          const original = ctor.prototype[key]; if (typeof original !== 'function') continue;
          ctor.prototype[key] = function (...args) {
            report.counts[key] = (report.counts[key] || 0) + 1;
            let seen = captured.get(this); if (!seen) { seen = new Set(); captured.set(this, seen); }
            if (!seen.has(key)) { seen.add(key); report.captures.push({ method: key, at: Math.round(performance.now()), innerReady: !!this.player, seek: typeof this.seek, event: typeof args[0] === 'string' ? args[0] : null }); }
            const result = Reflect.apply(original, this, args);
            if (key === 'initialize' && !report.sourceShape) {
              const shape = (value, depth = 0) => {
                if (depth > 6) return '[depth-limit]';
                if (typeof value === 'string') return /^https?:/.test(value) ? '[url-redacted]' : value.slice(0, 160);
                if (Array.isArray(value)) return value.slice(0, 2).map(x => shape(x, depth + 1));
                if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).slice(0, 45).map(k => { try { return [k, shape(value[k], depth + 1)]; } catch { return [k, '[unreadable]']; } }));
                return typeof value === 'function' ? '[function]' : value;
              };
              report.sourceShape = { initializeArgs: shape(args) };
              for (const [name, params] of [['getSource', []], ['getTracksFor', ['video']], ['getTracksFor', ['audio']]]) {
                try { report.sourceShape[name + params.join('')] = typeof this.player?.[name] === 'function' ? shape(this.player[name](...params)) : '[missing]'; } catch { report.sourceShape[name + params.join('')] = '[throws]'; }
              }
            }
            if (key === 'initialize') report.afterInitialize = { innerReady: !!this.player, getters: Object.fromEntries(['getStableBufferTime','getBufferTimeAtTopQuality','getBufferTimeAtTopQualityLongForm','getBufferToKeep','getBufferAheadToKeep','getBufferPruningInterval','getQualityFor','getAutoSwitchQualityFor'].map(k => { try { return [k, typeof this.player?.[k] === 'function' ? this.player[k](...(k.includes('QualityFor') ? ['video'] : [])) : 'missing']; } catch { return [k, 'throws']; } })) };
            return result;
          };
        }
      };
      const desc = Object.getOwnPropertyDescriptor(window, 'DashPlayer');
      if (!desc || desc.configurable) {
        let value = window.DashPlayer;
        Object.defineProperty(window, 'DashPlayer', { configurable: true, enumerable: true, get: () => value, set: v => { value = v; try { attach(v); } catch { report.errors.push('attach-error'); } } });
        attach(value);
      }
    });
    const media = [];
    page.on('request', request => { const u = new URL(request.url()); if (/\.m4s$/.test(u.pathname) && (u.hostname.endsWith('.bilivideo.com') || u.hostname === 'upos-hz-mirrorakam.akamaized.net')) media.push(u.href); });
    const result = { id, tests: [] };
    try {
      await page.goto(`https://www.bilibili.com/video/${id}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(8000);
      result.hooks = await page.evaluate(() => window.__probe);
      result.mediaRequests = media.length;
      const bilivideo = media.find(u => new URL(u).hostname.endsWith('.bilivideo.com')) || media.find(u => new URL(u).hostname === 'upos-hz-mirrorakam.akamaized.net');
      const akamai = media.find(u => new URL(u).hostname === 'upos-hz-mirrorakam.akamaized.net');
      if (bilivideo) for (const host of hosts) { const u = new URL(bilivideo); u.hostname = host; result.tests.push({ host, source: 'host-substitution', ...(await probe(u)) }); }
      if (akamai) result.tests.push({ host: 'upos-hz-mirrorakam.akamaized.net', source: 'original-player-url', ...(await probe(new URL(akamai))) });
    } catch { result.error = 'page-unavailable-or-timeout'; }
    output.videos.push(result); console.error(`已完成 ${id}：${result.tests.filter(x => x.accepted).length} 個有效 Range`);
    await context.close();
  }
} finally { await browser.close(); }
console.log(JSON.stringify(output, null, 2));
