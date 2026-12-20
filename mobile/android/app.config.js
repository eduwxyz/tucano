// Firebase's client file (notifications with the app closed) stays out of Git (README.md).
// Without it, the notifications are only local.
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const file = './google-services.json';
  if (fs.existsSync(path.resolve(__dirname, file))) config.android.googleServicesFile = file;
  return config;
};
