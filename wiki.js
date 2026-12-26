// The wiki's own settings (data/wiki.json): first-run setup, editing its name,
// bio, logo and contact, and resetting it to a fresh install.
const express = require('express');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const limits = require('./limits');
const { DATA_DIR, readJson, writeFile, writeJson } = require('./storage');

const CONFIG_FILE = path.join(DATA_DIR, 'wiki.json');
const LOGO_DIR = path.join(DATA_DIR, 'branding');
const ARTICLES_DIR = path.join(__dirname, 'articles');
const IMAGES_DIR = path.join(__dirname, 'public', 'assets', 'images');
const BACKUPS_DIR = path.join(__dirname, 'backups');
const DEFAULT_LOGO = path.join(__dirname, 'public', 'assets', 'branding', 'VeryWikiLogo.png');
const DEFAULT_LIGHT_LOGO = path.join(__dirname, 'public', 'assets', 'branding', 'VeryWikiLogoLight.png');
const KEPT_ARTICLE = 'aww-guide.aww';
// The writing guide's pictures, which a reset keeps along with it
const KEPT_IMAGES = ['verywikicubemascots.png', 'verywikicubemascotslight.png'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const DEFAULTS = Object.freeze({ name: 'VeryWiki', bio: 'Free & Open-Source Wiki Tool', contact: '' });

// null until the wiki has been set up
let config = readJson(CONFIG_FILE, null);

function saveConfig(next) {
  writeJson(CONFIG_FILE, next);
  config = next;
}

// ---------- Who is asking ----------

// True only for a browser on the computer running the server. The Host check
// stops other websites reaching it under their own name, and the forwarding
// headers show that a request came through a proxy.
function isLocal(req) {
  const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (address !== '::1' && !address.startsWith('127.')) return false;
  const forwarded = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'via'];
  if (forwarded.some(header => req.headers[header] !== undefined)) return false;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(`http://${req.headers.host}`).hostname);
  } catch {
    return false;
  }
}

function isAdmin(username) {
  return Boolean(config?.admin && username) && config.admin.toLowerCase() === username.toLowerCase();
}

// An Advanced wiki is managed by its admin, a Simple one from the server computer
function canManage(req) {
  if (!config) return false;
  return config.mode === 'advanced' ? isAdmin(auth.currentUser(req)) : isLocal(req);
}

// On unless it has been turned off, including in wikis set up before the setting
function keepsVersions() {
  return config?.keepVersions !== false;
}

function mode() {
  return config?.mode ?? null;
}

function publicSettings(req) {
  const { name, bio, contact } = config || DEFAULTS;
  return {
    setupDone: Boolean(config),
    mode: config?.mode ?? null,
    name,
    bio,
    contact,
    logo: config?.logo ? `/branding/logo?v=${config.logo.version}` : null,
    lightLogo: config?.lightLogo ? `/branding/light-logo?v=${config.lightLogo.version}` : null,
    network: Boolean(config?.network),
    keepVersions: keepsVersions(),
    isLocal: isLocal(req),
    canSetup: !config && isLocal(req),
    canManage: canManage(req)
  };
}

// ---------- Checking input ----------

function readDetails(body) {
  const text = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const name = text(body.name);
  const bio = text(body.bio);
  const contact = text(body.contact);
  if (!name) return { error: 'Give your wiki a name' };
  if (name.length > 60) return { error: 'The name is too long (60 characters at most)' };
  if (bio.length > 150) return { error: 'The bio is too long (150 characters at most)' };
  if (contact && (contact.length > 100 || !/^[^\s@<>"?&#]+@[^\s@<>"?&#]+$/.test(contact))) {
    return { error: 'Enter a valid contact email, or leave it blank' };
  }
  return { details: { name, bio, contact } };
}

// The type is read from the file's first bytes, never from what the browser says.
// SVG is left out because it can carry scripts.
function imageType(data) {
  const starts = (bytes, at = 0) => data.subarray(at, at + bytes.length).equals(Buffer.from(bytes, 'latin1'));
  if (starts('\x89PNG\r\n\x1a\n')) return 'png';
  if (starts('\xff\xd8\xff')) return 'jpg';
  if (starts('GIF87a') || starts('GIF89a')) return 'gif';
  if (starts('RIFF') && starts('WEBP', 8)) return 'webp';
}

// The main logo, and an optional light-coloured one for dark mode. Each is
// base64 text, or absent to leave that logo alone.
function readLogos(body) {
  const logo = readLogo(body.logo);
  const lightLogo = readLogo(body.lightLogo);
  return { logo: logo.image, lightLogo: lightLogo.image, error: logo.error || lightLogo.error };
}

function readLogo(logo) {
  if (logo === undefined || logo === null || logo === '') return {};
  if (typeof logo !== 'string') return { error: 'The logo could not be read' };
  const data = Buffer.from(logo, 'base64');
  if (data.length > MAX_LOGO_BYTES) return { error: 'The logo is too large (2 MB at most)' };
  const type = imageType(data);
  if (!type) return { error: 'The logo must be a PNG, JPG, GIF or WebP image' };
  return { image: { data, type } };
}

function saveLogo(image, name) {
  const file = `${name}.${image.type}`;
  writeFile(path.join(LOGO_DIR, file), image.data);
  return { file, version: Date.now() };
}

function removeOtherLogos(...logos) {
  if (!fs.existsSync(LOGO_DIR)) return;
  const kept = logos.map(logo => logo?.file);
  for (const file of fs.readdirSync(LOGO_DIR)) {
    if (!kept.includes(file)) fs.rmSync(path.join(LOGO_DIR, file), { force: true });
  }
}

// ---------- Reset ----------

// Everything is copied to a new backup folder before anything is deleted
function resetWiki() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(BACKUPS_DIR, stamp);
  fs.mkdirSync(backup, { recursive: true });

  const list = dir => fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const articles = list(ARTICLES_DIR).filter(f => f.endsWith('.aww') && f.toLowerCase() !== KEPT_ARTICLE);
  const images = list(IMAGES_DIR).filter(f => !KEPT_IMAGES.includes(f.toLowerCase()));
  const copy = (from, to) => fs.cpSync(from, to, { recursive: true });

  for (const file of articles) copy(path.join(ARTICLES_DIR, file), path.join(backup, 'articles', file));
  for (const file of images) copy(path.join(IMAGES_DIR, file), path.join(backup, 'images', file));
  if (fs.existsSync(DATA_DIR)) copy(DATA_DIR, path.join(backup, 'data'));

  const remove = target => fs.rmSync(target, { recursive: true, force: true });
  for (const file of articles) remove(path.join(ARTICLES_DIR, file));
  for (const file of images) remove(path.join(IMAGES_DIR, file));
  remove(DATA_DIR);
  config = null;
  auth.reload();

  return `backups/${stamp}`;
}

// ---------- API ----------

const router = express.Router();

// The public settings as a script, so pages have them before they are drawn
router.get('/site.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.type('application/javascript').send(`window.VeryWikiSite = ${JSON.stringify(publicSettings(req))};\n`);
});

function sendLogo(res, logo, fallback) {
  res.set('X-Content-Type-Options', 'nosniff');
  if (!logo) return res.sendFile(fallback);
  res.sendFile(path.join(LOGO_DIR, logo.file), err => {
    if (err && !res.headersSent) res.sendFile(fallback);
  });
}

router.get('/branding/logo', (req, res) => sendLogo(res, config?.logo, DEFAULT_LOGO));
router.get('/branding/light-logo', (req, res) => sendLogo(res, config?.lightLogo, DEFAULT_LIGHT_LOGO));

router.get('/api/wiki', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(publicSettings(req));
});

router.post('/api/setup', async (req, res) => {
  const alreadyDone = () => res.status(409).json({ error: 'This wiki has already been set up' });
  if (config) return alreadyDone();
  if (!isLocal(req)) return res.status(403).json({ error: 'Set up the wiki on the computer running the server' });

  const body = req.body ?? {};
  if (body.mode !== 'simple' && body.mode !== 'advanced') {
    return res.status(400).json({ error: 'Choose a type of wiki' });
  }
  const { details, error } = readDetails(body);
  if (error) return res.status(400).json({ error });
  const images = readLogos(body);
  if (images.error) return res.status(400).json({ error: images.error });

  let account;
  if (body.mode === 'advanced') {
    account = await auth.prepareAccount(body.username, body.password);
    if (account.error) return res.status(account.status).json({ error: account.error });
    // Checked again, as another setup may have finished while the password was hashed
    if (config) return alreadyDone();
    if (!account.commit()) return res.status(409).json({ error: 'That username is taken' });
  }

  const logo = images.logo ? saveLogo(images.logo, 'logo') : null;
  const lightLogo = images.lightLogo ? saveLogo(images.lightLogo, 'light-logo') : null;
  removeOtherLogos(logo, lightLogo);
  saveConfig({ mode: body.mode, ...details, logo, lightLogo, admin: account?.username ?? null, network: body.network === true });
  if (account) auth.startSession(req, res, account.username);
  res.json({ message: 'Wiki set up' });
});

router.post('/api/wiki', (req, res) => {
  if (!canManage(req)) return res.status(403).json({ error: 'You are not allowed to change this wiki' });
  const body = req.body ?? {};
  const { details, error } = readDetails(body);
  if (error) return res.status(400).json({ error });
  const images = readLogos(body);
  if (images.error) return res.status(400).json({ error: images.error });

  // Only from the server's computer, so nobody can cut off their own connection
  const network = typeof body.network === 'boolean' ? body.network : Boolean(config.network);
  if (network !== Boolean(config.network) && !isLocal(req)) {
    return res.status(403).json({ error: 'Who can connect is changed on the computer running the server' });
  }

  const keepVersions = typeof body.keepVersions === 'boolean' ? body.keepVersions : keepsVersions();

  const change = (image, name, current, remove) =>
    image ? saveLogo(image, name) : remove === true ? null : current ?? null;
  const logo = change(images.logo, 'logo', config.logo, body.removeLogo);
  const lightLogo = change(images.lightLogo, 'light-logo', config.lightLogo, body.removeLightLogo);
  saveConfig({ ...config, ...details, logo, lightLogo, network, keepVersions });
  removeOtherLogos(logo, lightLogo);
  res.json({ message: 'Saved' });
});

router.post('/api/reset', async (req, res) => {
  const refused = () => res.status(403).json({ error: 'You are not allowed to reset this wiki' });
  if (!canManage(req)) return refused();
  if (config.mode === 'advanced') {
    const before = config;
    if (!(await auth.checkPassword(req, res, config.admin, req.body?.password, 403, 'The password is wrong'))) return;
    // The wiki may have been changed or reset while the password was checked
    if (config !== before) return refused();
  }
  res.json({ backup: resetWiki() });
});

// Failures such as an unwritable folder are answered with JSON too
router.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'The server could not complete the request' });
});

// ---------- Rules for the other endpoints ----------

// Other devices are turned away unless the wiki has been shared with them
function networkGate(req, res, next) {
  if (config?.network || isLocal(req)) return next();
  res.status(403).type('text/plain').send(
    'This wiki only accepts connections from the computer running it.\n' +
    'To share it, open it there and turn on "Let other devices connect" in the settings.\n');
}

const NOT_SET_UP = 'This wiki has not been set up yet';

// Accounts exist only in an Advanced wiki
function accountsOnly(req, res, next) {
  if (!config) return res.status(403).json({ error: NOT_SET_UP });
  if (config.mode !== 'advanced') return res.status(403).json({ error: 'This wiki does not use accounts' });
  next();
}

function protectAdmin(req, res, next) {
  if (!isAdmin(auth.currentUser(req))) return next();
  res.status(403).json({ error: 'The admin account cannot be deleted. Reset the wiki instead.' });
}

// In an Advanced wiki, writing needs a login and is limited for all but the admin
function canWrite(limit) {
  return (req, res, next) => {
    if (!config) return res.status(403).json({ error: NOT_SET_UP });
    if (config.mode !== 'advanced') return next();
    auth.requireUser(req, res, () => {
      if (isAdmin(req.username)) return next();
      const key = req.username.toLowerCase();
      const wait = limit.take(key);
      if (wait) return limits.tooMany(res, wait);
      // Only requests that succeed count towards the limit
      res.on('finish', () => { if (res.statusCode >= 400) limit.forgive(key); });
      next();
    });
  };
}

const canPublish = canWrite(limits.publish);
const canEdit = canWrite(limits.edit);

module.exports = { router, networkGate, accountsOnly, protectAdmin, canPublish, canEdit, isAdmin, isLocal, canManage, mode, keepsVersions };
