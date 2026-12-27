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

const commands = {
  connect: ({ host, port, speed }) => { car.disconnect(); endPractice(); car.connect(host, port, speed); },
  practice: async ({ speed }) => {
    car.disconnect(); endPractice();
    practice = new PracticeCar();
    car.connect('127.0.0.1', await practice.listen(), speed);
  },
  disconnect: () => { car.disconnect(); endPractice(); },
  drive: (d) => car.drive(d),
  halt: () => car.halt(),
  mode: (m) => car.setMode(m),
  speed: (v) => car.setSpeed(v),
  lights: (v) => car.setLights(v),
  tune: (n) => car.playTune(n),
  servo: (v) => car.setServo(v),
  shoot: () => car.shoot(),
  nudge: (v) => { car.nudge = !!v; },
};
ipcMain.on('command', (event, name, arg) => {
  if (event.sender === win?.webContents && Object.hasOwn(commands, name)) commands[name](arg);
});

function open() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 860, minHeight: 620,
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
