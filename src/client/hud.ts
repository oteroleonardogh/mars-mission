import { METERS_PER_UNIT } from './world/map.ts';
import type { Telemetry } from './world/scene.ts';

export const LINK_STATE = {
  ONLINE: 'online',
  OFFLINE: 'offline',
} as const;

export type LinkState = (typeof LINK_STATE)[keyof typeof LINK_STATE];

const LINK_LABEL: Record<LinkState, string> = {
  [LINK_STATE.ONLINE]: 'Link to Mission Control: online',
  [LINK_STATE.OFFLINE]: 'Link to Mission Control: offline',
};

const MAX_LOG_ENTRIES = 40;
/** The numbers change on every frame; the panel is repainted a few times per second. */
const TELEMETRY_INTERVAL_MS = 100;

export interface Hud {
  setLink(state: LinkState): void;
  /** Adds a line to the mission log, newest first. */
  log(message: string): void;
  showTelemetry(telemetry: Telemetry): void;
  /** Adds a picture taken by the rover to the gallery. Returns its number, starting at 1. */
  addPicture(url: string): number;
  /** Selects exactly these pictures in the gallery and brings the first one into view. */
  selectPictures(numbers: readonly number[]): void;
  /** Empties the log and the gallery, for a new mission. */
  clear(): void;
  /** Replaces the whole display with a message, when the 3D view cannot start. */
  fail(message: string): void;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page is missing its #${id} element`);
  return element as T;
}

/** A distance in map units as text, for example "12.3 m". */
export function meters(units: number): string {
  return `${(units * METERS_PER_UNIT).toFixed(1)} m`;
}

/** A signed offset as a distance and a compass letter, for example "12.3 m W". */
function bearing(units: number, positive: string, negative: string): string {
  return `${meters(Math.abs(units))} ${units < 0 ? negative : positive}`;
}

export function createHud(): Hud {
  const link = byId('link');
  const log = byId('log');
  const pictures = byId('pictures');
  const noPictures = byId('no-pictures');
  const fields = {
    position: byId('telemetry-position'),
    legTotal: byId('telemetry-leg-total'),
    legTravelled: byId('telemetry-leg-travelled'),
    legRemaining: byId('telemetry-leg-remaining'),
    distance: byId('telemetry-distance'),
  };

  let lastPaint = 0;

  return {
    setLink(state) {
      link.dataset.state = state;
      link.textContent = LINK_LABEL[state];
    },

    log(message) {
      const entry = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = new Date().toLocaleTimeString([], { hour12: false });
      entry.append(time, ` ${message}`);
      log.prepend(entry);
      while (log.childElementCount > MAX_LOG_ENTRIES) log.lastElementChild?.remove();
    },

    showTelemetry(telemetry) {
      const now = performance.now();
      if (now - lastPaint < TELEMETRY_INTERVAL_MS) return;
      lastPaint = now;

      const east = bearing(telemetry.offset.x, 'E', 'W');
      const south = bearing(telemetry.offset.y, 'S', 'N');
      fields.position.textContent = `${east}, ${south}`;
      fields.legTotal.textContent = meters(telemetry.legLength);
      fields.legTravelled.textContent = meters(telemetry.legTravelled);
      fields.legRemaining.textContent = meters(telemetry.legLength - telemetry.legTravelled);
      fields.distance.textContent = meters(telemetry.distanceFromStart);
    },

    addPicture(url) {
      const number = pictures.childElementCount + 1;
      const figure = document.createElement('figure');
      const image = document.createElement('img');
      image.src = url;
      image.alt = `Picture ${number} taken by the rover`;
      const caption = document.createElement('figcaption');
      caption.textContent = `Picture ${number}`;
      figure.append(image, caption);
      pictures.append(figure);
      noPictures.hidden = true;
      return number;
    },

    selectPictures(numbers) {
      Array.from(pictures.children).forEach((figure, index) => {
        if (numbers.includes(index + 1)) figure.setAttribute('aria-current', 'true');
        else figure.removeAttribute('aria-current');
      });
      pictures
        .querySelector('[aria-current]')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },

    clear() {
      log.replaceChildren();
      pictures.replaceChildren();
      noPictures.hidden = false;
    },

    fail(message) {
      const notice = document.createElement('p');
      notice.className = 'failure';
      notice.textContent = message;
      byId('viewport').replaceChildren(notice);
    },
  };
}
