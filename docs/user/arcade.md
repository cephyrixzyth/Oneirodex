# The arcade

**Play → Arcade** is a building full of cabinets, and every cabinet is a game from your own library that you can walk up to and play. It works on a screen, on a phone and in a VR headset.

There are two kinds of arcade. **Every game**, **Arcade games** and **Console games** put all you have into halls of 24 cabinets, eight halls to a floor. **My arcade** is the one you build yourself, room by room.

## What you need

- **Games.** Arcade boards and Neo Geo games as `.zip` sets, and any console game that already plays in the browser. The buttons above the room show only one kind, and **Find a game** searches.
- **The EmulatorJS player.** If the page says the arcade cannot start games, an admin turns it on under **Admin → Emulators**.
- **A headset, if you like.** Open Oneirodex in the headset's browser over HTTPS, go to the arcade and choose **Enter VR**. Without one, everything works on the screen.

Oneirodex never supplies games or system files.

## Getting around

You start in the lobby. The door leads to the first room, and every room has a door to the next. The **Room** list below the picture and **Rooms and floors** on the board in each room work like a lift: they take you anywhere at once. The machine in the lobby teaches the controls and then plays a small game.

Machines nobody plays show the game's own clip or pictures. Switch that off, or let yourself hear the nearest one, under **Comfort, sound and graphics**.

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

## Building your own arcade

Choose **Build my arcade** below the room.

- **Rooms.** Add an empty room, or one that fills itself with the games you have and with every new one. Give each a name, a floor, one of seven looks, your own music, your own pictures as wallpaper, floor and ceiling, and, if you like, a lamp that flickers. **Closer to the lobby** and **Further back** change the order. When a room that fills itself is full, the next one is built behind it. A game you take out stays out.
- **Cabinets.** Choose one of the 24 spots on the floor plan, then a game. A cabinet holds up to twelve games; **Next game on this cabinet** switches between them. **Move it** puts it on another spot, and a taken spot swaps.
- **Looks.** Five shapes: upright, upright with a tall screen, a table, a dome that curves around you and three screens side by side. Paint, finish, colors, glass, the lit sign, the kind of picture and a number are yours to choose. What you leave alone follows from the game.
- **Controls.** Choose the panel, what each button presses, and a stick that only goes four ways for old maze games.
- **Your own files.** Side art, sign art, a frame around the screen, a clip and a sound. Pictures, `.mp4` and `.webm` clips and common sound files up to 64 MB each. Only you can see them.

- **Kept rooms.** **Keep** stores a copy of a room, and **Keep a copy of this room** in the arcade adds a picture of it. Put a copy back in place later, or build it as a new room.

In the arcade, the board's **This cabinet** page changes and moves cabinets too, so it also works in a headset. Your arcade belongs to your account and is the same on every device.

## Living rooms

**Add a living room with consoles** builds a room with TVs, consoles and shelves in place of cabinets. It starts with the systems you have most games of.

- **Shelves** hold your games, one system to a shelf, 48 at a time. **More games** shows the next ones.
- **Play.** Take a game from the shelf and put it into its console, then choose the TV. A game that does not fit says so. Some handhelds also take the games of the one before. PlayStation discs play here too, if they play in your browser.
- **Several at once.** Each console has a cable. **TV** on the page, or a click on the yellow plug and then on a TV, plugs it in elsewhere. Consoles stay on when you walk away, and get quieter with the distance. On **Low** graphics only the one you play keeps running, on **Standard** two do and on **High** three.
- **Handhelds** have their own screen. Pick one up and play it in your hand.
- **Things.** Pick things up, stack them, throw them. Put a thing into the bin to be rid of it, and **Bring back from the bin** if you did not mean to. **Hold it in place** makes a thing stay where it is. Furniture moves with **Move it** and **Turn it**.
- **Manuals.** Add **Manual** under **Build my arcade** for a game that has a walkthrough or manual, and read it in the room while you play. The page you were on is remembered.
- **Posters** show a game's cover or a picture of your own, and a game's label can be your own picture as well.

Everything stays where you left it. The buttons under the picture do all of this without aiming, for keyboards and phones.

| | Mouse | Headset |
|---|---|---|
| Take a thing | Click it | Squeeze the grip near it, or while pointing at it |
| Put it down | Click a place | Let go |
| Throw it | **Throw it** | Let go while moving your hand |
| Put a game in | Click the console | Hold it to the slot and let go |
| Play | Click the TV | Point at the TV and pull the trigger |
| Turn a page | Click the manual | Pull the trigger |

## Your hands in a headset

Controllers show up as gloves that close with the grip and the trigger. If your headset follows your bare hands, put the controllers down: pinch to choose or to take a thing, and on a cabinet press the buttons with your fingers and push the stick with your hand. Consoles in a living room need a controller or gamepad.

## Comfort

**Comfort, sound and graphics** below the room has walking or teleporting, turning in steps or smoothly, walking speed, eye height, a seated mode, player size, sound and the graphics level. **Automatic** lowers the graphics by itself when the picture gets slow. The choices stay on that device, so a headset and a PC can differ. If the picture stutters in a headset, choose **Low, for a steady picture** first.

## When an arcade game does not start

**Check this cabinet** looks at the player, the file and its companions and says what is wrong. The rest is down to arcade sets, which belong to a version of an emulator, so a set that works in one may not in another.

- **"Files are missing"** or a list of file names: the set does not match this engine. Choose another one under **Engine**. FinalBurn Neo is strict about a set's contents; MAME 2003-Plus accepts more older sets.
- **A clone needs its parent.** Keep the parent set, and system sets such as `neogeo.zip`, in the same folder as the game. Oneirodex hands them to the engine by themselves.
- **Keep the set's own file name.** `pacman.zip` works, `Pac-Man (US).zip` does not, because the engine knows the game by its file name.
- **Only `.zip` works in the browser.** A `.7z` set has to be packed again as `.zip`.
