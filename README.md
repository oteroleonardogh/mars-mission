# Mars Mission

A Mars rover receives its program from mission control over a live link and drives it over a relief map of Mars, in your browser.

It is a small demo of [Express](https://expressjs.com/), [Socket.IO](https://socket.io/), [Mongoose](https://mongoosejs.com/) and [three.js](https://threejs.org/) working together, written in TypeScript.

![The Opportunity traverse map as a block of terrain in an isometric view, with the route the rover drove and a camera marker at each point where it took a picture](doc/screenshot.jpg)

## Quick start

You need [Node.js](https://nodejs.org/) 22.12 or newer. Nothing else: there is no database to install.

```bash
git clone https://github.com/oteroleonardogh/mars-mission.git
cd mars-mission
npm install
npm start
```

Then open <http://localhost:8080>. The rover lands inside its airbags, drives off the lander and follows its program.

> **First start only:** the app downloads a MongoDB binary (about 85 MB) to run an in-memory database. Later starts skip the download. No internet on that first start? Point `MONGODB_URI` at a MongoDB you already have (see [Configuration](#configuration)).

## What happens on screen

1. The server loads the rover program from [`data/program-1.json`](data/program-1.json) into MongoDB.
2. The browser opens a Socket.IO link and identifies itself as the rover `Opportunity`.
3. The rover reports where it is. Mission control answers with the next line of the program.
4. The rover finishes landing, runs that line (drive a path, take a picture) and reports again, until the program ends.

| On screen | Meaning |
|-----------|---------|
| Terrain block | The Opportunity traverse map in an isometric view. Its relief comes from the map image: brighter ground is higher, and craters are sunk |
| Red ring | The landing site, painted on the ground: the terrain shows through it, and the rover, the lander and the route are drawn over it |
| Landing | A ball of airbags comes down under a parachute, bounces to a stop, goes flat and opens. The mission log names each step |
| Lander | The base the rover drives off: one petal under the rover, three around it, and fabric ramps in between. It stays there for the whole mission |
| White line | The path of the current instruction, as received |
| Highlighted line | The part already driven |
| Green line | Straight line from the landing site to the rover |
| White ring | Where the rover is. Seen from far away it keeps its size on screen, so you can always find the rover. It is painted on the ground too, under the rover. It appears when the lander opens |
| Camera marker | A point where the rover took pictures, with their number when there is more than one. Clicking it selects the pictures taken there in the Rover camera panel |
| Telemetry panel | Position, progress along the path, distance from the landing site |
| Rover camera | The pictures the rover took |

Zoomed in, the landing site looks like this once the rover has driven off:

![The rover driving away from its open lander: a base petal, three side petals and the fabric between them, inside the red ring of the landing site](doc/lander.jpg)

The view opens on the whole map at the isometric angle and flies to the landing site as the mission starts. Drag to rotate, scroll to zoom, right-drag to move the map (not while following the rover).

The controls are at the bottom:

| Control | What it does |
|---------|--------------|
| **Pause** | Stops the rover, or the landing, where it is |
| **Follow rover** | Keeps the rover centered, or the lander while it comes down. It starts on, so you see the landing. Turn it off to see the whole map |
| **−** and **+** | Zoom out and in one step, like the wheel. Follow remembers the distance you leave it at |
| **Speed** | Cycles 1x, 2x, 4x and 0.5x, for the landing and the driving |
| **Restart mission** | Lands again and runs the program from the start, following the rover |

If your system asks for reduced motion, the landing is skipped: the mission starts with the lander open and the rover on its deck.

> **About scale:** the rover has the proportions of the real Opportunity (1.6 m long, 2.3 m wide, 1.5 m tall) but is drawn 10 times larger. At true scale it would be a seventh of one map pixel. The lander is drawn 10 times larger too, so the two keep their true proportion; the sizes, their sources and the approximations are in [`lander-size.ts`](src/client/world/lander-size.ts). The descent is staged: neither its altitude nor its time is to scale. The relief is exaggerated as well.

## Scripts

| Command | What it does |
|---------|--------------|
| `npm start` | Builds the browser app and starts the server |
| `npm run dev` | Starts the server for development: it restarts on server changes and hot-reloads the browser |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |
| `npm run build` | Builds the browser app into `dist/client` |

## Configuration

Everything is optional. Set these as environment variables.

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8080` | Port the app listens on |
| `HOST` | `127.0.0.1` | Network interface to listen on. The default keeps the app on your machine; `0.0.0.0` opens it to your network |
| `MONGODB_URI` | not set | A MongoDB to use instead of the in-memory one, so the data survives a restart |

```bash
MONGODB_URI=mongodb://localhost:27017/mars_mission npm start
```

On Windows PowerShell:

```powershell
$env:MONGODB_URI = "mongodb://localhost:27017/mars_mission"; npm start
```

## HTTP API

| Request | Answer |
|---------|--------|
| `GET /api/health` | `{ "status": "ok" }` |
| `GET /api/programs/1` | The stored instructions of program 1 |

## The rover program

Each line of [`data/program-1.json`](data/program-1.json) is one instruction.

| Type | Fields | The rover |
|------|--------|-----------|
| `move` | `path`, `ETA` | Drives an SVG path (`M L H V Z`, absolute or relative). `ETA` is the shortest time the drive may take at 1x speed, in milliseconds: the rover also has a speed limit, so a long path takes longer |
| `take_picture` | | Takes a picture and sends it with its next report |
| `terrain_test` | | Logs that it cannot do this yet |
| `end_of_mission` | | Stops |

Coordinates are points on the map, which is 614 by 760. One unit is about 11.5 meters.

## Project layout

```text
data/                 The rover program
design/               Source file of the map
doc/                  Screenshot and abstract
public/img/           Map and pictures
src/shared/           Message types and the path parser, used by both sides
src/server/           Express, Socket.IO and the database
src/server/mission/   Mission control: what to send to the rover, and when
src/client/           The page: Socket.IO link and panels
src/client/world/     The three.js scene: terrain relief, camera, lander, rover, route
```

Tests sit next to the code they cover, as `*.test.ts`.

## Built with

| Part | Library |
|------|---------|
| Server | Express 5, Socket.IO 4, Mongoose 9 |
| Database | MongoDB, in memory through `mongodb-memory-server` unless `MONGODB_URI` is set |
| Browser | three.js, Vite 8 |
| Language | TypeScript 7, run directly with `tsx` |

Exact versions are in [`package.json`](package.json).

## History

This started in 2012 as a demo of Raphael.js, Socket.IO 0.9, Express 3 and Mongoose 3. Version 2 is a rewrite on current versions.

| 2012 | Now |
|------|-----|
| Raphael.js, a 2D sprite on a flat map | three.js, a 3D rover on a relief map |
| JavaScript | TypeScript |
| EJS view, Stylus, jQuery | One static page built by Vite |
| MongoDB installed by hand | In-memory MongoDB by default |
| `cd MarsMission && npm update && node app.js` | `npm install && npm start` |

Raphael.js had its last release in 2019, so the drawing moved to three.js. The stored instructions keep their original shape.
