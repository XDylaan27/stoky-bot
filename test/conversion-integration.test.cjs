const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const webpmux = require('node-webpmux');

process.env.TIKTOK_DEBUG = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.RAPIDAPI_KEYS = 'synthetic-integration-test-key';
process.env.RAPIDAPI_HOST = 'scraptik.p.rapidapi.com';
process.env.RAPIDAPI_ENDPOINT = 'https://scraptik.p.rapidapi.com/list-comments';
process.env.SUPABASE_URL = '';
process.env.SUPABASE_KEY = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
let workdir, service, server, baseUrl, catalog;
const calls = [];
const fluent = require('fluent-ffmpeg');
const originalSave = fluent.prototype.save;
const fixtures = {};

function ffmpegFixture(args, name) {
  const target = path.join(workdir, name);
  const result = spawnSync(require('@ffmpeg-installer/ffmpeg').path, ['-y', ...args, target], { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return fs.readFileSync(target);
}

before(async () => {
  workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'stoky-test-'));
  process.env.STOKY_DATA_DIR = workdir;
  catalog = (await import('../src/services/catalogService.js')).catalogService;
  service = await import('../src/services/stickerService.js');
  const source = path.resolve('data/stickers_cache/A2.webp');
  fixtures.webp = fs.readFileSync(source);
  fixtures.awebp = fs.readFileSync('test/fixtures/animated-source.webp');
  fixtures.png = ffmpegFixture(['-i', source, '-vframes', '1'], 'sample.png');
  fixtures.jpg = ffmpegFixture(['-i', source, '-vframes', '1'], 'sample.jpg');
  fixtures.blocked = Buffer.from('<html>not a media file</html>');
  const videoSource = ['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=5', '-t', '0.6'];
  fixtures.gif = ffmpegFixture(videoSource, 'sample.gif');
  fixtures.mp4 = ffmpegFixture([...videoSource, '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], 'sample.mp4');
  // Real encodes, with command paths observed before FFmpeg is invoked.
  fluent.prototype.save = function (target) {
    calls.push({ input: this._inputs[0].source, output: target });
    return originalSave.call(this, target);
  };
  server = http.createServer((request, response) => {
    const asset = fixtures[request.url.slice(1)];
    if (!asset) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    response.end(asset);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  clearInterval(catalog?.syncTimer);
  fluent.prototype.save = originalSave;
  if (server) await new Promise(resolve => server.close(resolve));
  if (workdir) {
    for (const name of ['sample.png', 'sample.jpg', 'sample.gif', 'sample.mp4']) {
      fs.rmSync(path.join(workdir, name), { force: true });
    }
    fs.rmdirSync(path.join(workdir, 'stickers_cache'));
    fs.rmdirSync(workdir);
  }
});

async function assertSticker(buffer, animated) {
  assert.ok(Buffer.isBuffer(buffer) && buffer.length > 0);
  const image = new webpmux.Image();
  await image.load(buffer);
  assert.equal(image.width, 512);
  assert.equal(image.height, 512);
  assert.equal(image.hasAnim, animated);
  assert.ok(image.exif && image.exif.length > 22);
  assert.equal(JSON.parse(image.exif.subarray(22).toString())['sticker-pack-id'], 'stoky-bot');
  assert.ok(buffer.length <= (animated ? 500 : 100) * 1024);
  await webpmux.Image.initLib();
  const pixels = animated ? await image.getFrameData(0) : await image.getImageData();
  assert.ok(pixels.some((value, index) => index % 4 === 3 && value > 0));
  // Exercise the actual Baileys media encryption/serialization path. No message is sent.
  const { prepareWAMessageMedia } = await import('@whiskeysockets/baileys');
  let uploaded = false;
  const message = await prepareWAMessageMedia(service.buildStickerMessage(buffer), {
    upload: async file => {
      assert.ok(fs.statSync(file).size > 0);
      uploaded = true;
      return { mediaUrl: 'https://example.invalid/sticker', directPath: '/test/sticker' };
    }
  });
  assert.equal(uploaded, true);
  assert.equal(message.stickerMessage.mimetype, 'image/webp');
  assert.equal(message.stickerMessage.isAnimated, animated);
  return image;
}

for (const format of ['webp', 'png', 'jpg', 'awebp', 'gif', 'mp4']) {
  test(`HTTP download -> ${format} conversion -> Baileys media preparation`, async () => {
    const result = await service.createStickerFromUrl(`${baseUrl}/${format}`);
    await assertSticker(result, ['awebp', 'gif', 'mp4'].includes(format));
  });
}

test('parallel static conversions use isolated paths and clean up after completion', async () => {
  const first = calls.length;
  const outputs = await Promise.all(Array.from({ length: 3 }, () => service.convertStaticToWebp(fixtures.webp, 'webp')));
  assert.ok(outputs.every(output => Buffer.isBuffer(output)));
  const batch = calls.slice(first);
  assert.equal(batch.length, 3);
  assert.equal(new Set(batch.map(call => path.dirname(call.output))).size, 3);
  for (const call of calls) {
    assert.notEqual(call.input.toLowerCase(), call.output.toLowerCase());
    assert.equal(fs.existsSync(path.dirname(call.output)), false, 'temporary directory must be removed');
  }
});

test('FFmpeg failure also removes input, output and temporary directory', async () => {
  const first = calls.length;
  await assert.rejects(service.convertStaticToWebp(Buffer.from('corrupt image'), 'webp'));
  assert.equal(calls.length, first + 1);
  assert.equal(fs.existsSync(path.dirname(calls.at(-1).output)), false);
});

test('malformed download is rejected explicitly instead of returning undefined', async () => {
  await assert.rejects(service.createStickerFromBuffer(Buffer.from('<html>blocked</html>')), /Formato multimedia/);
});

test('ScrapTik animated URL hint containing static bytes survives the complete link pipeline', async () => {
  const axios = (await import('axios')).default;
  const originalGet = axios.get;
  const videoId = '7000000000000000002', cid = '7000000000000000001';
  let apiCalls = 0;
  axios.get = async (url, options) => {
    if (url.startsWith('https://www.tiktok.com/')) {
      return { headers: {}, request: { res: { responseUrl: url } } };
    }
    if (url.includes('.p.rapidapi.com/')) {
      apiCalls++;
      assert.equal(options.params.aweme_id, videoId);
      return { status: 200, headers: {}, data: {
        status_code: 0, status_msg: '', comments: [{ cid, aweme_id: videoId, text: 'fixture',
          cmt_sticker_struct: { animated_url: { high_resolution_url: { url_list: [`${baseUrl}/webp`] } } }
        }], has_more: 0, cursor: 0
      } };
    }
    return originalGet(url, options);
  };
  try {
    const { extractTikTokCommentMedia } = await import('../src/services/tiktokService.js');
    const media = await extractTikTokCommentMedia(`https://www.tiktok.com/@fixture/video/${videoId}?share_comment_id=${cid}`);
    assert.equal(media.type, 'sticker_animated', 'API hint must not override the actual downloaded format');
    assert.equal(apiCalls, 1);
    await assertSticker(await service.createStickerFromUrl(media.url), false);
  } finally { axios.get = originalGet; }
});

test('ScrapTik business errors are rejected before comment search or key registration', async () => {
  const axios = (await import('axios')).default;
  const originalGet = axios.get;
  axios.get = async () => ({ status: 200, headers: {}, data: { status_code: 1001, status_msg: 'fixture denied', comments: null } });
  try {
    const api = await import('../src/services/tiktokService.js');
    await assert.rejects(api.executeRapidApiRequest({ aweme_id: 'fixture' }), /RAPIDAPI_PROVIDER_ERROR.*fixture denied/);
    const before = (await api.getQuotaStatus()).totalKeys;
    const result = await api.addDynamicApiKey('synthetic-test-key-not-for-network');
    assert.equal(result.success, false);
    assert.equal((await api.getQuotaStatus()).totalKeys, before);
  } finally { axios.get = originalGet; }
});

test('the actual failed photo response completes extraction, HTTP download, conversion and Baileys preparation', async () => {
  const fixture = require('./fixtures/scraptik-photo-comment.json');
  const axios = (await import('axios')).default;
  const originalGet = axios.get;
  let downloads = 0;
  axios.get = async (url, options) => {
    if (url.startsWith('https://www.tiktok.com/')) return { headers: {}, request: { res: { responseUrl: url } } };
    if (url.includes('.p.rapidapi.com/')) return { status: 200, headers: {}, data: { status_code: 0, comments: [fixture], has_more: 0 } };
    if (new URL(url).hostname.endsWith('.media.example.invalid')) {
      downloads++;
      assert.match(new URL(url).pathname, /image-origin\.jpeg$/);
      return originalGet(`${baseUrl}/jpg`, options);
    }
    throw new Error('Unexpected network access in test');
  };
  try {
    const { extractTikTokCommentMedia } = await import('../src/services/tiktokService.js');
    const media = await extractTikTokCommentMedia(`https://www.tiktok.com/@fixture/video/${fixture.aweme_id}?share_comment_id=${fixture.cid}`);
    assert.equal(media.hasMedia, true);
    assert.equal(media.type, 'photo');
    const converted = await service.createStickerFromUrl(media.urls);
    await assertSticker(converted, false);
    assert.equal(downloads, 1);
  } finally { axios.get = originalGet; }
});

test('alternate media URLs recover a failed CDN and an invalid download', async () => {
  const converted = await service.createStickerFromUrl([`${baseUrl}/missing`, `${baseUrl}/blocked`, `${baseUrl}/jpg`]);
  await assertSticker(converted, false);
});
