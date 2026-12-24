// Copies the PWA files into www/ for the Capacitor Android build.
import {cpSync, rmSync, mkdirSync} from 'node:fs';
rmSync('www', {recursive: true, force: true});
mkdirSync('www');
for (const f of ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'src', 'assets']) cpSync(f, 'www/' + f, {recursive: true});
console.log('www/ ready');
