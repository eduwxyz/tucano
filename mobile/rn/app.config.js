// Both Android clients use the same package. Keep unconfigured development builds local-only.
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const file = '../android/app/google-services.json';
  if (fs.existsSync(path.resolve(__dirname, file))) config.android.googleServicesFile = file;
  return config;
};
