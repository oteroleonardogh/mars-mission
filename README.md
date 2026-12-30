# Mars Mission

This is an exercise in streaming: a server reads data from a MongoDB database and streams it to the browser, the browser sends data back to the server, and three.js animates everything that happens in between.

The data is a program for a Mars rover, written in a small language of its own. The server plays Mission Control and the browser plays the rover. Mission Control sends **one instruction at a time**. The rover carries it out, reports back, and that report releases the next instruction.

![Animation: the lander comes down under a parachute, bounces on its airbags and opens. The rover drives off, takes pictures and follows its route while the mission log shows each instruction arriving, being carried out and being reported](doc/mission.webp)

<sub>The landing and the first instructions of a real mission. It is sped up, and slows down when messages arrive so the mission log (bottom left, newest line first) can be read. Also available as a sharper [MP4](doc/mission.mp4).</sub>

By reading and running it you will see how to:

- stream documents from MongoDB to a browser with Socket.IO, at the pace of the receiver;
- receive data from the browser on the same connection, and check it before using it;
- design a small instruction language, store it as data and give it meaning on the other side;
- turn messages into a 3D animation with three.js.

## Quick start

You need [Node.js](https://nodejs.org/) 22.12 or newer. There is no database to install.

```bash
git clone https://github.com/oteroleonardogh/mars-mission.git
cd mars-mission
npm install && npm start
```

Open <http://localhost:8080>. The rover lands, drives off the lander and follows its program.

> **First start only:** the app downloads a MongoDB binary (about 85 MB) to run an in-memory database. If that machine has no internet access, point `MONGODB_URI` at a MongoDB you already have (see [Configuration](#configuration)).

## The mission in six moments

![Mosaic of six numbered captures of the mission, from the parachute to the finished route](doc/mosaic.jpg)

1. **Letting go of the parachute.** The lander falls the last meters inside its airbags, towards the red ring of the landing site.
2. **Unfolding.** The petals are open, and the rover spreads its solar panels on the deck.
3. **Driving off.** Yellow is the route already driven; white is the rest of the current instruction.
4. **Taking a picture.** The flash lights up the ground next to a crater.
5. **On the crater rim.** One `move` instruction can hold a long and winding route.
6. **The whole map.** The finished route, with a camera marker at each point where the rover took a picture.

<sub>Captured from the running app with its panels hidden.</sub>

## How the data flows

```mermaid
sequenceDiagram
    participant DB as MongoDB
    participant MC as Mission Control (server)
    participant R as Rover (browser)

    R->>MC: identify "Opportunity"
    MC-->>R: nickname accepted
    R->>MC: location { x, y }

    loop One round per line of the program
        MC->>DB: find the line after the last one sent
        DB-->>MC: { line, type, path, ETA }
        MC->>R: instruction { type, line, waypoints, etaMs }
        Note over R: Carries it out in three.js
        R->>MC: location { x, y, picture? }
    end

    MC->>DB: find the next line
    DB-->>MC: nothing left
    Note over MC: The program is over
```

The rover sets the pace. The server has no timer and does not guess how long a drive takes: it sends the next line only when a report arrives. That is what keeps a fast database and a slow rover in step.

### Follow one instruction end to end

| Step | What happens | Where |
|------|--------------|-------|
| 1. Stored | If the database does not have the program yet, the program file is checked, numbered and saved in MongoDB, one document per line | [`program-1.json`](data/program-1.json), [`instruction.ts`](src/server/mission/instruction.ts), [`mongoose-instruction-repository.ts`](src/server/mission/mongoose-instruction-repository.ts) |
| 2. Requested | A `location` report arrives. The server checks that it is well formed and comes from the rover it knows | [`socket-gateway.ts`](src/server/mission/socket-gateway.ts) |
| 3. Read | Mission Control looks up the line after the last one it sent to this rover, and checks it again on its way out of the database | [`mission-control.ts`](src/server/mission/mission-control.ts), [`mongoose-instruction-repository.ts`](src/server/mission/mongoose-instruction-repository.ts) |
| 4. Sent | The stored path becomes a list of points that starts where the rover said it is, and travels as an `instruction` event | [`instruction-language.ts`](src/shared/instruction-language.ts), [`path.ts`](src/shared/path.ts) |
| 5. Carried out | The browser checks it, then moves the rover or takes the picture | [`instruction-cycle.ts`](src/client/instruction-cycle.ts), [`scene.ts`](src/client/world/scene.ts) |
| 6. Reported | The rover sends its new location, plus the picture if it took one. Back to step 2 | [`instruction-cycle.ts`](src/client/instruction-cycle.ts) |

The mission log on screen tells this story while it happens. These are lines 4 and 5 of the program, oldest first and without the time:

```text
↓ Got #4 move: 6 waypoints, 315.2 m
Driving the route
↑ Sent location (297.12, 71.28)
↓ Got #5 take_picture
Taking a picture
↑ Sent location (297.12, 71.28) + picture
```

`↓` is data arriving from the server and `↑` is data going back to it. The text comes from [`mission-log.ts`](src/client/mission-log.ts). The other side of the conversation is in the terminal where the server runs: every location it receives and every instruction it sends. Reports are printed there, not saved.

The first instruction is a special case. The rover asks for it as soon as it connects, while the lander is still coming down, so `Got #1` appears early and the instruction waits in the browser until the landing is over ([`landing-gate.ts`](src/client/landing-gate.ts)). That first question is also why the 11 instructions of the program take 12 reports.

## The instruction language

What the rover receives is not a video or a set of positions to draw. It receives **instructions**, in a domain-specific language (DSL): a language with just enough words for one job, here telling a rover what to do. Its full definition is one file, written to be read from top to bottom: [`instruction-language.ts`](src/shared/instruction-language.ts).

The whole vocabulary is four words:

| Instruction | Carries | The rover |
|-------------|---------|-----------|
| `move` | `path`, `ETA` | Drives the path |
| `take_picture` | | Takes a picture and sends it with its next report |
| `terrain_test` | | Does not know how to do this yet: logs that it skips it, and reports back |
| `end_of_mission` | | Logs the end of the mission and reports one last time |

Two lines of the real program, as they are stored in MongoDB (without `_id` and `__v`):

```json
{ "program": 1, "line": 4, "type": "move",
  "path": "L282,61.2l2.88,2.4l3.6,1.92l5.04,3.12l3.6,2.64", "ETA": 900 }
{ "program": 1, "line": 5, "type": "take_picture" }
```

What the server sends for them, with the coordinates rounded:

```json
{
  "type": "move",
  "line": 4,
  "waypoints": [
    { "x": 272.88, "y": 59.76 },
    { "x": 282, "y": 61.2 },
    { "x": 284.88, "y": 63.6 },
    { "x": 288.48, "y": 65.52 },
    { "x": 293.52, "y": 68.64 },
    { "x": 297.12, "y": 71.28 }
  ],
  "etaMs": 900
}
```

```json
{ "type": "take_picture", "line": 5 }
```

How to read a `move`:

- **`path` is written like an SVG path.** `L282,61.2` goes to that point of the map, and `l2.88,2.4` goes that far from the previous point. `M`, `H`, `V` and `Z` work too, in both cases. Curves do not: the rover drives straight legs. A path has to open with a command and lead somewhere, and a number left without its pair, like the last one in `l2.88,2.4,5`, is ignored.
- **The first waypoint is not in the program.** It is the location the rover just reported, so each drive starts exactly where the last one ended.
- **Coordinates are points on the map**, which is 614 by 760 units. One unit is about 11.5 meters.
- **`ETA` is a minimum, in milliseconds.** The rover also has a speed limit. This drive asks for 900 ms and takes about 4 seconds at 1x.

Two things can go wrong with a line, and they end differently:

- **The line is malformed**: its word is not in the language, or a part is missing or makes no sense. The program stops there. Each move starts where the previous one ended, so skipping a line could send the rover anywhere. When the program file is loaded, a malformed line keeps the server from starting. In a database edited by hand, the server logs the error and the rover waits where it is.
- **The line is valid, but the rover does not implement it**, like `terrain_test`. That does no harm: the rover says so in the log, reports back, and the program goes on.

To see the full program as it is stored, open <http://localhost:8080/api/programs/1> while the app runs. If a stored line is malformed, that address answers with an error instead, and the server log names the line.

## What you see on screen

| On screen | Meaning |
|-----------|---------|
| White line | The path of the current instruction, as received |
| Yellow line | The part already driven |
| Green line | The straight line from the landing site to the rover |
| White ring | Where the rover is. It keeps its size when you zoom out, so you can always find it |
| Red ring | The landing site |
| Camera marker | A point where the rover took pictures, with their number when there is more than one. Click it to select them in the Rover camera panel |
| Telemetry | Position, progress along the path and distance from the landing site |
| Mission log | What is happening, newest first |
| Rover camera | The pictures taken so far |

Drag to rotate, scroll to zoom and right-drag to move the map (not while following the rover). The buttons do the rest:

| Control | What it does |
|---------|--------------|
| **Pause** | Stops the rover, or the landing, where it is |
| **Follow rover** | Keeps the rover, or the lander while it comes down, in the center. Turn it off to see the whole map |
| **−** and **+** | Zoom out and in, one step at a time |
| **Speed** | Goes through 1x, 2x, 4x and 0.5x |
| **Restart mission** | Connects again: a new landing, and the program from its first line |

If your system asks for reduced motion, the landing is skipped.

## How the scene is made

There are no 3D model files. Everything is built in code with three.js:

| Part | How | Where |
|------|-----|-------|
| Terrain | The heights are deduced from the map image: brighter ground is higher, and craters are sunk | [`relief.ts`](src/client/world/relief.ts), [`terrain.ts`](src/client/world/terrain.ts) |
| Landing | A timeline that says where everything is at any second, and a lander that shows it | [`landing.ts`](src/client/world/landing.ts), [`lander.ts`](src/client/world/lander.ts) |
| Rover | A model with the proportions of the real Opportunity | [`rover.ts`](src/client/world/rover.ts) |
| Route | The planned and the travelled line, laid over the relief | [`route.ts`](src/client/world/route.ts) |
| Camera | An isometric view that can follow the rover | [`view.ts`](src/client/world/view.ts) |

> **What is not to scale:** the rover and the lander are drawn 10 times larger, because at true scale the rover would be a seventh of one map pixel. The relief is exaggerated, and the height and duration of the descent are staged. The pictures are stand-ins that ship with the app, and the rover reports their address, not the image itself. The sizes and their sources are in [`lander-size.ts`](src/client/world/lander-size.ts).

## Find your way in the code

```text
data/                 The rover program
src/shared/           The instruction language, the messages and the path parser
src/server/           Express, Socket.IO and the database connection
src/server/mission/   Mission Control: what to send to the rover, and when
src/client/           The page: connection, panels, mission log and buttons
src/client/world/     The three.js scene
```

Good first reads, in this order: [`instruction-language.ts`](src/shared/instruction-language.ts), [`protocol.ts`](src/shared/protocol.ts), [`mission-control.ts`](src/server/mission/mission-control.ts), [`socket-gateway.ts`](src/server/mission/socket-gateway.ts), [`instruction-cycle.ts`](src/client/instruction-cycle.ts) and [`main.ts`](src/client/main.ts).

Built with [Express](https://expressjs.com/) 5, [Socket.IO](https://socket.io/) 4, [Mongoose](https://mongoosejs.com/) 9, [three.js](https://threejs.org/), [Vite](https://vite.dev/) 8 and TypeScript 7.

## Commands

| Command | What it does |
|---------|--------------|
| `npm start` | Builds the browser app and starts the server |
| `npm run dev` | Restarts the server and refreshes the browser as you edit the code |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |
| `npm run build` | Builds the browser app into `dist/client` |

The 119 tests sit next to the code they cover, as `*.test.ts`:

- **The language:** its words, its rules and the path parser.
- **The exchange:** a whole mission from MongoDB through Socket.IO and back, in [`mission-flow.test.ts`](src/server/mission/mission-flow.test.ts), and what happens with unknown rovers and malformed messages.
- **The rest of the server:** storage, configuration and the HTTP API.
- **The browser:** the text of the mission log, and the calculations behind the landing, the relief, the route and the camera.

How the scene looks is not tested automatically.

## Configuration

Everything is optional and set with environment variables.

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8080` | Port the app listens on |
| `HOST` | `127.0.0.1` | Network interface to listen on. The default keeps the app on your machine; `0.0.0.0` opens it to your network |
| `MONGODB_URI` | not set | A MongoDB to use instead of the in-memory one, so the program stays stored between runs |

```bash
MONGODB_URI=mongodb://localhost:27017/mars_mission npm start
```

On Windows PowerShell:

```powershell
$env:MONGODB_URI = "mongodb://localhost:27017/mars_mission"; npm start
```

The server also answers `GET /api/health` with `{ "status": "ok" }`.

## Things to try

1. **Watch both sides.** Put the terminal next to the browser and match each instruction sent with the mission log.
2. **Open a second tab.** Each connection is a rover of its own, with the program from the first line.
3. **Cut the link.** Stop the server during a drive, then start it again. The rover reconnects and begins a new mission.
4. **Write your own program.** Replace the content of [`data/program-1.json`](data/program-1.json) with the lines below and start the app again. The in-memory database loads the file on every start; a MongoDB of your own keeps the program it already has. Some tests check the original program, so restore the file when you finish.

   ```json
   [
     { "type": "move", "path": "l20,0l0,20l-10,10", "ETA": 1000 },
     { "type": "take_picture" },
     { "type": "end_of_mission" }
   ]
   ```

5. **Teach the rover `terrain_test`.** The server already sends it. Decide what the rover does, in [`instruction-cycle.ts`](src/client/instruction-cycle.ts), and what the log says about it, in [`mission-log.ts`](src/client/mission-log.ts). One test in [`mission-log.test.ts`](src/client/mission-log.test.ts) pins the current text, so change it along. Remember the rule that keeps the program going, which [`instruction-cycle.test.ts`](src/client/instruction-cycle.test.ts) checks: one report per instruction.
6. **Keep the reports.** The server only prints them. Store them in MongoDB and add an API route that returns the route the rover really drove.

## Where it comes from

The first version, from 2012, used Raphael.js, Socket.IO 0.9, Express 3 and Mongoose 3 to move a 2D sprite over a flat map. This one is a rewrite in TypeScript, with three.js in place of Raphael.js. The stored instructions keep their original shape, which is why the paths are written the way Raphael.js read them.
