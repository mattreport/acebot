# The acebot car program

Replaces the program ACEBOTT ships on the car. It adds radar, auto-brake, line sensor tuning, edge guard, turn signals, a horn, the cat, smooth steering and home Wi-Fi. The ACEBOTT phone app's driving, lights, tunes and self-driving buttons use the same messages as before.

> **Status:** compiled for the ESP32 and tested on a computer with pretend sensors. Not yet run on a real car. Back up first, and keep the wheels off the ground the first time.

For the **ACEBOTT-ESP32-Car-Shield V2.0** only. The V1 shields drive their motors differently.

## Load it

You need `esptool`, from Espressif. On Arch, run `sudo pacman -S esptool`. Elsewhere, `pipx install esptool`. These commands are for version 5. On version 4, write `read_flash` and `write_flash`.

1. Turn the car's battery switch off and plug the car into the computer by USB.
2. Find its port: `ls /dev/ttyUSB* /dev/ttyACM*` on Linux, `ls /dev/cu.*` on a Mac, Device Manager on Windows.
3. **Save what's on the car now.** This takes several minutes. Keep the file somewhere safe.

       esptool --port /dev/ttyUSB0 --baud 115200 read-flash 0 0x400000 stock-backup.bin

4. From the repo folder, load the new program:

       esptool --port /dev/ttyUSB0 --baud 115200 write-flash 0 firmware/acebot_car.bin

5. Unplug USB and turn the battery on. The car gives two rising beeps when it's ready.

"Permission denied" on Linux means your user can't open the port. On Arch, run `sudo usermod -aG uucp $USER`. On Ubuntu or Debian, the group is `dialout`. Then log out and back in.

To update later, run `git pull` and repeat step 4. You don't need a new backup.

## Go back

    esptool --port /dev/ttyUSB0 --baud 115200 write-flash 0 stock-backup.bin

Without a backup, load "App Control" again from ACECode.

## First checks, wheels off the ground

1. Connect the app. Setup should say "Running acebot 2.2".
2. Try each direction and Stop. The yellow arrows in the app show which way each wheel should turn.
3. Put a hand in front of the sensor. The distance should follow it.
4. Hold W and bring your hand within 25 cm. The wheels should stop.
5. Hold W and close the app. The wheels should stop within about 2 seconds.
6. Press Left under Lights. If the right light blinks, tick "Swap left and right lights" in Setup.

## Change it

Open `acebot_car/acebot_car.ino` in the Arduino IDE with Espressif's **esp32** boards package (built with 3.3.0), choose **ESP32 Dev Module**, and upload. It needs no other libraries. `acebot_car.bin` doesn't update by itself when you change the code.

- `acebot_car.ino`: sensors, motors, behaviour and Wi-Fi
- `frame.h`: message reading
- `motion.h`: turning a move into four wheel speeds
- `sounds.h`: tunes and beeps
- `host/`: stand-ins that let `npm test` run this same code on a computer

## Wiring it expects

| Part | Pins |
| --- | --- |
| Motors | Serial to the shield, 9600 baud, RX 16, TX 17 |
| Distance sensor | Trigger 13, echo 14 |
| Head servo | 25 |
| Line sensor | Left 35, middle 36, right 39 |
| Lights | 12 and 2 |
| Buzzer | 33 |
| Shooter | 32 |

The pins and motor messages were confirmed on real V2.0 cars by [estape11/acebott](https://github.com/estape11/acebott) and [GregorHorvatH/esp32-car](https://github.com/GregorHorvatH/esp32-car).
