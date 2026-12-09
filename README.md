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

## Licence

MIT, see LICENSE.
