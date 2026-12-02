// Adds "receive shared files" to AndroidManifest.xml so the app appears in the Share list.
// Safe to run more than once.
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2] || path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(file)) {
  console.error('Cannot find ' + file + '. Run this from the project folder (where package.json is).');
  process.exit(1);
}
let x = fs.readFileSync(file, 'utf8');
if (x.includes('android.intent.action.SEND_MULTIPLE')) {
  console.log('Already patched. Nothing to do.');
  process.exit(0);
}
const snippet = `
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="*/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="*/*" />
            </intent-filter>
        `;
const i = x.indexOf('</activity>');
if (i < 0) { console.error('No </activity> found in manifest.'); process.exit(1); }
x = x.slice(0, i) + snippet.replace(/\s+$/, '\n        ') + x.slice(i);
fs.writeFileSync(file, x);
console.log('Manifest patched: app will now appear in the Share list.');
