import type { MapPoint } from '../shared/protocol.ts';
import { addPictureAt, type PicturePoint } from './picture-points.ts';
import type { World } from './world/scene.ts';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** The drawing is a round chip, 26 units wide, whose tip ends at the bottom middle of the box. */
const PIN_VIEW_BOX = '0 0 26 33';
const PIN_OUTLINE = 'M13 32 L8.6 24.2 A12 12 0 1 1 17.4 24.2 Z';
/** The camera: a body with a viewfinder bump, and the lens cut out of it. */
const CAMERA_GLYPH =
  'M7.5 9 H9.6 L10.8 7.2 H15.2 L16.4 9 H18.5 A1.5 1.5 0 0 1 20 10.5 V16.5 A1.5 1.5 0 0 1 18.5 18 ' +
  'H7.5 A1.5 1.5 0 0 1 6 16.5 V10.5 A1.5 1.5 0 0 1 7.5 9 Z ' +
  'M13 10.2 A3.2 3.2 0 1 0 13 16.6 A3.2 3.2 0 1 0 13 10.2 Z';
const LENS = { x: 13, y: 13.4, radius: 1.7 } as const;

export interface Markers {
  /** Marks the point where a picture was taken, or adds the picture to the marker already there. */
  add(point: MapPoint, picture: number): void;
  /** Removes every marker and the selection, for a new mission. */
  clear(): void;
}

interface Marker {
  button: HTMLButtonElement;
  count: HTMLSpanElement;
}

function svgElement(name: string, attributes: Record<string, string>): SVGElement {
  const element = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
  return element;
}

function createIcon(): SVGElement {
  const icon = svgElement('svg', { viewBox: PIN_VIEW_BOX, 'aria-hidden': 'true' });
  icon.append(
    svgElement('path', { class: 'marker-pin', d: PIN_OUTLINE }),
    svgElement('path', { class: 'marker-glyph', d: CAMERA_GLYPH, 'fill-rule': 'evenodd' }),
    svgElement('circle', {
      class: 'marker-glyph',
      cx: String(LENS.x),
      cy: String(LENS.y),
      r: String(LENS.radius),
    }),
  );
  return icon;
}

/** Names the pictures too, so markers with the same count do not sound the same. */
function describe(pictures: readonly number[]): string {
  const noun = pictures.length === 1 ? 'picture' : 'pictures';
  return `${pictures.length} ${noun} taken here: ${noun} ${pictures.join(', ')}`;
}

/**
 * Keeps a button over every point where the rover took pictures. `onSelect` gets the numbers of
 * the pictures to select, or an empty list when nothing is selected any more.
 */
export function createMarkers(
  layer: HTMLElement,
  world: World,
  onSelect: (pictures: readonly number[]) => void,
): Markers {
  let points: readonly PicturePoint[] = [];
  /** One marker for each point, in the same order. */
  let markers: Marker[] = [];
  let selected: number | null = null;

  function select(index: number | null): void {
    selected = index;
    markers.forEach(({ button }, other) => {
      button.setAttribute('aria-pressed', String(other === index));
    });
    onSelect(index === null ? [] : (points[index]?.pictures ?? []));
  }

  function createMarker(index: number): Marker {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'marker';
    button.setAttribute('aria-pressed', 'false');
    const count = document.createElement('span');
    count.className = 'marker-count';
    button.append(createIcon(), count);
    button.addEventListener('click', () => select(selected === index ? null : index));
    layer.append(button);
    return { button, count };
  }

  function placeMarkers(): void {
    markers.forEach(({ button }, index) => {
      const place = points[index];
      if (!place) return;
      const { x, y, inside } = world.project(place.point);
      button.hidden = !inside;
      if (inside) button.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    });
  }
  world.onFrame = placeMarkers;

  // The markers cover the map, and the wheel has to keep zooming it when the pointer is on one.
  layer.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      world.canvas.dispatchEvent(new WheelEvent(event.type, event));
    },
    { passive: false },
  );

  return {
    add(point, picture) {
      points = addPictureAt(points, point, picture);
      points.forEach(({ pictures }, index) => {
        const marker = (markers[index] ??= createMarker(index));
        marker.button.setAttribute('aria-label', describe(pictures));
        marker.count.textContent = String(pictures.length);
        marker.count.hidden = pictures.length === 1;
        // The new picture belongs to the selection when its marker is the selected one.
        if (index === selected && pictures.includes(picture)) onSelect(pictures);
      });
      placeMarkers();
    },

    clear() {
      points = [];
      markers = [];
      layer.replaceChildren();
      select(null);
    },
  };
}
