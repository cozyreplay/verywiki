// Checks GitHub for a newer release of VeryWiki and installs it.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');
const wiki = require('./wiki');
const { writeFile } = require('./storage');

const REPO = 'cozyreplay/verywiki';
const ASSET = 'VeryWiki.zip';
const ROOT = __dirname;
const MAX_BYTES = 100 * 1024 * 1024; // for the download, and for everything unpacked
const CACHE_MS = 30 * 60 * 1000;
const FRESH_MS = 30 * 1000; // GitHub allows only 60 checks an hour

// Read at startup, so it stays the version that is actually running
const startPackage = require('./package.json');
const current = startPackage.version;

let cache = null; // { time, release }
let installing = false;
let installed = null; // the version waiting for a restart

// ---------- Versions ----------

function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(text).trim());
  return match && [Number(match[1]), Number(match[2]), Number(match[3] || 0)];
}

function isNewer(candidate, than) {
  const a = parseVersion(candidate);
  const b = parseVersion(than);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

// ---------- GitHub ----------

// An error whose message can be shown to the person updating
const fail = message => Object.assign(new Error(message), { shown: true });

async function download(url, headers, timeout) {
  let response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': 'VeryWiki-updater', ...headers },
      signal: AbortSignal.timeout(timeout)
    });
  } catch {
    throw fail('Could not reach GitHub. Check your internet connection.');
  }
  if (response.status === 403 || response.status === 429) throw fail('GitHub is limiting requests. Try again later.');
  if (!response.ok) throw fail(`GitHub answered with error ${response.status}.`);
  return response;
}

async function latestRelease(maxAge) {
  if (cache && Date.now() - cache.time < maxAge) return cache.release;
  const response = await download(`https://api.github.com/repos/${REPO}/releases/latest`,
    { Accept: 'application/vnd.github+json' }, 15000);
  const data = await response.json();
  const version = parseVersion(data.tag_name)?.join('.');
  if (!version) throw fail(`The latest release has an unexpected version: ${data.tag_name}`);
  const asset = data.assets?.find(item => item.name === ASSET);
  const release = {
    version,
    notes: String(data.body || '').slice(0, 5000),
    url: `https://github.com/${REPO}/releases/tag/${encodeURIComponent(data.tag_name)}`,
    asset: asset && { url: asset.browser_download_url, size: asset.size, digest: asset.digest }
  };
  cache = { time: Date.now(), release };
  return release;
}

// ---------- Unpacking ----------

// A small reader for ordinary zip files, to avoid another dependency
function unzip(zip) {
  const broken = () => fail('The downloaded file is not a readable zip.');
  // The list of files is found through a record at the very end
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw broken();

  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let total = 0;
  const files = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw broken();
    const method = zip.readUInt16LE(at + 10);
    const packedSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const skip = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    // Windows' own zip tool can write backslashes
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength).replace(/\\/g, '/');
    at += 46 + nameLength + skip;
    if (name.endsWith('/')) continue;

    total += size;
    if (total > MAX_BYTES) throw fail('The update is unexpectedly large.');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(start, start + packedSize);
    if (method !== 0 && method !== 8) throw broken();
    const data = method === 0 ? packed : zlib.inflateRawSync(packed, { maxOutputLength: size || 1 });
    if (data.length !== size) throw broken();
    files.push({ name, data });
  }
  return files;
}

// Whether an update may write this file. The wiki's own content is never touched.
function mayReplace(name) {
  const parts = name.split('/');
  // Nothing that could land outside the wiki's folder
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes(':') || /[. ]$/.test(part))) return false;
  const lower = name.toLowerCase();
  if (['data', 'backups', 'node_modules', '.git'].includes(lower.split('/')[0])) return false;
  if (lower === 'claude.md') return false;
  if (lower.startsWith('articles/')) return lower === 'articles/aww-guide.aww';
  if (lower.startsWith('public/assets/images/')) {
    return /^public\/assets\/images\/verywikicubemascots(light)?\.png$/.test(lower);
  }
  return true;
}

// ---------- Installing ----------

// Every file about to be replaced is copied to backups/ first, and put back if
// any write fails
function replaceFiles(files) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(ROOT, 'backups', `update-${current}-${stamp}`);
  const changed = files.filter(({ name, data }) => {
    const target = path.join(ROOT, name);
    return !fs.existsSync(target) || !fs.readFileSync(target).equals(data);
  });

  const existing = new Set();
  for (const { name } of changed) {
    const target = path.join(ROOT, name);
    if (!fs.existsSync(target)) continue;
    fs.mkdirSync(path.dirname(path.join(backup, name)), { recursive: true });
    fs.copyFileSync(target, path.join(backup, name));
    existing.add(name);
  }

  const written = [];
  try {
    for (const { name, data } of changed) {
      writeFile(path.join(ROOT, name), data);
      written.push(name);
    }
  } catch (err) {
    console.error(err);
    for (const name of written) {
      const target = path.join(ROOT, name);
      if (existing.has(name)) fs.copyFileSync(path.join(backup, name), target);
      else fs.rmSync(target, { force: true });
    }
    throw fail('Could not write the new files, so the old ones were put back. Check that the folder can be changed.');
  }
  return existing.size ? `backups/${path.basename(backup)}` : null;
}

function npmInstall() {
  return new Promise(resolve => {
    // npm is a .cmd file on Windows, which needs a shell. The command is fixed.
    execFile('npm', ['install', '--omit=dev'],
      { cwd: ROOT, shell: process.platform === 'win32', timeout: 5 * 60 * 1000 },
      err => {
        if (err) console.error(err);
        resolve(!err);
      });
  });
}

async function install() {
  const release = await latestRelease(FRESH_MS);
  if (!isNewer(release.version, current)) throw fail('VeryWiki is already up to date.');
  const { asset } = release;
  if (!asset) throw fail(`The release has no ${ASSET} file.`);
  if (asset.size > MAX_BYTES) throw fail('The update is unexpectedly large.');

  const response = await download(asset.url, {}, 5 * 60 * 1000);
  const zip = Buffer.from(await response.arrayBuffer());
  if (zip.length !== asset.size) throw fail('The download was incomplete. Try again.');
  if (asset.digest) {
    const digest = `sha256:${crypto.createHash('sha256').update(zip).digest('hex')}`;
    if (digest !== asset.digest) throw fail('The download does not match the release. Nothing was changed.');
  }

  // The release zip holds everything inside one folder
  let files = unzip(zip);
  const top = files.find(file => /^([^/]+\/)?package\.json$/.test(file.name));
  if (!top) throw fail('The download does not look like VeryWiki.');
  const prefix = top.name.slice(0, -'package.json'.length);
  let next;
  try {
    next = JSON.parse(top.data);
  } catch {}
  if (next?.name !== 'verywiki' || parseVersion(next.version)?.join('.') !== release.version) {
    throw fail('The download does not match the release version. Nothing was changed.');
  }
  files = files
    .filter(file => file.name.startsWith(prefix))
    .map(({ name, data }) => ({ name: name.slice(prefix.length), data }))
    .filter(file => mayReplace(file.name));

  const backup = replaceFiles(files);
  installed = release.version;

  const dependencies = JSON.stringify(next.dependencies) !== JSON.stringify(startPackage.dependencies);
  const npmFailed = dependencies && !(await npmInstall());
  return { version: release.version, backup, npmFailed };
}

// ---------- API ----------

const router = express.Router();

async function answer(res, work) {
  try {
    res.json(await work());
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: err.shown ? err.message : 'The update could not be completed.' });
  }
}

router.get('/api/update', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!wiki.canManage(req)) return res.status(403).json({ error: 'You are not allowed to check for updates' });
  if (installed) return res.json({ current, latest: installed, available: false, restartNeeded: true });
  answer(res, async () => {
    const release = await latestRelease(req.query.fresh ? FRESH_MS : CACHE_MS);
    return {
      current,
      latest: release.version,
      available: isNewer(release.version, current),
      notes: release.notes,
      url: release.url,
      canInstall: wiki.isLocal(req)
    };
  });
});

// Installing replaces the program, so it is limited to the server's computer.
// Requiring JSON keeps other websites from sending this request.
router.post('/api/update', (req, res) => {
  if (!wiki.canManage(req) || !wiki.isLocal(req)) {
    return res.status(403).json({ error: 'Updates are installed on the computer running the server' });
  }
  if (!req.is('application/json')) return res.status(415).json({ error: 'Invalid request' });
  if (installed) return res.status(409).json({ error: 'Restart VeryWiki to finish the last update' });
  if (installing) return res.status(409).json({ error: 'An update is already being installed' });
  installing = true;
  answer(res, install).finally(() => { installing = false; });
});

module.exports = { router, isNewer, unzip, mayReplace };
