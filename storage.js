// Reading and writing the files in data/.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    // Stop rather than overwrite a file that may only need a small repair
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
}

// Written to a temporary file first, so a crash cannot leave half a file
function writeFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

function writeJson(file, data) {
  writeFile(file, JSON.stringify(data, null, 2));
}

module.exports = { DATA_DIR, readJson, writeFile, writeJson };
