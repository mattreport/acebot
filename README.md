# acebot

A desktop app for driving an ACEBOTT ESP32 smart car (QD001 and similar) from a computer. It talks straight to the car over the car's own Wi-Fi, with no phone and no cloud.

![The app driving the practice car diagonally](docs/screenshot.png)

> **Status:** tested against a simulated car, not yet against a real one. For the first drive, put the car on a box with its wheels off the ground and check every direction and Stop.

## Run it

You need Node.js 22 or newer. Install while you have internet, before joining the car's Wi-Fi.

```sh
git clone https://github.com/mattreport/acebot.git
cd acebot
npm install
npm start
```

On Linux, `npm run add-to-launcher` adds it to your app launcher.

No car handy? Press **Practice without the car**.

## Connect to the car

1. Turn the car on. It must be running ACEBOTT's "App Control" program, the one the phone app uses.
2. Close the phone app. The car talks to one controller at a time.
3. Join the Wi-Fi network `ESP32-CAR`, password `12345678` (the default printed in the manual). "No internet" is expected.
4. Press **Connect**.

## Controls

| Input | Does |
| --- | --- |
| W A S D | Forward, slide left, back, slide right. Hold two for diagonals |
| Up and down arrows | Forward, back |
| Q E, or left and right arrows | Spin |
| Space or Esc | Stop |
| - = | Speed |
| L, F | Lights, shoot |
| Gamepad | Left stick drives, right stick spins, B stops, Y toggles lights, bumpers change speed, right trigger shoots |

The on-screen arrows work with a mouse too. The car moves only while you hold a control.

## How it works

```mermaid
flowchart LR
  A["Keyboard, mouse, gamepad"] --> B["Window<br>src/ui.js"]
  B -->|"direction, repeated while held"| C["Driver<br>src/car.js"]
  C -->|"TCP 192.168.4.1:100"| D["Car (ESP32)"]
  C -->|"TCP, this computer"| E["Practice car<br>src/practice-car.js"]
```

The app is built with Electron because a web page can't open the raw TCP connection the car needs.

1. The car creates its own Wi-Fi network and listens on port 100.
2. The window turns whatever you're holding into one of 11 moves, including stop.
3. The driver turns that move into a short message and sends it, only when something changes.
4. The car sets its four motors to match.

The car sends nothing useful back. The screen shows what the app last told the car, not what the car measured. The self-driving modes run on the car itself; the app only switches them on and off.

### Moving sideways

The car has mecanum wheels, with rollers set at an angle around the rim. Each wheel pushes partly sideways, so the mix of wheel directions decides where the car goes:

| Move | Front left | Front right | Rear left | Rear right |
| --- | --- | --- | --- | --- |
| Forward | forward | forward | forward | forward |
| Slide right | forward | back | back | forward |
| Forward right | forward | off | off | forward |
| Spin right | forward | back | forward | back |

The yellow arrows beside the wheels in the app show this as you drive.

### The messages

Every command is 13 bytes:

```
FF 55 0A  00 00 00 00 00 00  ACTION DEVICE 00 VALUE
```

`FF 55` marks the start and `0A` says 10 bytes follow. The car ignores the zeros, and there is no checksum. "Forward" is:

```
FF 55 0A  00 00 00 00 00 00  01 0C 00 01
```

| Action | Meaning |
| --- | --- |
| `01` | Do something now (uses device and value) |
| `03` | Standby: stop and leave any self-driving mode |
| `04` | Follow a line, 2 sensors |
| `05` | Follow a line, 3 sensors |
| `06` | Avoid obstacles |
| `07` | Follow what's in front |

| Device | Value |
| --- | --- |
| `02` Tilt servo | Angle, 0 to 180 |
| `03` Tune | 1 to 4 |
| `05` Lights | 0 off, 1 on |
| `08` Shooter | Ignored |
| `0C` Motors | 0 stop, 1 forward, 2 back, 3 left, 4 right, 5 forward left, 6 back left, 7 forward right, 8 back right, 9 spin left, 10 spin right |
| `0D` Speed | 0 to 255, used from the next move onward |

### Safety stops

Left alone, the car keeps doing the last thing it was told. The app guards against that:

- **You let go, or the window loses focus:** it sends a stop.
- **The window freezes:** the driver stops the car after 0.4 seconds without hearing that a control is still held.
- **The computer crashes or Wi-Fi drops:** the app sends byte `200` (`C8`) after every command and twice a second. If that was the last byte the car received and 3 seconds pass, the firmware hangs up and stops the motors.

### Firmware quirks it works around

- Changing the lights or speed cancels a self-driving mode but leaves the wheels turning. The app switches the mode straight back on.
- The car ignores everything while a tune plays, including stop. The app stops the car first and locks driving until the tune ends.
- The car remembers a self-driving mode after a disconnect. The app clears it on connecting.

## If something is off

- **Can't connect:** check you're still on `ESP32-CAR`, since some computers hop back to a network with internet. Turn off any VPN. On a Mac, allow local network access when asked.
- **Connection refused:** the car probably isn't running App Control. Load it again from ACECode.
- **Spins won't start:** tick "Nudge back before spinning" under Add-on parts.
- **Won't move at low speed:** the motors need a minimum push, usually around 150.
- **Tilt servo does nothing:** the firmware copy this was built from never switches that servo on.
- **No camera picture:** the default address is a best guess from other projects. Change it under Add-on parts.

## Code

| File | What it's for |
| --- | --- |
| `src/protocol.js` | The message format and codes |
| `src/car.js` | Connection, commands and safety stops |
| `src/practice-car.js` | Pretend car that reads messages the way the firmware does |
| `src/main.js`, `src/preload.js` | App startup, and the link between window and driver |
| `src/ui.js`, `src/index.html`, `src/style.css` | The window |
| `test/car.test.js` | Tests, run with `npm test` |

## Credit

The message format was worked out from the firmware copy in [Emmanuelprime/acebott-qd001-pro](https://github.com/Emmanuelprime/acebott-qd001-pro). This is an unofficial project, not affiliated with ACEBOTT.
