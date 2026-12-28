/**
 * The rover. It connects to Mission Control and then repeats the same three steps until the
 * program is over: `receive` an instruction, `execute` it, `report` back. The report is what
 * makes Mission Control send the next instruction.
 */
import './style.css';

import { io, type Socket } from 'socket.io-client';

import { isRoverInstruction } from '../shared/instruction-language.ts';
import {
  INSTRUCTION_TYPE,
  ROVER_NICKNAME,
  type LocationReport,
  type RoverInstruction,
  type RoverToServerEvents,
  type ServerToRoverEvents,
} from '../shared/protocol.ts';
import { createControls } from './controls.ts';
import { byId, createHud, LINK_STATE } from './hud.ts';
import { createGate } from './landing-gate.ts';
import { createMarkers } from './markers.ts';
import { describeExecution, describeInstruction, describeReport } from './mission-log.ts';
import { LANDING_PHASE, type LandingPhase } from './world/landing.ts';
import { createWorld, type World } from './world/scene.ts';

/** The rover has no real camera: these stand in for what it would send back. */
const PICTURES = ['/img/life_on_mars.jpg', '/img/mars3.jpg', '/img/080309_mars_3.jpg'] as const;
const PICTURE_EXPOSURE_MS = 900;

const LANDING_LOG: Record<LandingPhase, string> = {
  [LANDING_PHASE.DESCENT]: 'Landing: coming down under the parachute',
  [LANDING_PHASE.BOUNCE]: 'Landing: parachute released, bouncing on the airbags',
  [LANDING_PHASE.DEFLATE]: 'Landing: at rest, pulling in the airbags',
  [LANDING_PHASE.OPEN]: 'Landing: opening the petals',
  [LANDING_PHASE.UNFOLD]: 'Landing: the rover unfolds on the deck',
  [LANDING_PHASE.LANDED]: 'Landed: the rover is ready to drive off the lander',
};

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
  const controls = createControls(world, () => {
    socket.disconnect().connect();
  });

  // Every (re)connection is a new mission. Work scheduled by an older one is dropped.
  let mission = 0;
  let picturesTaken = 0;
  let landing = false;

  // The program is asked for right away, and its first line waits here for the end of the landing.
  const gate = createGate(execute);

  /** Step 1: an instruction arrives. It comes from the network, so it is checked. */
  function receive(message: unknown): void {
    if (!isRoverInstruction(message)) {
      hud.log('↓ Got an unreadable instruction: waiting here');
      return;
    }

    hud.log(describeInstruction(message));
    if (message.type === INSTRUCTION_TYPE.MOVE && landing) world.aimLander(message.waypoints);
    gate.pass(message);
  }

  /** Step 2: the rover carries it out. Every instruction ends in exactly one report. */
  function execute(instruction: RoverInstruction): void {
    hud.log(describeExecution(instruction.type));
    switch (instruction.type) {
      case INSTRUCTION_TYPE.MOVE:
        world.drive(instruction.waypoints, instruction.etaMs, () => report());
        break;
      case INSTRUCTION_TYPE.TAKE_PICTURE:
        takePicture();
        break;
      case INSTRUCTION_TYPE.TERRAIN_TEST:
      case INSTRUCTION_TYPE.END_OF_MISSION:
        // Nothing to do on this rover.
        report();
        break;
    }
  }

  /** Step 3: the rover says where it is, which asks for the next instruction. */
  function report(picture?: string): void {
    const message: LocationReport = picture ? { ...world.location(), picture } : world.location();
    socket.emit('location', message);
    hud.log(describeReport(message));
  }

  function takePicture(): void {
    const picture = PICTURES[picturesTaken % PICTURES.length] ?? PICTURES[0];
    picturesTaken++;
    const current = mission;

    world.takePicture();
    setTimeout(() => {
      if (current !== mission) return;
      markers.add(world.location(), hud.addPicture(picture));
      report(picture);
    }, PICTURE_EXPOSURE_MS);
  }

  /** Someone who asked for less motion gets the end of the landing right away. */
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function land(): void {
    const current = mission;
    landing = true;
    gate.close();
    world.land({
      skip: reducedMotion.matches,
      onPhase: (phase) => hud.log(LANDING_LOG[phase]),
      onLanded: () => {
        if (current !== mission) return;
        landing = false;
        gate.open();
      },
    });
  }

  function startMission(): void {
    mission++;
    picturesTaken = 0;
    world.reset();
    // A new mission starts next to the landing site, where the landing can be seen.
    controls.setFollowing(true);
    hud.clear();
    markers.clear();
    hud.setLink(LINK_STATE.ONLINE);
    land();
  }

  socket.on('connect', () => {
    startMission();
    socket.emit('identify', ROVER_NICKNAME, (nickname) => {
      hud.log(`Mission Control accepted the nickname ${nickname}`);
      report();
    });
  });

  socket.on('instruction', receive);

  socket.on('disconnect', () => {
    hud.setLink(LINK_STATE.OFFLINE);
    hud.log('Link to Mission Control lost');
  });
}
