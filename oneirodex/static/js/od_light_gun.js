// Light guns for the bundled player. The room says where a gun points and
// what is pressed; this turns it into what each engine calls a gun.
//
// The player knows one pointer with several fingers. The engines read it as a
// touchscreen: one finger is the trigger, two and three fingers are the other
// buttons. So there is one gun for each machine, whoever holds it.
(function () {
  'use strict';
  // port: where the gun is plugged in. device: the engine's own number for it.
  // folder: the engine's name for its settings. reload: fingers for a shot
  // beside the screen; without it the shot is aimed at the corner instead.
  var GUNS = {
    zapper: {
      core: 'fceumm', folder: 'FCEUmm', port: 2, device: 258,
      options: { fceumm_zapper_mode: 'touchscreen', fceumm_show_crosshair: 'disabled' },
    },
    superscope: {
      core: 'snes9x', folder: 'Snes9x', port: 2, device: 260, second: 2, start: 3,
      options: { snes9x_lightgun_mode: 'Touchscreen', snes9x_superscope_crosshair: '0' },
    },
    'snes-justifier': {
      core: 'snes9x', folder: 'Snes9x', port: 2, device: 516, reload: 2, start: 3,
      options: { snes9x_lightgun_mode: 'Touchscreen', snes9x_justifier1_crosshair: '0' },
    },
    menacer: {
      core: 'genesis_plus_gx', folder: 'Genesis Plus GX', port: 2, device: 516, second: 2, start: 3,
      options: { genesis_plus_gx_gun_input: 'touchscreen' },
    },
    'md-justifier': {
      core: 'genesis_plus_gx', folder: 'Genesis Plus GX', port: 2, device: 772, start: 3,
      options: { genesis_plus_gx_gun_input: 'touchscreen' },
    },
    phaser: {
      core: 'genesis_plus_gx', folder: 'Genesis Plus GX', port: 1, device: 260,
      options: { genesis_plus_gx_gun_input: 'touchscreen' },
    },
    guncon: {
      core: 'mednafen_psx_hw', folder: 'Beetle PSX HW', port: 1, device: 260, second: 2, start: 3,
      // Here one finger is the trigger even while it does not touch, so four rest.
      idle: 4, needs: /scph\d+\.bin$/i,
      options: { beetle_psx_hw_gun_input_mode: 'touchscreen', beetle_psx_hw_gun_cursor: 'off' },
    },
    'psx-justifier': {
      core: 'mednafen_psx_hw', folder: 'Beetle PSX HW', port: 1, device: 516, second: 2, start: 3,
      idle: 4, needs: /scph\d+\.bin$/i,
      options: { beetle_psx_hw_gun_input_mode: 'touchscreen', beetle_psx_hw_gun_cursor: 'off' },
    },
    // Arcade boards read the place from the pointer and the trigger from the buttons.
    arcade: {
      folder: 'FinalBurn Neo', port: 1, device: 6, buttons: true,
      options: { 'mame2003-plus_xy_device': 'pointer' },
    },
  };
  var FOLDER = '/home/web_user/remaps';
  // The engine's buttons for the trigger, the second button and start.
  var B = 0, A = 8, START = 3;

  var gun = null;
  var fingers = 0;
  var held = {};

  /** Plugs a gun in. Has to run before the player's script is loaded. */
  function plugIn(name) {
    gun = GUNS[name] || null;
    if (!gun) return null;
    var made;
    // The player's own class writes the engine's settings; ours go with them.
    Object.defineProperty(window, 'EJS_GameManager', {
      configurable: true,
      get: function () { return made; },
      set: function (Manager) {
        made = Manager;
        var original = Manager.prototype.getRetroArchCfg;
        Manager.prototype.getRetroArchCfg = function () {
          this.writeFile(FOLDER + '/' + gun.folder + '/' + gun.folder + '.rmp',
            'input_libretro_device_p' + gun.port + ' = "' + gun.device + '"\n');
          return original.call(this) + 'input_remapping_directory = "' + FOLDER + '"\n';
        };
      },
    });
    return gun;
  }

  function fire(canvas, type, x, y, count, changed) {
    var event = new Event(type, { bubbles: true, cancelable: true });
    var list = [];
    for (var i = 0; i < count; i++) {
      list.push({ identifier: i, clientX: x, clientY: y, screenX: x, screenY: y, pageX: x, pageY: y });
    }
    event.touches = type === 'touchend' ? [] : list;
    event.targetTouches = event.touches;
    event.changedTouches = changed ? list : [];
    canvas.dispatchEvent(event);
  }

  /**
   * x and y go from 0 to 1 over the picture; outside is beside the screen.
   * `down` is what is pressed: 0 nothing, 1 trigger, 2 second button, 3 start.
   */
  function aim(emulator, x, y, down) {
    var canvas = emulator && emulator.canvas;
    if (!gun || !canvas) return;
    var away = x < 0 || x > 1 || y < 0 || y > 1;
    var box = canvas.getBoundingClientRect();
    // The corner is where gun games look for a shot beside the screen. A finger
    // exactly on the edge does not count, so it stays just inside.
    var edge = gun.buttons ? 0 : 0.004;
    var px = box.left + (away ? edge : x) * box.width;
    var py = box.top + (away ? edge : y) * box.height;
    canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: px, clientY: py }));
    var press = function (button, on) {
      if (Boolean(held[button]) === on) return;
      held[button] = on;
      emulator.gameManager.simulateInput(0, button, on ? 1 : 0);
    };
    if (gun.buttons) {
      press(B, down === 1);
      press(A, down === 2);
    }
    if (!gun.start) press(START, down === 3);
    var want = gun.idle || 0;
    if (down === 1) want = away && gun.reload ? gun.reload : 1;
    else if (down === 2 && gun.second) want = gun.second;
    else if (down === 3 && gun.start) want = gun.start;
    if (want) fire(canvas, fingers && fingers === want ? 'touchmove' : 'touchstart', px, py, want, true);
    else if (fingers) fire(canvas, 'touchend', px, py, fingers, true);
    fingers = want;
  }

  window.odLightGun = { plugIn: plugIn, aim: aim };
})();
