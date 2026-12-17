# Waypoint-diagram

Waypoint draws business processes as swimlane maps: roles as lanes, phases as bands, steps numbered in flow order.
One map shows as a simple map, as BPMN or as an infographic, and exports pictures, BPMN 2.0 XML and Mermaid code.

## Download

A ready-to-run copy for Windows is attached to each release (Releases, on the right of this page): unzip it and double-click `Start Waypoint.cmd`. It needs Node.js 18 or later; its `Read me first.html` says how to get it.

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in build/
```

Needs Node 18 or later. Copying `.env.example` to `.env` is optional: without it Waypoint keeps maps in the browser or a local folder.

## Portable copy (thumb drive)

```
npm run build:portable    # one file: build-portable/Waypoint Mini <N>.html
```

Copy that file anywhere, for example to a thumb drive, and double-click it. It needs no Node.js, no
web server and no network: everything is inside the one file. Sign-in, SharePoint and Teams are left out.
Its version ("Mini version 2" in the top bar) is set at the top of `scripts/build-portable.mjs`.

To publish a Mini release: raise `MINI_VERSION` there, optionally add `release-notes/mini-N.md`, merge to main,
then run **Actions > Waypoint Mini release > Run workflow** (or push a tag `mini-N`). The Action builds the file and
attaches it to a new release `mini-N`.

- Maps saved in the browser stay in that browser on that computer, not on the drive.
- To keep maps on the drive, choose **Save maps to a folder…** and pick a folder on the drive (Chrome or Edge).

## Compile a map from text

`scripts/compile.ts` turns a short text spec into a `.waypoint.json` that Waypoint and Waypoint Mini import
(**File > Import…**) as if a person had drawn it. It uses the app's own helpers, Tidy and file writer, so the
format cannot drift. Scripts only: nothing here is shipped in the app.

```
node scripts/run.mjs scripts/compile.ts <spec.wpt> [out.waypoint.json] [--date YYYY-MM-DD]
node scripts/build-skill.mjs     # Claude skill: build-skill/waypoint-map-compiler.zip
```

The skill zip holds `SKILL.md` and one self-contained `compile.mjs` that needs only Node 18+ (no checkout, no
`npm install`): `node compile.mjs <spec.wpt> [out.waypoint.json]`. Upload the zip in claude.ai (**Plugins > Add > Upload plugin**,
or **Customize > Skills > + > Upload a skill**; code execution must be on), then ask Claude for a Waypoint map of a process.

Spec format, one item per line (`#` starts a comment):

```
title: ...   description: ...   owner: ...   status: draft|review|published   id: map-...
lane <id> "<label>"                  lanes top to bottom, in order
phase [<id>] "<label>"               steps after it belong to this phase, until the next phase line
<kind> <id> "<label>" @<laneId>      kind = start|task|decision|subprocess|document|end
    key: value                       indented, optional: owner, system, duration, link, icon, shortLabel, description
    - bullet                         under a description line: a bullet, as the app reads them
<a> -> <b> [: label]                 arrow; ..> instead of -> for a dashed one
path "<name>": <decisionId>=<targetId>, ...   saved path
```

- Arrow ids are `e1`, `e2` ... in spec order; arrows leave on the right and enter on the left, as the editor
  sets them when it adds an arrow itself. Dates come from `--date` (default 2026-01-01), so the same spec
  gives the same bytes.
- Exit code 2: a mistake in the spec (unknown lane, duplicate id, arrow to a missing step, unknown kind),
  listed with line numbers; nothing is written. Exit code 1: the map check found a dead end, a step with no
  way in, an unlabelled branch or an unknown id in a saved path; the file is still written.
- Example: `tests/fixtures/purchase.wpt`. Tests: `npx vitest run tests/compile.test.ts`.

## Licence

MIT, see LICENSE.
