const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.RENTTRUST_DATA_DIR || path.join(ROOT_DIR, 'data'));
const UPLOAD_DIR = path.resolve(process.env.RENTTRUST_UPLOAD_DIR || path.join(ROOT_DIR, 'uploads'));
const DOC_UPLOAD_DIR = path.join(UPLOAD_DIR, 'documents');
const PROP_UPLOAD_DIR = path.join(UPLOAD_DIR, 'properties');

for (const directory of [DATA_DIR, DOC_UPLOAD_DIR, PROP_UPLOAD_DIR]) {
  fs.mkdirSync(directory, { recursive: true });
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  DOC_UPLOAD_DIR,
  PROP_UPLOAD_DIR,
};
