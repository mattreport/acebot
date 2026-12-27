# acebot

A desktop app and a matching car program for an ACEBOTT ESP32 smart car (QD001 with the V2.0 shield). The app talks straight to the car over Wi-Fi, with no phone and no cloud.

![The app driving a curve in the practice room, with radar](docs/screenshot.png)

> **Status:** tested with simulated hardware, not yet on a real car. For the first drive, put the car on a box with its wheels off the ground and check every direction and Stop.

## Run it

You need Node.js 22 or newer. The tests also need `g++`. Install while you have internet, before joining the car's Wi-Fi.

```sh
git clone https://github.com/mattreport/acebot.git
cd acebot
npm install
npm start
```

On Linux, `npm run add-to-launcher` adds it to your app launcher.

No car handy? Press **Practice without the car**.

## Two car programs

The app works with either program and detects which one the car has.

| | ACEBOTT's own | acebot |
| --- | --- | --- |
| Driving, speed, lights, tunes, self-driving modes | Yes | Yes |
| Recorded and built routines, beginner mode | Yes | Yes |
| Radar and auto-brake | No | Yes |
| Line sensor readings and tuning, edge guard | No | Yes |
| Curves, and speed that follows a gamepad stick | No | Yes |
| Turn signals, horn, cat, your own music, guard | No | Yes |
| Dances | Yes, with music on the computer | Yes |
| Driving over your home Wi-Fi | No | Yes |

To load the acebot program, see [firmware/README.md](firmware/README.md). It covers backing up the original first.

## Connect to the car

1. Turn the car on. It must be running the acebot program, or ACEBOTT's "App Control".
2. Close the phone app. The car talks to one controller at a time.
3. Join the Wi-Fi network `ESP32-CAR`, password `12345678` (the default printed in the manual). "No internet" is expected.
4. Press **Connect**.

## Controls

| Input | Does |
| --- | --- |
| W A S D | Forward, slide left, back, slide right. Hold two for diagonals |
| Up and down arrows | Forward, back |
| Q E, or left and right arrows | Spin. Hold with W or S to curve |
| Space or Esc | Stop |
| - = | Speed |
| L, H, F | Lights, horn, shoot |
| Gamepad | Left stick drives, right stick spins, A is the horn, B stops, Y toggles lights, bumpers change speed, right trigger shoots |

The on-screen arrows work with a mouse too. The car moves only while you hold a control.

The camera, shooter and tilt controls are hidden until you tick the box in Setup.

## Features

- **Radar:** the head sweeps while you're not driving forward. Dots are echoes, out to 2 metres.
- **Auto-brake:** slows down, then stops at the distance you set. It looks straight ahead only, so it can't protect sliding, spinning or reversing. Soft, thin or angled things can be missed.
- **Follow me:** the head tracks the nearest thing within 70 cm, and the car turns to face it, then keeps roughly 12 to 27 cm away. It can't tell a person from a chair, so start it in open space with you closest. If it swings past you or turns too little, change `FOLLOW_MS_PER_DEG` in the car program.
- **Line sensor:** save a reading over floor and over tape, and line following uses those instead of a fixed cutoff.
- **Edge guard:** save a reading with the car lifted, and it stops when the floor disappears. It's off each time you connect. Don't rely on it on tables or stairs.
- **Cat:** when idle, it looks around, stares at the nearest thing, and chirps if you get close. It never moves the wheels.
- **Routines:** record your driving or build a list of steps, then replay or repeat it. Any key takes over, and so does leaving the window. Replays drift, because the car can't measure how far it has gone.
- **Music:** draw a loop of up to 16 steps, set the tempo and notes, then save it. Loops keep playing while you drive, until you press Stop loop. Hold a note name to play it live. You can also play on the computer to try things out. The buzzer plays one note at a time and has no volume control.
- **Dance:** eight beats of moves, lights and head turns, in time with any loop. Pick your own, or press Surprise me. Any drive key takes over.
- **Guard:** the car sits still, learns the room, then sounds a siren and flashes when something new comes within the distance you set. Each alarm is listed in the app. Something left in the same spot is accepted as part of the room after about three alarms. It covers the front half only, and the app has to stay open. It's a toy, not a security system.
- **Beginner mode:** caps the speed, keeps auto-brake on and hides most buttons.
- **Home Wi-Fi:** the car joins your network and keeps its own running too. The password is stored unencrypted on the car. Anyone on that network can connect to the car.

## How it works

```mermaid
flowchart LR
  A["Keyboard, mouse, gamepad"] --> B["Window<br>src/ui.js, src/routines.js"]
  B -->|"direction, repeated while held"| C["Driver<br>src/car.js"]
  C <-->|"commands out, readings back<br>TCP port 100"| D["Car (ESP32)<br>firmware/acebot_car"]
  C -->|"TCP, this computer"| E["Practice car<br>src/practice-car.js"]
```

The app is built with Electron because a web page can't open the raw TCP connection the car needs.

1. The car creates its own Wi-Fi network and listens on port 100.
2. The window turns whatever you're holding into a move: how much forward, sideways and turn.
3. The driver turns that move into a short message and sends it, only when something changes.
4. The car sets its four motors to match.

With the acebot program, the car sends back its distance and line readings several times a second. With ACEBOTT's program it sends nothing, so the screen shows only what the app last asked for.

Self-driving modes, auto-brake and edge guard all run on the car, so Wi-Fi delays don't slow their reactions. If the connection drops, the car stops. Wi-Fi and driving run on separate cores of its processor, so a stalled connection can't freeze the motors.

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

Every command follows the layout ACEBOTT's program uses:

```
FF 55 LEN  00 00 00 00 00 00  ACTION DATA...
```

`FF 55` marks the start and `LEN` counts the bytes after it. There is no checksum. "Forward" is:

```
FF 55 0A  00 00 00 00 00 00  01 0C 00 01
```

| Action | Data | Meaning |
| --- | --- | --- |
| `01` | device, 0, value | Do something now, from the table below |
| `03` | | Standby: stop and leave any self-driving mode |
| `04` `05` | | Follow a line with 2 or 3 sensors |
| `06` `07` | | Avoid obstacles, follow what's in front |

The acebot program adds these. ACEBOTT's program ignores them.

| Action | Data | Meaning |
| --- | --- | --- |
| `20` | | Hello. The car replies with its version and starts sending readings |
| `21` | forward, right, clockwise | Drive. Each is -100 to 100 |
| `22` | setting, value | 1 auto-brake, 2 brake distance in cm, 3 edge guard, 4 radar, 5 cat, 6 automatic signals, 7 swap lights |
| `23` | 0 floor, 1 tape, 2 air, 3 forget | Save a line sensor reading |
| `24` | 1 horn, 2 chirp | Play a sound |
| `25` | angle | Turn the head. 90 is ahead, higher is left |
| `26` | 0 off, 1 left, 2 right, 3 both | Turn signals |
| `27` `28` | name length, name, password | Join or forget home Wi-Fi |
| `29` | 1 play or 3 play joined, step length in ms (2 bytes), then a note per step | Play a loop. 0 stops it |
| `2B` | distance in cm, 1 for no siren, seconds to wait | Guard. Standby ends it |
| `2A` | note | Play a note for up to 3 seconds. 0 stops it |

Notes are MIDI numbers, where 60 is middle C. The range is 48 to 96, and 0 is a rest.

Replies are lines of text:

| Line | Meaning |
| --- | --- |
| `H,version` | Answer to hello |
| `P,angle,mm` | One distance reading. 0 means no echo |
| `T,front,left,middle,right,tape,flags,mode` | Sensor summary, about 6 times a second |
| `G,stage,angle,mm` | Guard: waiting, learning, watching or alarm |
| `L,step` | The loop reached this step |
| `W,status,address` | Home Wi-Fi status |
| `E,code` | Something was refused, and why |

Devices for action `01`:

| Device | Value |
| --- | --- |
| `02` Tilt servo | Angle, 0 to 180 |
| `03` Tune | 1 to 4 |
| `05` Lights | 0 off, 1 both. The acebot program adds 2 left, 3 right |
| `08` Shooter | Ignored |
| `0C` Motors | 0 stop, 1 forward, 2 back, 3 left, 4 right, 5 forward left, 6 back left, 7 forward right, 8 back right, 9 spin left, 10 spin right |
| `0D` Speed | 0 to 255, used from the next move onward |

### Safety stops

Left alone, the car keeps doing the last thing it was told. The app guards against that:

- **You let go, or the window loses focus:** it sends a stop.
- **The window freezes:** the driver stops the car after 0.4 seconds without hearing that a control is still held.
- **The computer crashes or Wi-Fi drops:** the app sends byte `200` (`C8`) twice a second. The acebot program stops the motors after 1.5 seconds of silence. ACEBOTT's program does it after 3.

### Quirks of ACEBOTT's program it works around

- Changing the lights or speed cancels a self-driving mode but leaves the wheels turning. The app switches the mode straight back on.
- The car ignores everything while a tune plays, including stop. The app stops the car first and locks driving until the tune ends.
- The car remembers a self-driving mode after a disconnect. The app clears it on connecting.

## If something is off

- **Can't connect:** check you're still on `ESP32-CAR`, since some computers hop back to a network with internet. Turn off any VPN. On a Mac, allow local network access when asked.
- **Connection refused:** the car isn't running a program the app can talk to. Load the acebot one, or App Control from ACECode.
- **Spins won't start (ACEBOTT's program):** tick "Nudge back before spinning" in Setup.
- **Car won't go forward:** auto-brake may see something, or the distance sensor may be blocked by a wire. Check the radar.
- **Slides sideways badly:** seen from above, the wheel rollers should form an X.
- **Wheels don't turn on USB power:** the motors need the battery on.
- **Won't move at low speed:** the motors need a minimum push, usually around 150.
- **Radar looks frozen or shows no echoes:** check the sensor's cable, and that the head can turn freely.
- **No camera picture:** the default address is a best guess from other projects. Change it in Setup.

## Code

| File | What it's for |
| --- | --- |
| `src/protocol.js` | The message format and codes |
| `src/car.js` | Connection, commands and safety stops |
| `src/moves.js` | Moves, and which wheels they use |
| `src/routines.js` | Recording and playing routines |
| `src/music.js`, `src/ui-music.js` | Scales and loops, and the Music page |
| `src/dance.js`, `src/ui-dance.js` | Dances, and the Dance page |
| `src/ui-guard.js` | The Guard page |
| `src/practice-car.js` | Pretend car in a pretend room |
| `src/main.js`, `src/preload.js` | App startup, and the link between window and driver |
| `src/ui.js`, `src/index.html`, `src/style.css` | The window |
| `firmware/acebot_car/` | The car program |
| `firmware/acebot_car.bin` | The same program, compiled and ready to load |
| `test/` | Tests, run with `npm test`. They run the real car program with pretend sensors |

## Credit

The message format was worked out from the firmware copy in [Emmanuelprime/acebott-qd001-pro](https://github.com/Emmanuelprime/acebott-qd001-pro). The V2.0 shield's pins and motor messages come from [estape11/acebott](https://github.com/estape11/acebott) and [GregorHorvatH/esp32-car](https://github.com/GregorHorvatH/esp32-car). This is an unofficial project, not affiliated with ACEBOTT.
