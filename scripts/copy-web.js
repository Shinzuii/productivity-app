// Copies the website files into www/, which Capacitor packs into the app.
// Nothing is compiled or changed.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
const files = ['index.html', 'privacy.html', 'style.css', 'progress.js', 'alerts.js', 'config.js',
               'cloud.js', 'native.js', 'storage.js', 'game.js', 'render.js', 'extras.js', 'app.js', 'manifest.webmanifest',
               'icon-192.png', 'icon-512.png'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const file of files) fs.copyFileSync(path.join(root, file), path.join(out, file));
console.log(`Copied ${files.length} files to www/`);
