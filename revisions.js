// Each article's lock and edit history (data/history/), and the hidden copies of
// old versions (data/old-versions/). Neither folder is served by the website.
const fs = require('fs');
const path = require('path');
const { DATA_DIR, readJson, writeFile, writeJson } = require('./storage');

const HISTORY_DIR = path.join(DATA_DIR, 'history');
const OLD_DIR = path.join(DATA_DIR, 'old-versions');

const historyFile = file => path.join(HISTORY_DIR, `${file}.json`);

// Read from disk each time, so a reset or a restored backup needs nothing extra
function read(file) {
  return readJson(historyFile(file), { locked: false, revisions: [] });
}

// by is the editor's username, or null in a Simple wiki, which has no accounts
const entry = (action, by) => ({ date: new Date().toISOString(), action, by });

// A new article starts afresh, even if a deleted one had the same file name
function recordCreated(file, by) {
  writeJson(historyFile(file), { locked: false, revisions: [entry('created', by)] });
}

function recordEdit(file, by) {
  const history = read(file);
  writeJson(historyFile(file), { ...history, revisions: [...history.revisions, entry('edited', by)] });
}

function setLocked(file, locked) {
  writeJson(historyFile(file), { ...read(file), locked });
}

function keepCopy(file, content) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = path.join(OLD_DIR, file);
  // Two saves within the same millisecond must not share a file
  let target = path.join(folder, `${stamp}.aww`);
  for (let n = 2; fs.existsSync(target); n++) target = path.join(folder, `${stamp}-${n}.aww`);
  writeFile(target, content);
}

module.exports = { read, recordCreated, recordEdit, setLocked, keepCopy };
