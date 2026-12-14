---
tags: [agents, cli, mcp, motion-studio]
summary: How an agent or a script drives Motion Studio without the UI, through the motion-studio CLI and the MCP server, with a worked example.
---

# Motion Studio for agents: CLI and MCP

Everything a person does in the studio is a command in `packages/core/src/commands.ts` (`applyMotionCommand`, with the command table in `command-table.ts`). The timeline, the side panels, the CLI and the MCP server all call the same commands. The studio's *Command log* panel shows the commands behind each edit, so a session in the browser can be replayed by a script.

Both tools run the TypeScript sources directly on Node 24 (no build step). Everything stays on this machine; the only network use is `npm install`.

Working on the Draw Control page itself (its files, its state, the rules a change must keep): start at [beat-path.md](beat-path.md).

## CLI

```bash
nvm use                                   # Node 24
npm install
npm run cli -- commands                   # or: node cli/bin/motion-studio.mjs commands
```

| Command | What it does |
| --- | --- |
| `analyse <audio> --out analysis.json` | Tempo, first beat, kick, snare and hat onsets with strengths, amplitude peaks, and the loudness envelopes. WAV is read directly; MP3, M4A, FLAC and OGG need ffmpeg. |
| `groove <straight\|drive\|laidback> [--bars 9] --out track.wav` | The drum music of the Draw Control shot scripts (the page's own synth; the page's two examples play music files, the script-only car and drone `laidback` at 8 and 6 bars), so `analyse` has a file. |
| `new [--character rigged\|mannequin\|block\|stick\|blob\|glider] [--clip 8] [--slice 42.5] [--analysis a.json] --out recipe.json` | A starting recipe (the rigged mannequin dancing), fitted to the track's tempo and length. `glider` starts the Draw Control base instead: a clip of `--clip` seconds from beat 0 with the page's camera rig, ready for a Draw Control script (`examples/scripts/beat-path-*.txt`). The page offers whole seconds 3 to 30; the CLI takes up to 60 (default 8). `--slice` starts the clip that many seconds into a longer track, snapped to its nearest beat ([below](#slicing-a-clip-out-of-a-longer-track-round-9)). |
| `apply <recipe.json> <commands.json> [--analysis a.json] [--out next.json]` | Apply a list of commands in order. All or nothing: a refused command names its index and the reason. |
| `set <recipe.json> <path> <value> [--out next.json]` | Set any recipe field by path: `beatGrid.bpm 98`, `moves#Dance_Loop-4.speed 2`, `moves[0].phases[0].amplitude 2.5`, `camera.distance 5`, `reactive.amplitude 1`. The value is JSON when it parses, text otherwise; `null` deletes the field. |
| `describe <recipe.json> [--analysis a.json] [--script]` | The timeline as text: move blocks with start, end, speed, amplitude and lock, rests, hit markers, the camera ranges (with shots, amounts and locks), the camera lanes and paths, the walk path and its lock, the envelope, and the kicks, snares and hats in beats. With `--script` (put it last): the shot script instead. |
| `describe <recipe.json> [--analysis a.json] --timed [--style plain\|brackets] [--seconds 8]` | The timed prompt, what the page's Timed button writes: one line per camera block in seconds from the clip's start (`0.0–2.5 s: wide shot; the camera follows from behind as it flies along its path`), the hit each block starts on (`2.5–8.0 s, on the snare: …`, from `--analysis`), the subject's turns, jumps and holds. `--style brackets` writes Seedance's `[2.5-8s]` windows; `--seconds` the clip length (default: an estimate, the whole-second clip a glider recipe was made for, else the recipe's length; pass it when you know it). At most 12 lines: blocks past the eleventh go on the last line, each with its start. `--style` and `--seconds` without `--timed`, `--timed` with `--script`, or a flag without its value are errors. Put it in the shot with `set <recipe> shot.action "<text>"` or the MCP `timed_prompt { write: true }`. |
| `script <recipe.json> <script.txt> [--analysis a.json] [--out next.json]` | Apply a shot script ([recipe.md](recipe.md#shot-script)): the Action and Camera tracks from its rows. A camera start `@kick N` / `@snare N` needs `--analysis`; an action accent with no analysis, or with no such hit in its row, lands on the row's start (`describe` says so). A page setup file (`setup.json` in a guide zip, or Save setup's `draw-control-setup.json`, [beat-path.md](beat-path.md#the-setup-file)) works in place of the script: its `script` field is applied. |
| `render <recipe.json> [--audio track.wav] --out bundle/` | The guide bundle, rendered in headless Chrome through the studio (as `npm run smoke` does). Options: `--view rig\|front\|side\|top\|orbit\|iso` (default: `rig` when the recipe has a camera rig), `--size 1280x720`, `--start 8 --length 8 --unit beats\|seconds`, `--grid` (render the ground grid). Needs Google Chrome (or `CHROME_PATH`). |
| `commands` | Every command type with its arguments. |

Without `--analysis`, the commands that need the music's hits fail with a clear message: a camera start on a hit (a script's camera `@kick N`, `startCameraMove`), `snapMoveTo` and `placeOnEvery`. A lock on the beat still lands on every beat; a lock on kicks, snares or hats finds none of them, so it holds nothing (only hits added by hand with `markers:` give it some). An action accent in a script lands on its row's start.

### Commands, by area

Run `npm run cli -- commands` for the full list with arguments. In short:

- **Shot script:** `applyScript` (`{ script }`, the same as `motion-studio script`).
- **Blocks on the move track:** `moveMoveTo`, `resizeMove` (an edge; a longer block plays slower), `setMoveFields` (start, length, speed, amplitude, `lock` off/beat/kick/snare/hat, `strength`), `snapMoveTo` (nearest or Nth kick, snare or hat), `placeOnEvery` (a move or an accent on every Nth kick or snare), `insertMove`, `swapMove`, `removeMove`, `deleteMove`, `setMoveAtBeat`, `setMoveBlend`, `setAmplitude`, `extendPhase`.
- **Automation lanes** (the amplitude envelope, 0–3 per frame scaling every move, and the camera lanes `distance`, `height`, `yaw`, `fov`): `paintEnvelope`, `drawEnvelope` (one value per frame), `setEnvelopePoints`, `setEnvelopePoint`, `removeEnvelopePoint`, `clearEnvelope`, each with `lane` (default `amplitude`); `envelopeFromAudio` (loudness, kick, snare, hat or peaks) for the amplitude envelope. A camera lane overrides its parameter where it has points (yaw adds an offset); see [recipe.md](recipe.md#camerasegments-shot-amount-lock) for which wins.
- **Camera:** `setCamera` (distance, height, fov, intensity, orbit speed), `setCameraModes` (static, orbit, pushIn, pullOut, rise, truck, lead, threeQuarter, side, chase, top, fixed, path, on a beat range), `startCameraMove` (on the Nth kick or snare), `setCameraSegment` (a block's modes, `shot`, `cut`, `amount`, `from`, `to`, `lock`, `strength`, `onHit`, `punch`; `null` clears), `moveCameraSegment`, `resizeCameraSegment` (the timeline's drags), `setCameraPath`, `clearCameraPath`. The camera holds at most 32 ranges: an edit or a script that would make more is refused with `setCameraModes: the camera holds up to 32 ranges, and this edit would make 33 (use fewer, longer ranges)`, and the recipe is left as it was. Cutting into a programmed range keeps each part's share of the move: `orbit 360` over beats 0–8 with `chase` put on 6–8 leaves `orbit 270` on 0–6.
- **Walk path:** `setRootPath` (a drawn floor path over a beat range, smoothed, steady speed; `gait` adds a walk or run block at the path's speed, `gait: "glide"` slides with no gait; points may carry a height `y`; `lock`, `strength`), `setTravelLock` (stations on each locked hit), `clearRootPath`.
- **Music-driven layer:** `addMarker`, `removeMarker`, `moveMarker`, `setMarkerAccent`, `retimePhase`, `setImpact`, `setAnticipation`, `deletePhase`, `restorePhase`, `setStepAmplitude`, `clearSteps`, `deleteStep`, `paintEnergy`, `clearEnergyCurve`.
- **Anything else:** `set` by path.

What is not a recipe command: the preview view, the export size, the export range and whether the grid is rendered are options of `render`; the character's own GLB or FBX file is browser-only.

## MCP server

```bash
node mcp/bin/motion-studio-mcp.mjs        # stdio; or: npm run mcp
```

Register it with any MCP client as a stdio server with that command (absolute path). It uses the official TypeScript SDK (`@modelcontextprotocol/sdk`, MIT). A session holds one working recipe and one analysis.

| Tool | Arguments |
| --- | --- |
| `analyse_audio` | `path`, `out?` (also writes analysis.json) |
| `load_analysis` | `path` |
| `new_recipe` | `character?` (`glider`: the Draw Control base), `clip?` (seconds, with `glider`), `slice?` (seconds into a longer track) |
| `load_recipe`, `save_recipe` | `path` |
| `get_recipe`, `describe`, `get_script`, `list_commands`, `undo` | none |
| `timed_prompt` | `style?` (`plain` or `brackets`, Seedance's windows), `seconds?` (the clip), `write?` (also puts it in the shot action). The page's Timed text, from the working recipe and the loaded analysis |
| `apply_script` | `script` (returns the script as it now reads) |
| `apply` | `commands`: the same list as a commands.json |
| `set` | `path`, `value` |
| `render` | `out`, `audio?`, `view?`, `size?`, `start?`, `length?`, `unit?`, `grid?` |

A refused command comes back as a tool error and leaves the recipe as it was (and adds no undo step; undo keeps the last 100 changes).

**Which files the server touches.** `save_recipe`, `analyse_audio`'s `out` and `render`'s `out` write, and `load_recipe` and `load_analysis` read, only under the server's working directory, the motion-studio repo, the OS temp directory, or a folder listed in `MOTION_STUDIO_ROOTS` (separated like `PATH`: `:` on macOS and Linux, `;` on Windows) in the server's environment. Each path is resolved through its real path when the tool is called, so `..` and symlinks cannot leave those folders. The working directory is whatever folder the MCP client starts the server in: start it in the repo, or in a folder whose JSON files you are happy for the agent to read, never in your home folder. Anything else is a tool error naming the path and the folders allowed; a file that is not valid JSON is reported without quoting it. Audio (`analyse_audio`'s `path`, `render`'s `audio`) may be any existing file on the machine, never a URL or an ffmpeg protocol string (`https://…`, `concat:…`), and ffmpeg runs with `-protocol_whitelist file`. The CLI run by a person is not confined. `render` also checks `start`, `length`, `size` and `view` before it starts a browser, and fails at once with the page's message if the export is refused.

## Worked example

Analyse a track, put a jump on every second kick, start a camera push on the first snare, check the timeline, render.

```bash
mkdir -p out/demo && cd out/demo
node ../../scripts/drum-fixture.mjs drums.wav 120 8     # or use your own track
M() { node ../../cli/bin/motion-studio.mjs "$@"; }
M analyse drums.wav --out analysis.json
# drums.wav: 16.6 s, 120 BPM, first beat 0.093 s; 20 kicks, 16 snares, 48 hats, 36 peaks
M new --analysis analysis.json --out recipe.json
cat > commands.json <<'JSON'
[
  { "type": "placeOnEvery", "move": "jump", "target": "kick", "every": 2, "replace": true },
  { "type": "setCameraModes", "modes": ["orbit"] },
  { "type": "startCameraMove", "modes": ["pushIn"], "target": "snare", "index": 0, "lengthBeats": 4 }
]
JSON
M apply recipe.json commands.json --analysis analysis.json --out recipe.next.json
M describe recipe.next.json --analysis analysis.json
# Hit markers (10, edited): jump@0.01, jump@4.01, jump@6.52, jump@10, … (beats).
# Camera rig: …  ranges: orbit 0–1.02; pushIn 1.02–5.02; orbit 5.02–33.
M render recipe.next.json --audio drums.wav --out bundle --start 0 --length 8 --unit beats
# wrote 8 files to bundle: audio.wav, beats.json, bundle.json, camera.json, frame0.png, guide.mp4, meta.json, recipe.json
```

A jump is an accent, so `placeOnEvery` writes hit markers (the jump lands on each kick); a loop move such as `Dance_Loop` or `Walk_Loop` would become blocks starting on each kick instead. Over MCP the same three commands go to `apply` after `analyse_audio` and `new_recipe`.

The same example runs as a test: `cli/test/cli.test.ts` and `mcp/test/mcp.test.ts`.

## Worked example: directing a clip by speaking

The owner says: *"Camera follows; the character jumps and the camera moves around it; it falls and the camera goes to the top; then it follows behind."* An agent writes that as a shot script, one row per block ([grammar](recipe.md#shot-script)). There is no fall move in the library, so the agent rests the figure under the overhead shot and says so. The script is committed as `examples/scripts/follow-jump-top.txt`:

```
beats 0-8   | action: run on path lock kick 0.5 | camera: chase     | shot: wide
beats 8-10  | action: jump @snare 1            | camera: orbit 360 | shot: medium
beats 10-12 | action: rest                     | camera: top       | shot: wide
beats 12-16 | action: run                      | camera: chase     | shot: close
```

`on path` needs a walk path, so one is drawn first (by command here; in the studio, *Draw walk path*). By CLI:

```bash
cd out/demo                                              # after the example above: drums.wav, analysis.json, recipe.json
M() { node ../../cli/bin/motion-studio.mjs "$@"; }
cat > path.json <<'JSON'
[{ "type": "setRootPath", "points": [{ "x": 0, "z": 0 }, { "x": 2, "z": -3 }, { "x": 5, "z": -5 }, { "x": 8, "z": -5 }], "fromBeat": 0, "toBeat": 8 }]
JSON
M apply recipe.json path.json --out recipe.path.json
M script recipe.path.json ../../examples/scripts/follow-jump-top.txt --analysis analysis.json --out recipe.shot.json
M describe recipe.shot.json --analysis analysis.json --script
# beats 0-8   | action: run on path (0,0) (1.13,-1.86) (1.71,-2.64) … (6.06,-4.99) (8,-5) lock kick 0.5 | camera: chase | shot: wide
# beats 8-10  | action: jump @snare 1                            | camera: orbit 360 | shot: medium
# beats 10-12 | action: rest                                     | camera: top       | shot: wide
# beats 12-16 | action: run                                      | camera: chase     | shot: close
# beats 16-33 | action: rest                                     | camera: static    | shot: -
M render recipe.shot.json --audio drums.wav --out bundle-shot --start 0 --length 16 --unit beats
```

The printed script carries the walk path's points (the smoothed path, thinned to 12 points here), so it can be applied to any recipe, drawn path or not. The run block plays at the speed that matches the path (×0.91 here), its travel arrives on each kick (half stepped, strength 0.5), the jump lands on the first snare of beats 8–10, and the orbit turns exactly 360° in two beats. A word the studio does not know fails with the list it does know:

```bash
printf 'beats 0-4 | action: fall\n' > fall.txt && M script recipe.path.json fall.txt
# motion-studio script: Recipe: command 0 ("applyScript"): script line 1: unknown action "fall" for the rigged character: use one of walk, run, jog, …
```

Over MCP: `analyse_audio` (the track), `new_recipe`, `apply` with the `setRootPath` command above, then `apply_script` with the script's text; it returns the script as the recipe now reads, and `get_script` prints it again at any time. Then fine-tune by hand in the studio: load `recipe.shot.json` (*Upload*), drag the camera blocks on the Camera track, open the Distance lane and draw over the orbit, or arm a lane and record it while playing. Both routes run as tests (`cli/test/cli.test.ts`, `mcp/test/mcp.test.ts`).

## Worked example: paths without drawing

A script can give the walk path and the camera path in metres, so an agent never has to draw. `examples/scripts/glide-path.txt`:

```
beats 0-4   | action: idle                                              | camera: chase                             | shot: medium
beats 4-12  | action: glide on path (0,0) (2,0) (2,3,0.5) lock kick 0.8 | camera: chase                             | shot: wide
beats 12-16 | action: dance                                             | camera: path (6,3,1.8) (2,8,2.2) (-3,4,1.8) | shot: -
```

Points are `(x,z)` or `(x,z,height)`: x to the right, z towards the front camera, height above the floor (the glide rises half a metre on its last leg; the camera path's heights are the camera's). By CLI, on a fresh recipe:

```bash
M new --analysis analysis.json --out fresh.json
M script fresh.json ../../examples/scripts/glide-path.txt --analysis analysis.json --out glide.json
M describe glide.json --analysis analysis.json --script    # prints the same rows, points included
M render glide.json --audio drums.wav --out bundle-glide --start 0 --length 16 --unit beats
```

Over MCP the same text goes to `apply_script`, then `render`. `npm run mcp-check` does exactly that against the real server over stdio (`node mcp/bin/motion-studio-mcp.mjs`, as an MCP client starts it): `analyse_audio`, `new_recipe`, `apply_script` with this file, `render` to `out/mcp-check/bundle/` in headless Chrome (about 3–5 s for 193 frames on this machine), and checks the bundle's files.

## Worked example: voice to a Draw Control script, no page needed

Spoken: *"The character runs; the camera goes over her shoulder; she jumps and the camera rises above; she freezes mid-air while the camera circles her; she lands; the camera cranes down from high to low, then dollies in; she moves on."* An agent writes [`examples/scripts/voice-freeze-orbit.txt`](../examples/scripts/voice-freeze-orbit.txt):

```
shot subject: a dancer in an orange jumpsuit (the orange figure; white marks her front)
shot environment: a rooftop at dusk (the grey blocks are chimneys and vents)
shot action: she runs, leaps, hangs frozen mid-air while the camera circles her, lands and runs on
shot legend: the orange figure is the character; grey blocks are placeholders for the environment
beats 0-4      | action: walk on path (-7,3) (-3,1) (1,0) (5,-1) (8,-3) corners 0.8 | camera: follow behind | shot: wide
beats 4-7      | action: continue           | camera: over shoulder  | shot: wide
beats 7-8.5    | action: continue           | camera: go above       | shot: top
beats 8.5-10.5 | action: freeze, jump @beat 8.9 | camera: orbit 180 | shot: wide
beats 10.5-13  | action: continue           | camera: rise 6m to 1m  | shot: wide
beats 13-17    | action: continue           | camera: dolly in 2m    | shot: wide
```

Then, with the CLI: `motion-studio analyse track.wav --out a.json`, `motion-studio new --character glider --clip 8 --analysis a.json --out base.json`, `motion-studio script base.json examples/scripts/voice-freeze-orbit.txt --analysis a.json --out shot.json`, `motion-studio render shot.json --audio track.wav --out bundle`. Over MCP: `analyse_audio` (or `load_analysis`), `new_recipe { character: "glider", clip: 8 }`, `apply_script`, `render`. Both give the same recipe (`mcp/test/voice-freeze.test.ts`, which also checks the figure hangs in the air through the freeze, lands after it, and the camera circles meanwhile). `rise 6m to 1m` cranes down: rise takes descending heights. Commands for agents added with Draw Control: `setSceneryBoxes`, `addSceneryBox`, `removeSceneryBox` and `setScenerySight` (build a street box by box: `box: 6 4 5 8 12` lines, or `scenery: street sight passes` for columns between camera and subject), `setLandmarks`, `setScenery` ("put it in a big city": `{ "type": "setScenery", "preset": "city" }` or the script line `scenery: city`), `muteHit`, `resetMutedHits`, `setFigure` (`shape`: glider, car, flyer, pod, bare, runner), `setShot` (subject, environment and action may run over several lines; the script prints a break as `\n`, so a field cannot add a script row), and the `rig: distance 8m height 5m fov 30 yaw 45` line for the camera's start framing (open isometric, top or side with it, not with `set`; Frame 0 is the rig start. Each block starts where the block before it ended: a follow offset (distance, height; it wins over a shot preset), a shot preset, a fov and the end of a programmed dolly, push, pull or rise carry on into every later block until another block changes them; a block that sets none of them keeps what it started with. The camera word top (or above) with `shot: -` is the exception: it lifts the camera overhead from those values without changing them, so the block after it comes back to the distance and height from before it (a fov set on it carries on). With the `top` shot preset (`top | shot: top`, what the page prints for a top block) it sets 1.4 m, 6.5 m and fov 45 like any preset, and those carry on.); the camera grammar (`over shoulder`, `above`, `slow|even|fast`, `then`, `at 2s`) and the settings lines are in [recipe.md](recipe.md#shot-script).


## Worked example: a parallel-street shot (Draw Control Examples 1 and 2 until 15 Nov 2026, round 8)

The owner's shot: the subject travels along one street, the camera along the parallel street,
blocks in between, so the subject is seen through the gaps; camera and subject start apart.
Both examples were written as shot scripts and applied with the CLI (Example 2 also over MCP);
they are kept as `examples/scripts/beat-path-avenue-cross.txt` and `beat-path-skate-rail.txt` (the examples are now the ship and one street guide for any subject).

```
motion-studio groove drive --bars 10 --out drive.wav               # the example's own music
motion-studio analyse drive.wav --out drive.json
motion-studio new --character glider --clip 8 --analysis drive.json --out base.json
motion-studio script base.json examples/scripts/beat-path-skate-rail.txt --analysis drive.json --out ex2.json
motion-studio describe ex2.json --analysis drive.json --script
motion-studio render ex2.json --audio drive.wav --out ex2-bundle --grid --start 0 --length 8 --unit seconds
```

Over MCP: `analyse_audio {path: "drive.wav"}`, `new_recipe {character: "glider", clip: 8}`,
`apply_script {script}`, `get_script`, `render {out, audio, start: 0, length: 8, unit: "seconds"}`.

What the script says, and what was added for it:
- **Placed blocks** (`box: x z w d h`) between the streets, `scenery: … sight passes` so they may cross the line of sight (placed boxes are kept as given; the caps apply to presets only).
- **A camera on the parallel street**: `camera: path (-22,-14,1.6) (19.5,-14,1.6)`. New: a drawn path is paced to the subject's progress, so camera and subject stay abreast without timing it by hand.
- **Behind, then across**: rows `follow behind` then `path …` (the rig cross-fades).
- **Coming over, a front view, a very wide lens**: `follow side distance 3m`, `follow front distance 4m height 0.6m`, `follow front distance 2.5m height 0.4m fov 100`. New: `fov N` (a block's lens) and the follow offsets (round 6).
- **A rail**: a low box (`box: 16 0 7 0.25 0.7`) and a path that rises onto it (`(13,0,0.7) (19.5,0,0.7)`), then `rest, jump @beat 15` and `rest, spin @beat 17.5` on it.
- **New CLI command**: `groove` writes the examples' drum music (the page's own synth) so `analyse` has a file.

Not expressible yet: a skateboard prop under the figure (the runner shape stands in); people passing by (the shot text asks the model for them).

## Slicing a clip out of a longer track (round 9)

A clip (whole seconds, 3 to 30 s) can start anywhere in a longer track. Beat 0 moves there: the beat grid's
offset is the slice's start, so the hits the locks land on, the exported `audio.wav` and
`beats.json` are the slice's. The tempo comes from the whole track; the start snaps to the
nearest beat of the track's grid, so beat 0 falls on a beat of the music.

```
motion-studio analyse song.wav --out song.json                     # the whole track, analysed once
motion-studio new --character glider --clip 10 --slice 61.4 --analysis song.json --out base.json   # snapped: 61.6
motion-studio script base.json shot.txt --analysis song.json --out shot.json
```

In a script, the same as settings lines (times in track seconds, like `muted:`):

```
slice: 61.6s
markers: kick 62.35 62.9 snare 63.1 hat 63.4
```

`markers:` adds hits by hand (kick = low band, snare = mid, hat = high); every lock lands on them
as on detected hits (`recipe.addedHits`). Over MCP: `new_recipe {character: "glider", clip: 10, slice: 61.4}`,
or the lines above in `apply_script`. In the page: drag the bracketed window on the track
overview (arrow keys nudge it a beat), type the start beside it, Alt-click the music strip to
add a marker of the kind chosen in the legend.
