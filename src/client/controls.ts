import { byId } from './hud.ts';
import { nextSpeed, SPEED_FACTORS, type SpeedFactor } from './world/pace.ts';
import type { World } from './world/scene.ts';
import { ZOOM_DIRECTION } from './world/zoom.ts';

/** The buttons at the bottom of the page. */
export interface Controls {
  /** Makes the view follow the rover or not, and shows it on the button. */
  setFollowing(following: boolean): void;
}

function onClick(id: string, action: (button: HTMLElement) => void): void {
  const button = byId<HTMLButtonElement>(id);
  button.addEventListener('click', () => action(button));
}

function isPressed(button: HTMLElement): boolean {
  return button.getAttribute('aria-pressed') === 'true';
}

function setPressed(button: HTMLElement, pressed: boolean): void {
  button.setAttribute('aria-pressed', String(pressed));
}

export function createControls(world: World, restartMission: () => void): Controls {
  const followButton = byId<HTMLButtonElement>('toggle-follow');
  let speed: SpeedFactor = SPEED_FACTORS[0];

  function setFollowing(following: boolean): void {
    setPressed(followButton, following);
    world.setFollowing(following);
  }

  onClick('toggle-pause', (button) => {
    const paused = !isPressed(button);
    setPressed(button, paused);
    button.textContent = paused ? 'Resume' : 'Pause';
    world.setPaused(paused);
  });
  onClick('toggle-follow', (button) => setFollowing(!isPressed(button)));
  onClick('zoom-out', () => world.zoom(ZOOM_DIRECTION.OUT));
  onClick('zoom-in', () => world.zoom(ZOOM_DIRECTION.IN));
  onClick('speed', (button) => {
    speed = nextSpeed(speed);
    button.textContent = `Speed ${speed}x`;
    world.setSpeed(speed);
  });
  onClick('restart', restartMission);

  return { setFollowing };
}
