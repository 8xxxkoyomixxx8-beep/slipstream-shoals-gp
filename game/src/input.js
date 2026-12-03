// Keyboard state: a flat record of what is held right now, read by the race each step.
// Arrows and WASD both drive; Shift (or K) drifts; Enter starts and restarts; P pauses; M mutes.

export function createInput() {
  const held = new Set();
  const pressed = new Set(); // keys that went down since the last step (edge trigger)

  const CODE_ALIASES = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ShiftLeft: 'drift', ShiftRight: 'drift', KeyK: 'drift',
    Enter: 'confirm', Space: 'confirm',
    KeyP: 'pause', KeyM: 'mute',
  };
  const GAME_CODES = new Set(Object.keys(CODE_ALIASES));

  function onKeyDown(event) {
    if (GAME_CODES.has(event.code)) event.preventDefault();
    const name = CODE_ALIASES[event.code];
    if (name === undefined) return;
    if (!held.has(name)) pressed.add(name);
    held.add(name);
  }
  function onKeyUp(event) {
    const name = CODE_ALIASES[event.code];
    if (name !== undefined) held.delete(name);
  }
  function onBlur() {
    held.clear();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    /** -1, 0 or 1: the steering direction held this step. */
    steer() {
      return (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    },
    up: () => held.has('up'),
    down: () => held.has('down'),
    drift: () => held.has('drift'),
    /** True once per physical press of the named action; consumes the press. */
    tapped(name) {
      const was = pressed.has(name);
      pressed.delete(name);
      return was;
    },
    /** Discard any queued presses (used when a screen changes under the player's fingers). */
    flush() {
      pressed.clear();
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}
