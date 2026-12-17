---
name: waypoint-map-compiler
description: Use when the user wants a process map, swimlane or workflow for Waypoint or Waypoint Mini, or a .waypoint.json file, from a description, notes, a procedure or a list of steps.
---

# Waypoint map compiler

Turns a short text spec into a `.waypoint.json` file that Waypoint and Waypoint Mini import as if a
person had drawn it: lanes, phases, steps, arrows and saved paths, laid out with Waypoint's own Tidy.

## Steps

1. Read the user's process. Work out the roles (lanes), the stages (phases, optional), the steps,
   the decisions and their answers. If a role or an answer is unclear, ask before guessing.
2. Write the spec to a file ending `.wpt` (format below).
3. Run the compiler that sits next to this file, with Node 18 or later (nothing to install):

   ```
   node <this skill's folder>/compile.mjs process.wpt process.waypoint.json
   ```

4. Read the output:
   - Exit code 2 and lines like `process.wpt:12: unknown lane "x"`: the spec has a mistake and
     nothing was written. Fix those lines and run again.
   - `ERROR dead-end | no-way-in | unlabelled-branch | unknown-id`: the file was written (exit
     code 1), but the map has a gap. Fix the spec and run again unless the user wants it as is.
   - `note ...` lines (for example a name cut short in the infographic): advice only. Mention them,
     or add a `shortLabel` to the step.
5. Give the user the `.waypoint.json` file. In Waypoint Mini they open it with
   **File > Import…**. Offer the `.wpt` spec too: it is the easiest way to change the map later.

## Spec format

One item per line. `#` starts a comment (at the start of a line or after a space). Quotes are
needed around names.

```
title: Purchase request approval
description: How an employee asks to buy something and who approves it.
owner: Procurement
status: draft                     # draft | review | published (shown as "Saved")
id: map-purchase                  # optional; default map-<title as a slug>

lane req "Requester"              # lanes, top to bottom, in this order
lane mgr "Line manager"

phase "Request"                   # steps after it belong to this phase, until the next phase line
start s-start "Need identified" @req
task s-submit "Submit purchase request" @req
  owner: Requester                # indented fields, all optional
  system: Purchasing portal
  duration: 15 min
  icon: mail
  description: Fill in the request form in the portal.
  - Attach a quote for anything over CHF 1,000
  - Choose the cost centre from the list
decision s-check "Over CHF 5,000?" @mgr

phase "Approval"
subprocess s-approve "Approve request" @mgr
  shortLabel: Approve
document s-po "Purchase order" @req
end s-end "Order placed" @req

s-start -> s-submit
s-submit -> s-check
s-check -> s-approve : Yes        # label after a colon
s-check -> s-end : No
s-approve -> s-end
s-approve ..> s-po                # ..> is a dashed arrow (for documents and data)

path "Large purchase": s-check=s-approve    # saved path: decision=chosen next step, comma separated
```

- Kinds: `start`, `task`, `decision`, `subprocess`, `document`, `end`.
- Step line: `<kind> <id> "<label>" @<laneId>`. Ids are letters, digits, `_`, `-` and `.`, unique
  across lanes, phases and steps. `@laneId` is required once any lane exists.
- `phase <id> "<label>"` gives a phase its own id; without one it is `phase-1`, `phase-2` ...
- Fields: `owner`, `system`, `duration`, `link`, `icon`, `shortLabel`, `description`. Repeat
  `description:` for more lines; lines starting `- ` under it become bullets.
- Icons (infographic): play, flag, check, clipboard, help, layers, document, user, users, mail, chat,
  approve, sign, search, cart, money, calendar, clock, laptop, database, settings, truck, plane, alert,
  link. The compiler lists them if one is wrong.
- Arrow ids are made for you: `e1`, `e2` ... in spec order. Arrows leave a step on its right and
  enter on the left, as the editor does when it adds an arrow; Waypoint routes them round shapes.
- Options: `--date YYYY-MM-DD` sets the created and updated date (default 2026-01-01), so the same
  spec always gives the same file. Without an output name the file is written next to the spec.

## Good maps

- One `start`, at least one `end`. Every step except a start has an arrow in, and every step except
  an end or a document has an arrow out.
- Every decision with two or more arrows out labels each one (Yes / No, Approved / Rejected).
- Keep labels short (about 4 to 6 words); give long ones a `shortLabel`.
- List steps in flow order inside each phase: Tidy uses the arrows for columns and the order for ties.
- Name lanes after roles or teams, not people, unless the user asks otherwise.
