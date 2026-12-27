import './style.css';

import { io, type Socket } from 'socket.io-client';

import {
  INSTRUCTION_TYPE,
  ROVER_NICKNAME,
  type RoverInstruction,
  type RoverToServerEvents,
  type ServerToRoverEvents,
} from '../shared/protocol.ts';
import { byId, createHud, LINK_STATE, meters } from './hud.ts';
import { createMarkers } from './markers.ts';
import { nextSpeed, SPEED_FACTORS, type SpeedFactor } from './world/pace.ts';
import { createWorld, type World } from './world/scene.ts';

/** The rover has no real camera: these stand in for what it would send back. */
const PICTURES = ['/img/life_on_mars.jpg', '/img/mars3.jpg', '/img/080309_mars_3.jpg'] as const;
const PICTURE_EXPOSURE_MS = 900;

const hud = createHud();

async function startWorld(): Promise<World | null> {
  try {
    return await createWorld(byId('viewport'));
  } catch (cause) {
    console.error(cause);
    hud.fail('The 3D view could not start. It needs WebGL and the map image.');
    return null;
  }
}

const world = await startWorld();
if (world) runMission(world);

function runMission(world: World): void {
  world.onTelemetry = hud.showTelemetry;
  const markers = createMarkers(byId('markers'), world, hud.selectPictures);

  // Same origin as the page, so there is no URL to configure.
  const socket: Socket<ServerToRoverEvents, RoverToServerEvents> = io();

  // Every (re)connection is a new mission. Work scheduled by an older one is dropped.
  let mission = 0;
  let picturesTaken = 0;

  function report(picture?: string): void {
    socket.emit('location', picture ? { ...world.location(), picture } : world.location());
  }

  function takePicture(line: number): void {
    const picture = PICTURES[picturesTaken % PICTURES.length] ?? PICTURES[0];
    picturesTaken++;
    const current = mission;

    world.takePicture();
    hud.log(`#${line} Taking a picture`);
    setTimeout(() => {
      if (current !== mission) return;
      markers.add(world.location(), hud.addPicture(picture));
      report(picture);
    }, PICTURE_EXPOSURE_MS);
  }

  function execute(instruction: RoverInstruction): void {
    switch (instruction.type) {
      case INSTRUCTION_TYPE.MOVE: {
        const length = world.drive(instruction.waypoints, instruction.etaMs, () => report());
        hud.log(`#${instruction.line} New path: ${meters(length)}`);
        break;
      }
      case INSTRUCTION_TYPE.TAKE_PICTURE:
        takePicture(instruction.line);
        break;
      case INSTRUCTION_TYPE.END_OF_MISSION:
        hud.log(`#${instruction.line} End of the Mars mission`);
        report();
        break;
      default:
        hud.log(`#${instruction.line} ${instruction.type}: not yet implemented on this rover`);
        report();
    }
  }

  socket.on('connect', () => {
    mission++;
    picturesTaken = 0;
    world.reset();
    // A new mission starts from the view of the whole map.
    setFollowing(false);
    hud.clear();
    markers.clear();
    hud.setLink(LINK_STATE.ONLINE);

    socket.emit('identify', ROVER_NICKNAME, (nickname) => {
      hud.log(`Mission Control accepted the nickname ${nickname}`);
      report();
    });
  });

  socket.on('disconnect', () => {
    hud.setLink(LINK_STATE.OFFLINE);
    hud.log('Link to Mission Control lost');
  });

  socket.on('instruction', execute);

  const pauseButton = byId<HTMLButtonElement>('toggle-pause');
  pauseButton.addEventListener('click', () => {
    const paused = pauseButton.getAttribute('aria-pressed') !== 'true';
    pauseButton.setAttribute('aria-pressed', String(paused));
    pauseButton.textContent = paused ? 'Resume' : 'Pause';
    world.setPaused(paused);
  });

  const followButton = byId<HTMLButtonElement>('toggle-follow');
  function setFollowing(following: boolean): void {
    followButton.setAttribute('aria-pressed', String(following));
    world.setFollowing(following);
  }
  followButton.addEventListener('click', () => {
    setFollowing(followButton.getAttribute('aria-pressed') !== 'true');
  });

  let speed: SpeedFactor = SPEED_FACTORS[0];
  const speedButton = byId<HTMLButtonElement>('speed');
  speedButton.addEventListener('click', () => {
    speed = nextSpeed(speed);
    speedButton.textContent = `Speed ${speed}x`;
    world.setSpeed(speed);
  });

  byId<HTMLButtonElement>('restart').addEventListener('click', () => {
    socket.disconnect().connect();
  });
}
