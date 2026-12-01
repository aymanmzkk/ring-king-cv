# RING KING CV

A browser 3D boxing game where your **webcam is the controller**. MediaPipe Pose tracks your whole body;
you throw real jabs, crosses, hooks and uppercuts, and you slip, bob-and-weave, block and clinch with your
body. Rigged 3D fighters mirror your motion in a lit championship arena or a sunlit training gym.

### ▶ [Play it online — aymanmzkk.github.io/ring-king-cv](https://aymanmzkk.github.io/ring-king-cv/)

Desktop Chrome or Edge recommended. Allow camera access when asked, or pick **Keyboard** in the menus to
play without a webcam. Everything runs locally in your browser; no video leaves your computer.

![Over-the-shoulder fight view: lead hook landing, a "Bread & Butter" 1-2-3 combo popup and the broadcast HUD](docs/screenshots/05-fight.jpg)

Stack: React 19 + TypeScript + Vite · Three.js via `@react-three/fiber`, `drei`, `@react-three/postprocessing`
· `@mediapipe/tasks-vision` PoseLandmarker · Howler + Web Audio · Tailwind CSS 4 + Framer Motion · zustand.

## En español

**RING KING CV** es un juego de boxeo en 3D para el navegador que se controla con la **webcam**. MediaPipe
Pose sigue todo tu cuerpo: lanzas jabs, directos, ganchos y uppercuts de verdad, y te defiendes con
esquivas, bob & weave, bloqueos y clinch moviendo el cuerpo. Los boxeadores 3D (personajes con esqueleto)
copian tus movimientos en una arena con público o en un gimnasio de ladrillo.

- **Modos:** carrera contra 4 rivales con IA de dificultad creciente, exhibición, duelo a 2 jugadores
  con una sola cámara (imagen partida en dos), gimnasio con 7 ejercicios (saco pesado, pera, saco doble
  elástico, manoplas, comba, sombra frente al espejo y sparring) y un **Pose Lab** para depurar la detección.
- **Reglas de boxeo:** resistencia, guardia, combos (multiplicador ×1,35), contragolpes, clinch con
  "¡Break!" del árbitro, caídas con cuenta de 10, TKO a las 3 caídas y tres jueces con el sistema de
  10 puntos. Al final, estadísticas tipo CompuBox.
- **Cómo funciona:** la inferencia de MediaPipe corre en un Web Worker, y un reconocedor de gestos propio
  analiza velocidad de muñecas, extensión del codo e inclinación de la cabeza en coordenadas 3D del cuerpo.
  También se juega con teclado o mando.
- **Jugar online:** https://aymanmzkk.github.io/ring-king-cv/ (Chrome o Edge de escritorio; permite la
  cámara o elige *Keyboard* para jugar con teclado). Todo se procesa en tu navegador: el vídeo no sale de tu ordenador.
- **Ejecutar en local:** `npm install` y `npm run dev`, y abrir http://127.0.0.1:5180. Tests: `npm test` (22 tests).
- **Estado:** todos los modos se han probado con teclado y con el "boxeador simulado" del Pose Lab.
  **Aún no se ha probado con una webcam y una persona real**: puede que haya que ajustar la sensibilidad
  de los movimientos (Ajustes → *Move sensitivity*).

## Screenshots

| | |
| --- | --- |
| ![Title screen over the live arena](docs/screenshots/01-title.jpg) **Title screen** with the arena running live behind it. | ![Main menu](docs/screenshots/02-main-menu.jpg) **Main menu**: career, exhibition, 2-player, gym, Pose Lab, settings. |
| ![Career ladder](docs/screenshots/03-career.jpg) **Championship career**: four original opponents, one per AI tier, unlocked in order. | ![Tale of the tape](docs/screenshots/04-tale-of-the-tape.jpg) **Tale of the tape**, broadcast-style, before every bout. |
| ![Knockdown count](docs/screenshots/06-knockdown.jpg) **Knock-down**: low dramatic camera and the referee's 10-count. | ![Round scorecards](docs/screenshots/07-scorecards.jpg) **Between rounds**: the three judges' 10-point-must cards and corner advice (10-8 after a knock-down). |
| ![CompuBox results](docs/screenshots/08-results.jpg) **Result**: decision type, CompuBox punch stats and round-by-round scorecards. | ![Two-player duel](docs/screenshots/09-two-player.jpg) **2-player duel**: ringside TV angle, one camera split between two players (or keyboard / gamepad). |

### Training gym

| | |
| --- | --- |
| ![Gym hub](docs/screenshots/10-gym.jpg) **Seven drills** with bronze/silver/gold medals and saved high scores. | ![Heavy bag](docs/screenshots/11-heavy-bag.jpg) **Heavy bag**: force read-out from hand speed, swinging bag physics, combo multiplier. |
| ![Speed bag](docs/screenshots/12-speed-bag.jpg) **Speed bag**: metronome rhythm game, alternate hands to build the streak. | ![Double-end bag](docs/screenshots/13-double-end.jpg) **Double-end bag**: hit the glowing target with the right punch, then slip the rebound. |
| ![Punch mitts](docs/screenshots/14-mitts.jpg) **Punch mitts**: the coach calls combos ("1-2-3!", "Slip left, 2-3!") and holds the pads where they land. | ![Jump rope](docs/screenshots/15-jump-rope.jpg) **Jump rope**: rhythm streaks permanently raise your fighter's stamina. |
| ![Shadowboxing mirror](docs/screenshots/16-shadowboxing.jpg) **Shadowboxing** in front of a real-time mirror, with a 3D skeleton and form tips from the coach. | ![Controlled sparring](docs/screenshots/17-sparring.jpg) **Controlled sparring** in the gym ring: headgear, no knockouts, technical points. |

### Tracking

| | |
| --- | --- |
| ![Pose Lab](docs/screenshots/18-pose-lab.jpg) **Pose Lab**: skeleton colour-coded by state (blue neutral, green evade, yellow block, red strike), per-hand kinematics, the 11-move checklist, event log and a mirroring 3D avatar. Shown here driven by the built-in simulated boxer. | ![Calibration](docs/screenshots/19-calibration.jpg) **Pre-fight calibration**: hold your guard for 3 seconds to record shoulder width, head height and lead hand (orthodox / southpaw). |

Screenshots were captured at 1600×900 in Microsoft Edge on an NVIDIA RTX 3050 Laptop GPU (about 42 fps in the arena).

## Run it

```bash
npm install          # also copies the MediaPipe WASM runtime into public/mediapipe/wasm
npm run dev          # http://127.0.0.1:5180
npm test             # 22 gesture-recognition tests (synthetic skeletons)
npm run build        # type-check + production build
npm run build:pages  # same, with the /ring-king-cv/ base path used by GitHub Pages
```

Every push to `main` runs `.github/workflows/pages.yml` (install, tests, build) and deploys the result to
GitHub Pages.

The pose models (`pose_landmarker_full.task` / `_lite.task`) are already in `public/models`; `npm run fetch-model`
downloads them again if needed. Everything runs offline after install.

Stand about 2 m from the camera with your head, shoulders and hips in view. Every match starts with a
3-second **guard calibration** (shoulder width, nose height, lead hand → orthodox/southpaw).

## Modes

| Mode | What it is |
| --- | --- |
| **Championship Career** | Four opponents in order: Amateur → Contender → Champion → Mandatory Challenger. |
| **Exhibition** | Any opponent, any AI tier, 3/6/10/12 rounds, 60 s or 180 s rounds. |
| **2-Player Duel** | One PC, one camera: P1 stands on the left half, P2 on the right (laser divider). Poses are assigned by torso centre, never by the wrists. P2 can use keyboard or gamepad instead. Ringside TV camera. |
| **Training Gym** | Heavy bag, speed bag, double-end bag, punch mitts, jump rope, shadowboxing (real mirror + live 3D skeleton + form coach), controlled sparring (headgear, no knockouts, technical points). Medals and high scores are saved. |
| **Pose Lab** | Debug visualiser: skeleton, per-hand speed/elbow angle/position, the 11-move checklist, event log, and a 3D avatar mirroring you. Includes a **simulated boxer** that runs the whole pipeline without a camera. |

Fight rules: stamina (wild punching drains it; low stamina = slower punches, weaker guard), guard meter
(blocking absorbs 80 % but drains it; a broken guard stuns you), 1.35× combo momentum, counter windows
after slips (slow motion, 40 ms hit-stop on clean counter uppercuts/crosses), clinch with the referee's
"Break!", knock-downs with a 10-count (pump your fists to get up), 3 knock-downs = TKO, and three
judges on the 10-point must system (unanimous / split / majority decisions). Post-fight CompuBox stats.

## Moves

| Move | Webcam | Keyboard P1 | Keyboard P2 | Gamepad |
| --- | --- | --- | --- | --- |
| Jab (1) | lead hand straight forward | Q | U | X / □ |
| Cross (2) | rear hand straight forward | W | I | Y / △ |
| Lead / rear hook (3/4) | bent-arm arc toward the centre at shoulder height | E / R | O / P | B / RB |
| Lead / rear uppercut (5/6) | drop the hand below the chest, drive it up | A / S | J / K | RT / A |
| Block | both gloves tight to the face, elbows in | D or ↑ (hold) | L | LB / LT |
| Slip L/R | head off your hip line (>18 % of shoulder width) | Z / C or ← / → | M / . | left stick |
| Duck / bob & weave | nose below your calibrated shoulder line (+ side-to-side U path) | X or ↓ (+ slip) | , | stick down |
| Clinch | both arms forward and wide, held | V | / | stick click |
| Switch stance | auto-detected (or Settings) | F | ; | Start |

Defence matters: slips beat straights, ducks beat hooks, but ducking into an uppercut hurts more.

## How the tracking works

- **`src/pose/PoseEngine.ts`**: webcam capture and inference in a **module Web Worker** (`src/workers/pose.worker.ts`).
  The web Tasks API only offers IMAGE/VIDEO modes (no LIVE_STREAM), so the worker provides the async live-stream
  behaviour: the newest frame goes over as a transferable `ImageBitmap` whenever the worker is idle, and
  rendering never waits for the model. There is a main-thread fallback. GPU delegate with CPU fallback.
- **`src/pose/GestureRecognizer.ts`**: works on `worldLandmarks` (metres, hip-centred) turned into a body frame,
  blended with image-space motion normalised by shoulder width. Each hand runs a state machine on wrist
  velocity, displacement direction and elbow extension. Defence, clinch and stance detectors run alongside.
  One Euro filtering (`smoother.ts`), named combos (`combos.ts`).
- **`src/pose/synthetic.ts`**: a parametric skeleton projected through a virtual webcam. The unit tests and the
  Pose Lab's simulated boxer use it to produce MediaPipe-identical landmarks for every move.
- Tracking data never goes through React state. Engines, animators and HUD stores are mutable and read
  from the render loops; the HUD store refreshes at about 15 Hz.

## Code map

```
src/
  pose/        PoseEngine, GestureRecognizer, combos, filters, synthetic skeletons
  workers/     pose.worker.ts (MediaPipe PoseLandmarker)
  game/        fight.ts (rules), judges.ts, ai.ts (4 tiers), controllers.ts (webcam/keyboard/gamepad),
               session.ts (match orchestration), drills.ts + gymSession.ts (training gym), roster.ts
  three/       boxer/ (Boxer IK rig, animator, garments, gloves, recolouring), Arena, Ring, Crowd,
               Gym, CameraDirector, HitFX, textures
  audio/       AudioEngine (Howler samples, synthesised crowd/whoosh/metronome, speech)
  ui/          screens (menus, calibration, fight HUD, results, gym, drills, Pose Lab, settings)
scripts/       build-assets.mjs (asset pipeline), fetch-pose-model.mjs, copy-mediapipe-wasm.mjs
tests/         gestures.test.ts
```

**Fighters**: Quaternius rigged bodies on a shared 65-bone skeleton. They are driven by procedural two-bone
IK (arms and legs), spine/head targeting and authored punch curves, blended with live motion capture. Clips
are used for the knock-down fall and the victory dance. Trunks, boots, shirts and headgear are skinned
"shrink-wrap" shells generated from the body mesh, so they deform with the rig. Skin and kit colours are
re-tinted per fighter, and gloves are sculpted meshes with clear-coat leather. The crowd is the same characters
in street clothes, rendered once into an impostor atlas and drawn as about 1,200 instanced billboards.

## Assets & licences

- Characters and animation clips: **Quaternius**, Universal Base Characters and Universal Animation Library (CC0 1.0).
- Sound effects and announcer: **Kenney**, Impact Sounds, Voiceover Pack: Fighter, Voiceover Pack (CC0 1.0). Licence files in `public/assets/licenses/`.
- Pose estimation: **Google MediaPipe** Tasks Vision and Pose Landmarker models (Apache 2.0).
- Fonts: Bebas Neue, Barlow, Barlow Condensed (SIL OFL) via Fontsource.
- Ring, gloves, bags, gym, textures (canvas, leather, brick, hardwood), the crowd roar, whooshes and the metronome are procedural, written for this project.
- All fighter names and characters are original.

## Dev shortcuts

`?quick=fight` (keyboard exhibition), `?quick=versus`, `?quick=sparring`, `?quick=drill:heavyBag|speedBag|doubleEnd|mitts|jumpRope|shadow`,
`?quick=poselab`, `?lab=model` (rig test bench). Optional `&opp=viktor&tier=3`.

## Known limits

- Move thresholds come from unit tests on synthetic skeletons and from MediaPipe's documented behaviour.
  Tune them to real players with **Settings → Move sensitivity** and check them in the **Pose Lab**.
- World-landmark depth (z) from a single webcam is noisy. Straight punches also use elbow extension and
  image-space cues for that reason.
