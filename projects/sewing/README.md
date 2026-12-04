# Calico

Place flat sewing pattern pieces around a 3D body, sew the edges together, and
watch the garment drape. Built for an iPad in Safari, touch only; it also works
in a desktop browser.

It is a visual sketch of shape and proportion. It does not check fit.

There is no build step. Open `index.html` through any static server:

```sh
npx http-server ..   # then open /sewing/
```

## What is here

| File | What it does |
| --- | --- |
| `src/body.js` | The mannequin, built from measurements. The torso is one radial function `r(angle, height)`, used both for the mesh and for cloth collision; limbs are capsule chains. Also defines the snap points and how a flat piece wraps around each one. |
| `src/pattern.js` | Piece outlines, sewing edges, triangulation, and the starter pieces (drafted from the current body). |
| `src/cloth.js` | Turns placed pieces and seams into a particle mesh and drapes it (position-based dynamics with small substeps). |
| `src/view2d.js` | The pattern table: Move, Shape and Sew tools. |
| `src/view3d.js` | The body view: snap points, placement preview, nudging, tugging the fabric. |
| `src/svgimport.js` | Reads closed shapes out of an SVG file. |
| `src/store.js` | Saved bodies and garments: this browser, plus Supabase when configured. |
| `src/telemetry.js` | Sends caught errors to PostHog. |
| `src/main.js` | App state, undo/redo, drawers and toolbars. |
| `vendor/` | three.js (with OrbitControls) and Delaunator, bundled so the app has no CDN dependency. |

## Saving

- Work in progress is saved in the browser after every change.
- **Body → Save / Save as new** keeps a named body (yours, a friend's).
  **Garment → Save / Save as new** keeps a named garment. Load a saved garment,
  switch the body, press Simulate: that is how you see one garment on several people.
- **Garment → Export project file** writes a `.calico.json` file holding the garment
  and the current body; **Open project file** reads it back.

Without Supabase, saved items live in this browser on this device only.

## Darts, pleats, gathers and poses

- **Dart or pleat on an edge**: Shape tool, tap a straight edge, then **Add dart** or
  **Add pleat**. The edge can still be sewn as one edge; the dart closes itself.
- **Diamond dart**: Shape tool, tap a piece, then **Add diamond dart**. In an SVG,
  any closed shape drawn inside a piece is imported as a cut-out; cut-outs with two
  or four corners are sewn closed as darts straight away.
- **Cut**: Cut tool, drag a line right across a piece. It becomes two pieces; seams stay
  on both halves, and a sewn edge that was cut in two stays sewn as two edges in a row.
- **Glue**: Glue tool, tap a straight edge, then a straight edge of another piece. The
  second piece moves over and the two become one. Edges of different length leave a step.
- **Linked mirror**: Move tool, select a piece, **Linked mirror**. Reshaping either piece
  (points, darts, drawstrings) changes the other. **Unlink mirror** separates them.
- **Several pieces on one side of a seam**: Sew tool, tap the seam, **Add another edge**,
  then tap the edge. It joins the shorter side, end to end with the edges already there
  (one bodice waist to two skirt panels, for example).
- **Gathers**: Sew tool, tap an edge or a seam and pick **Pull in to** 85, 70, 55 or 40%.
  Sewing a long edge to a shorter one also gathers the long one.
- **Drawstring**: Shape tool, tap a piece, then **Add drawstring**. Drag the ends of
  the line, and pick how far it pulls in. Put one on each piece it should run through.
- **Pose**: Standing, T-pose, Arms up or Sitting (on a flat stool with no back), from
  the Pose button above the body. Changing pose starts the drape again.

Gathers and drawstrings shorten the cloth along a line; the folds they make are only
as fine as the cloth mesh (about 2 cm).

## Supabase (optional: the same saved items on every device)

There is no sign-in. Each browser makes a long random library key and sends it
with every request; the table is closed to the public API and only reachable
through three functions that are limited to the key they are given.

1. Create a Supabase project.
2. In its SQL editor, run [`supabase/schema.sql`](supabase/schema.sql).
3. Put the project URL and the **anon** key in [`config.js`](config.js).

Saved bodies and garments then sync automatically. To use them on another
device, press **Copy library link** in the Body or Garment drawer and open that
link there once. Anyone holding the link can read and change the library, so
treat it like a password.

The anon key is meant to be public. Never put the `service_role` key in `config.js`.

## PostHog

`index.html` carries the same PostHog snippet and project as the other sites,
with `app: "calico"` on every event. Errors the app catches itself are also sent
as exceptions. One difference from the other sites: session replay does not
record network headers or bodies, because requests to Supabase carry the
library key.

## The "Mia" body

The default body comes from a handwritten measurement sheet (centimetres):

| Read from the sheet | Value |
| --- | --- |
| Bust / waist / hip | 88 / 75.5 / 93 |
| Shoulder width across the back | 38 |
| Shoulder slope | 4 |
| Shoulder to bust line, bust line to waist, waist to hip (straight) | 19, 13, 22 |
| Waist to floor | 91 |
| Waist to over the knee / below the knee / widest calf | 53 / 66 / 71 (the knee is taken as the midpoint, 59.5) |
| Mid-neck to wrist / to fingertip | 60 / 73, less the 10 cm shoulder: arm 50, hand 13 |

Estimated, because the sheet does not give them: neck 34, head 56 (the sheet says
"head 68", which is too large for a head circumference, so it was probably measured
another way), upper arm and thigh (derived from bust and hip). Height is not on the
sheet; it comes out at about 150 cm from the lengths above. The curved lengths
(22 / 16 / 24) and the centre-front length (29) are not used yet.

## Known limits

- Cloth does not collide with itself or with other pieces, only with the body.
- A seam joins one whole edge to one whole edge. To sew part of an edge, add a
  corner point with the Shape tool to split it.
- One body shape (female), one pose.
