// Local accounts: usernames, passwords and login sessions, saved in data/.
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { promisify } = require('util');
const { DATA_DIR, readJson, writeJson } = require('./storage');
const limits = require('./limits');

const scrypt = promisify(crypto.scrypt);

const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const COOKIE = 'verywiki_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

// ---------- Storage ----------

// retired holds the names of deleted accounts, which cannot be registered again
let store;
let sessions;

// Also called after a reset has removed the files
function reload() {
  store = readJson(USERS_FILE, { users: [], retired: [] });
  sessions = readJson(SESSIONS_FILE, []);
}
reload();

function saveStore(next) {
  writeJson(USERS_FILE, next);
  store = next;
}

function saveSessions(next) {
  const current = next.filter(s => s.expires > Date.now());
  writeJson(SESSIONS_FILE, current);
  sessions = current;
}

// Names are unique ignoring case
function sameName(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}

function findUser(name) {
  return store.users.find(u => sameName(u.username, name));
}

function nameTaken(name) {
  return Boolean(findUser(name)) || store.retired.some(r => sameName(r, name));
}

// ---------- Passwords ----------

// Frequently used passwords that are long enough to pass the length rule
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '11111111', '00000000', '87654321', '123123123',
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'qwertyui', 'qwerty123',
  'qwertyuiop', '1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx', 'asdfghjkl', 'abc12345', 'abcd1234',
  'iloveyou', 'sunshine', 'princess', 'football', 'baseball', 'superman', 'trustno1',
  'welcome1', 'letmein123', 'admin123', 'minecraft', 'starwars', 'computer'
]);

// For new passwords only; older, shorter ones still log in
function passwordProblem(password, username) {
  if (typeof password !== 'string' || password.length < 8) return 'The password needs at least 8 characters';
  if (password.length > 128) return 'The password is too long (128 characters at most)';
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(password)) return 'That password is too easy to guess';
  if (typeof username === 'string' && lower === username.toLowerCase()) return 'The password cannot be your username';
  return '';
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)).toString('hex');
  return { salt, hash };
}

async function passwordMatches(user, password) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const hash = await scrypt(password, user.salt, 64);
  return crypto.timingSafeEqual(hash, Buffer.from(user.hash, 'hex'));
}

function usernameProblem(username) {
  if (typeof username === 'string' && /^[a-z0-9_-]{3,20}$/i.test(username)) return '';
  return 'Usernames are 3 to 20 letters, numbers, underscores or hyphens';
}

function addUser(username, secret) {
  saveStore({ ...store, users: [...store.users, { username, ...secret, created: new Date().toISOString() }] });
}

async function verifyPassword(username, password) {
  const user = findUser(username);
  // The account may be changed or deleted while the password is being checked
  return Boolean(user) && await passwordMatches(user, password) && store.users.includes(user);
}

// verifyPassword with a limit on guessing. If it returns false, the response has
// already been sent.
async function checkPassword(req, res, username, password, status, message) {
  const address = limits.clientAddress(req);
  const key = `${address} ${String(username).slice(0, 20).toLowerCase()}`;
  // Counted before checking, so that many guesses sent at once are all counted
  const wait = limits.passwordByName.take(key) || limits.passwordByAddress.take(address);
  if (wait) {
    limits.tooMany(res, wait);
    return false;
  }
  if (!(await verifyPassword(username, password))) {
    res.status(status).json({ error: message });
    return false;
  }
  limits.passwordByName.clear(key);
  limits.passwordByAddress.forgive(address);
  return true;
}

// For the admin account chosen during setup: an existing account if the password
// matches, or else a new one. A new account is only saved by commit(), which
// returns false if the name was taken in the meantime.
async function prepareAccount(username, password) {
  const invalid = usernameProblem(username);
  if (invalid) return { status: 400, error: invalid };

  const existing = findUser(username);
  if (existing) {
    if (!(await verifyPassword(username, password))) {
      return { status: 403, error: 'That account already exists. Enter its password to make it the admin.' };
    }
    return { username: existing.username, commit: () => true };
  }

  const problem = passwordProblem(password, username);
  if (problem) return { status: 400, error: problem };
  if (nameTaken(username)) return { status: 409, error: 'That username is taken' };
  const secret = await hashPassword(password);
  return {
    username,
    commit() {
      if (nameTaken(username)) return false;
      addUser(username, secret);
      return true;
    }
  };
}

// ---------- Sessions ----------

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function readToken(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
}

function currentSession(req) {
  const token = readToken(req);
  if (!token) return;
  const tokenHash = sha256(token);
  return sessions.find(s => s.tokenHash === tokenHash && s.expires > Date.now());
}

// SameSite=Strict keeps other websites from acting as the logged-in user
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'strict', path: '/' };

// Only a hash of the token is saved, so the file cannot be used to log in
function startSession(req, res, username) {
  const token = crypto.randomBytes(32).toString('hex');
  const old = currentSession(req);
  saveSessions([
    ...sessions.filter(s => s !== old),
    { tokenHash: sha256(token), username, expires: Date.now() + SESSION_MS }
  ]);
  res.cookie(COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_MS });
}

function currentUser(req) {
  return currentSession(req)?.username ?? null;
}

function requireUser(req, res, next) {
  const session = currentSession(req);
  if (!session) return res.status(401).json({ error: 'Log in first' });
  req.username = session.username;
  next();
}

// ---------- API ----------

const router = express.Router();

router.post('/api/signup', async (req, res) => {
  const { username, password } = req.body ?? {};
  const invalid = usernameProblem(username);
  if (invalid) return res.status(400).json({ error: invalid });
  const problem = passwordProblem(password, username);
  if (problem) return res.status(400).json({ error: problem });

  const address = limits.clientAddress(req);
  const wait = limits.signup.take(address);
  if (wait) return limits.tooMany(res, wait);

  const secret = await hashPassword(password);
  // Checked after hashing, so two signups at once cannot both take the name
  if (nameTaken(username)) {
    limits.signup.forgive(address);
    return res.status(409).json({ error: 'That username is taken' });
  }

  addUser(username, secret);
  startSession(req, res, username);
  res.json({ username });
});

router.post('/api/login', async (req, res) => {
  const { username, password } = req.body ?? {};
  const wrong = 'Wrong username or password';
  if (typeof username !== 'string') return res.status(401).json({ error: wrong });
  if (!(await checkPassword(req, res, username, password, 401, wrong))) return;
  const user = findUser(username);
  startSession(req, res, user.username);
  res.json({ username: user.username });
});

router.post('/api/logout', (req, res) => {
  const session = currentSession(req);
  if (session) saveSessions(sessions.filter(s => s !== session));
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
  res.json({ username: null });
});

router.get('/api/me', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ username: currentUser(req) });
});

router.post('/api/change-password', requireUser, async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  // 403 rather than 401, which means "not logged in"
  if (!(await checkPassword(req, res, req.username, currentPassword, 403, 'The current password is wrong'))) return;
  const user = findUser(req.username);
  const problem = passwordProblem(newPassword, req.username);
  if (problem) return res.status(400).json({ error: problem });

  const secret = await hashPassword(newPassword);
  if (!store.users.includes(user)) return res.status(409).json({ error: 'The account changed. Try again.' });

  saveStore({ ...store, users: store.users.map(u => u === user ? { ...u, ...secret } : u) });
  // Log out everywhere else, then give this browser a new session
  saveSessions(sessions.filter(s => !sameName(s.username, user.username)));
  startSession(req, res, user.username);
  res.json({ username: user.username });
});

router.post('/api/delete-account', requireUser, async (req, res) => {
  if (!(await checkPassword(req, res, req.username, req.body?.password, 403, 'The password is wrong'))) return;
  const user = findUser(req.username);

  saveStore({
    users: store.users.filter(u => u !== user),
    retired: [...store.retired, user.username]
  });
  saveSessions(sessions.filter(s => !sameName(s.username, user.username)));
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
  res.json({ username: null });
});

// Failures such as an unwritable data folder are answered with JSON too
router.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'The server could not complete the request' });
});

module.exports = { router, requireUser, currentUser, startSession, checkPassword, prepareAccount, reload };
