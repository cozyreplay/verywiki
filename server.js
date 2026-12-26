const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const wiki = require('./wiki');
const revisions = require('./revisions');
const updater = require('./updater');
const { writeFile } = require('./storage');

const app = express();
const PORT = 3000;
const ARTICLES_DIR = path.join(__dirname, 'articles');

// ::author is written by the server only
const withoutAuthor = text => text.replace(/^::author\b.*$/gm, '').trimEnd();
const versionOf = content => crypto.createHash('sha256').update(content).digest('hex');

// The path of an existing article, or null. The name must match the file's exactly:
// Windows ignores letter case, which would otherwise slip past an article's lock.
function findArticle(name) {
  if (typeof name !== 'string' || !name.endsWith('.aww')) return null;
  return fs.readdirSync(ARTICLES_DIR).includes(name) ? path.join(ARTICLES_DIR, name) : null;
}

// Middleware
// First, so that nothing is read from devices that are not allowed to connect
app.use(wiki.networkGate);
// No CORS and only a JSON parser: other websites must not be able to create articles or accounts
// Setup and wiki editing carry up to two logos, so they may be larger than other requests
app.use(['/api/setup', '/api/wiki'], express.json({ limit: '6mb' }));
app.use(express.json({ limit: '1mb' }));
// Answer unreadable or oversized request bodies with JSON, like the other API errors
app.use((err, req, res, next) => {
  if (!err.type) return next(err);
  const message = err.type === 'entity.too.large' ? 'Request is too large' : 'Invalid request body';
  res.status(err.status || 400).json({ error: message });
});

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// ======= API ENDPOINTS =======

// Setup, wiki settings and reset
app.use(wiki.router);

// Checking GitHub for a newer version, and installing it
app.use(updater.router);

// Signup, login and account changes
app.use(['/api/signup', '/api/login', '/api/logout', '/api/change-password', '/api/delete-account'], wiki.accountsOnly);
app.use('/api/delete-account', wiki.protectAdmin);
app.use(auth.router);

// 1. List all articles
app.get('/api/articles', (req, res) => {
  const articlesPath = path.join(__dirname, 'articles');
  fs.readdir(articlesPath, (err, files) => {
    if (err) return res.status(500).json({ error: 'Failed to read articles' });
    const awwFiles = files.filter(f => f.endsWith('.aww'));
    res.json(awwFiles);
  });
});

// 2. Get a single article (.aww content)
app.get('/api/article/:name', (req, res) => {
  const name = req.params.name;
  // Reject anything with a directory part so reads stay inside articles/
  if (!name.endsWith('.aww') || path.basename(name) !== name) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  const filePath = path.join(__dirname, 'articles', name);
  fs.readFile(filePath, 'utf8', (err, content) => {
    if (err) return res.status(404).json({ error: 'Article not found' });
    res.send(content);
  });
});

// 3. Create a new article
app.post('/api/create-article', wiki.canPublish, (req, res) => {
  const { name, content } = req.body ?? {};

  if (typeof name !== 'string' || typeof content !== 'string' || !name || !content) {
    return res.status(400).json({ error: 'Missing name or content' });
  }

  // Sanitize filename
  const baseName = name.replace(/[^a-z0-9-_ ]/gi, '').trim();
  if (!baseName || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(baseName)) {
    return res.status(400).json({ error: 'Title cannot be used as a file name' });
  }
  if (baseName.length > 100) {
    return res.status(400).json({ error: 'Title is too long (100 characters at most)' });
  }
  const fileName = baseName + '.aww';
  const filePath = path.join(ARTICLES_DIR, fileName);

  // The author is whoever is logged in, never what the request claims
  const body = withoutAuthor(content);
  // A Simple wiki has no logins, so its articles record no author
  const article = req.username ? `${body}\n\n::author ${req.username}\n` : `${body}\n`;

  // 'wx' fails if the file already exists
  fs.writeFile(filePath, article, { flag: 'wx' }, (err) => {
    if (err?.code === 'EEXIST') return res.status(409).json({ error: 'Article already exists' });
    if (err) return res.status(500).json({ error: 'Failed to create article' });
    // The article is published even if its history cannot be written
    try {
      revisions.recordCreated(fileName, req.username ?? null);
    } catch (historyError) {
      console.error(historyError);
    }
    res.json({ message: 'Article created!', file: fileName });
  });
});

// 4. Optional: search articles by query
app.get('/api/search', async (req, res) => {
  const query = req.query.q;
  // A repeated ?q= arrives as an array
  if (typeof query !== 'string' || !query) return res.json([]);

  const needle = query.toLowerCase();
  const articlesPath = path.join(__dirname, 'articles');

  try {
    const results = [];
    const files = await fs.promises.readdir(articlesPath);

    for (const file of files.filter(f => f.endsWith('.aww'))) {
      const content = await fs.promises.readFile(path.join(articlesPath, file), 'utf8');
      if (file.toLowerCase().includes(needle) || content.toLowerCase().includes(needle)) {
        results.push(file);
      }
    }

    res.json(results);
  } catch {
    res.status(500).json({ error: 'Failed to search articles' });
  }
});

// 5. What the article, edit and history pages need to know about an article
app.get('/api/article-info/:name', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const filePath = findArticle(req.params.name);
  if (!filePath) return res.status(404).json({ error: 'Article not found' });

  const content = fs.readFileSync(filePath, 'utf8');
  const history = revisions.read(req.params.name);
  const mode = wiki.mode();
  const username = mode === 'advanced' ? auth.currentUser(req) : null;
  const admin = wiki.isAdmin(username);
  // Locks only mean something where there is an admin
  const locked = mode === 'advanced' && history.locked;
  res.json({
    content,
    version: versionOf(content),
    locked,
    canEdit: mode === 'simple' || Boolean(username && (!locked || admin)),
    canLock: admin,
    revisions: history.revisions
  });
});

// 6. Change an existing article
app.post('/api/edit-article', wiki.canEdit, (req, res) => {
  const { file, content, version } = req.body ?? {};
  if (typeof content !== 'string' || !content.trim() || typeof version !== 'string') {
    return res.status(400).json({ error: 'Missing content or version' });
  }
  // Everything from here to the write is synchronous, so two saves cannot interleave
  const filePath = findArticle(file);
  if (!filePath) return res.status(404).json({ error: 'Article not found' });
  if (wiki.mode() === 'advanced' && revisions.read(file).locked && !wiki.isAdmin(req.username)) {
    return res.status(403).json({ error: 'This article is locked. Only the admin can edit it.' });
  }

  const current = fs.readFileSync(filePath, 'utf8');
  if (version !== versionOf(current)) {
    return res.status(409).json({ error: 'The article was changed after you started editing' });
  }

  // The original author stays, whatever the request says
  const author = current.match(/^::author\b.*$/m)?.[0].trimEnd();
  const body = withoutAuthor(content);
  const next = author ? `${body}\n\n${author}\n` : `${body}\n`;
  if (next === current.replace(/\r\n/g, '\n')) return res.json({ message: 'Nothing changed', file });

  // If the old version cannot be copied, the article is left alone
  if (wiki.keepsVersions()) revisions.keepCopy(file, current);
  writeFile(filePath, next);
  try {
    revisions.recordEdit(file, req.username ?? null);
  } catch (historyError) {
    console.error(historyError);
  }
  res.json({ message: 'Article saved', file });
});

// 7. Lock or unlock an article (the admin of an Advanced wiki only)
app.post('/api/lock-article', wiki.accountsOnly, auth.requireUser, (req, res) => {
  if (!wiki.isAdmin(req.username)) return res.status(403).json({ error: 'Only the admin can lock articles' });
  const { file, locked } = req.body ?? {};
  if (typeof locked !== 'boolean') return res.status(400).json({ error: 'Say whether to lock or unlock' });
  if (!findArticle(file)) return res.status(404).json({ error: 'Article not found' });
  revisions.setLocked(file, locked);
  res.json({ file, locked });
});

// Failures such as an unwritable folder are answered with JSON too
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'The server could not complete the request' });
});

// ======= START SERVER =======
app.listen(PORT, (err) => {
  // Express 5 passes listen errors (such as a busy port) to this callback
  if (err) {
    console.error(`Could not start VeryWiki: ${err.message}`);
    process.exit(1);
  }
  console.log(`VeryWiki server running at http://localhost:${PORT}`);
});