// Linux only: adds the app to your launcher.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
if (process.platform !== 'linux') { console.log('This step is for Linux. Use npm start.'); process.exit(); }
const root = path.resolve(__dirname, '..');
const dir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'applications');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'acebott-driver.desktop');
fs.writeFileSync(file, `[Desktop Entry]
Type=Application
Name=ACEBOTT Driver
Comment=Drive the ESP32 smart car
Exec="${require('electron')}" "${root}"
Categories=Game;
`);
console.log('Added', file);
