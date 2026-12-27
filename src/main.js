const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { Car } = require('./car');
const { PracticeCar } = require('./practice-car');

const car = new Car();
let win = null;
let practice = null;

function endPractice() { practice?.close(); practice = null; }

car.on('state', (s) => {
  if (win && !win.isDestroyed()) win.webContents.send('state', { ...s, practice: !!practice });
});

for (const name of ['ping', 'sensors', 'step', 'guard']) car.on(name, (v) => { if (win && !win.isDestroyed()) win.webContents.send(name, v); });

const commands = {
  connect: ({ host, port, speed }) => { car.disconnect(); endPractice(); car.connect(host, port, speed); },
  practice: async ({ speed, stock }) => {
    car.disconnect(); endPractice();
    practice = new PracticeCar({ stock });
    car.connect('127.0.0.1', await practice.listen(), speed);
  },
  disconnect: () => { car.disconnect(); endPractice(); },
  drive: (d) => car.drive(d),
  halt: () => car.halt(),
  mode: (m) => car.setMode(m),
  guard: (o) => car.guard(o),
  speed: (v) => car.setSpeed(v),
  lights: (v) => car.setLights(v),
  tune: (n) => car.playTune(n),
  servo: (v) => car.setServo(v),
  shoot: () => car.shoot(),
  horn: () => car.horn(),
  loop: (l) => car.loop(l),
  note: (n) => car.note(n),
  look: (v) => car.look(v),
  signal: (v) => car.signal(v),
  set: (patch) => car.set(patch),
  calibrate: (what) => car.calibrate(what),
  joinWifi: (v) => car.joinWifi(v),
  forgetWifi: () => car.forgetWifi(),
  nudge: (v) => { car.nudge = !!v; },
};
ipcMain.on('command', (event, name, arg) => {
  if (event.sender === win?.webContents && Object.hasOwn(commands, name)) commands[name](arg);
});

function open() {
  win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 1000, minHeight: 640,
    backgroundColor: '#1d5a55', autoHideMenuBar: true, title: 'ACEBOTT Driver',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('blur', () => car.stopDriving());
  win.webContents.on('render-process-gone', () => car.halt());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { car.disconnect(); endPractice(); });
