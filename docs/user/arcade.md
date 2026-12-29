# The arcade

**Play → Arcade** is a room full of cabinets, and every cabinet is a game from your own library that you can walk up to and play. It works on a screen, on a phone and in a VR headset.

## What you need

- **Games.** Arcade boards and Neo Geo games as `.zip` sets, and any console game that already plays in the browser. Use the buttons above the room to show only one kind, or search for a game. Each hall holds 24 cabinets; **Next hall** brings the next 24.
- **The EmulatorJS player.** If the page says the arcade cannot start games, an admin turns it on under **Admin → Emulators**.
- **A headset, if you like.** Open Oneirodex in the headset's browser over HTTPS, go to the arcade and choose **Enter headset**. Without one, everything works on the screen.

Oneirodex never supplies games or system files.

## Playing

| | Keyboard and mouse | Gamepad | Headset |
|---|---|---|---|
| Look | Drag | – | Your head |
| Walk | `W` `A` `S` `D` or arrow keys | – | Left stick, or teleport |
| Turn | Drag | – | Right stick |
| Choose a cabinet | Click it | – | Point and pull the trigger |
| Insert a coin | Click again, `Enter`, `Space` or `5` | **Select** | Take a coin with the grip and push it in the slot |
| Start | `1` or `Enter` | **Start** | Press the left stick |
| Move in the game | Arrow keys | D-pad or stick | Left stick |
| Buttons | `Z` `X` `A` `S` `Q` `W` | Face and shoulder buttons | Triggers, `A` `B` `X` `Y` |
| Leave | `Esc` | – | Press the right stick |

On a phone, a stick and buttons appear under the room while you play. USB arcade sticks count as gamepads, including ones that report their lever as a hat.

Oneirodex keeps your place when you leave a cabinet and opens it there next time, high scores included. Turn that off under **Comfort, sound and graphics**.

Play-time limits count here too. When a child's time is up the game pauses and they can ask for more.

## Comfort

**Comfort, sound and graphics** below the room has walking or teleporting, turning in steps or smoothly, walking speed, eye height, a seated mode, player size, sound and three levels of graphics. The choices stay on that device, so a headset and a PC can differ. If the picture stutters in a headset, choose **Low, for a steady picture** first.

## When an arcade game does not start

Arcade sets belong to a version of an emulator, so a set that works in one may not in another.

- **"Files are missing"** or a list of file names: the set does not match this engine. Choose **another engine** next to the message. FinalBurn Neo is strict about a set's contents; MAME 2003-Plus accepts more older sets.
- **A clone needs its parent.** Keep the parent set, and system sets such as `neogeo.zip`, in the same folder as the game. Oneirodex hands them to the engine by themselves.
- **Keep the set's own file name.** `pacman.zip` works, `Pac-Man (US).zip` does not, because the engine knows the game by its file name.
- **Only `.zip` works in the browser.** A `.7z` set has to be packed again as `.zip`.
