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
| `src/view2d.js` | The pattern table: Shape and Sew tools. |
| `src/view3d.js` | The body view: placed pieces, nudging, tugging the fabric. |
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

## Drafting: the Shape tool

Tap a piece in the Shape tool; everything that changes a piece is there. The names follow
*How Patterns Work* (Assembil Books): blocks, dart point, dart arms and dart value, truing
and blending, flow through, cut and spread, pivot.

| In the book | In Calico |
|---|---|
| Adding a seam line | **Cut**: tap the outline where the seam line starts and where it ends. Drag either mark to adjust, then press **Cut**. |
| Removing a seam line | Tap a straight edge, **Glue to…**, tap the edge of the other piece. |
| Moving dart value (pivot) | Tap a dart point, **Move dart value**, tap the outline where it should open. |
| Increasing or decreasing volume, evenly | **Cut and spread**, mark the slash line, choose *Evenly along the line*. |
| Increasing or decreasing volume around a point | **Cut and spread**, choose *Around the first / second point*. |
| Truing a dart | Tap a dart point; when its arms differ, **True dart**. |
| Truing a seam (walking) | Shape tool, tap a sewn edge: its length, the length it is sewn to and the difference are shown, and follow as you reshape. The Sew tool shows the same for a tapped seam. |
| Blending, flow through | Tap a corner point, **Blend**. |
| Half block, cut on the fold | Tap the centre front or back edge, **Unfold (on the fold)**; or tap a whole piece, **On the fold**. The fold line can be at any angle; it is drawn dash-dot, and reshaping either half reshapes the other. **Unlink fold** frees them. |

- **Move an edge**: drag an edge and all of it moves (lengthen a hem, widen a side).
  Small sideways wobbles are ignored, so it moves straight. Edge lengths are shown.
- **Exact sizes**: tap a straight line, **Length…**; tap a point, **Move by…**; darts,
  pleats, drawstrings and spreads all take typed values.
- **Measurements as names**: in any size dialog, tap **Use a measurement…** and the number
  fields take sums such as `front_waist / 2 + 1.5`. The names are the body's measurements
  (`bust`, `waist`, `hip`, `waist_to_hip`, `height`…) plus the front and back share of
  bust, waist and hip, read off the mannequin. The sum is worked out when you enter it;
  it does not follow later changes to the body.
- **Lock length**: tap an edge, **Lock length**. The edge keeps that length: dragging one end swings it round
  the other end, and its label says "locked". **Length…** on a locked edge sets the new locked length.
- **More locks**: tap a point, **Pin point** (it stays put; edges that meet it stretch instead), **Lock angle**
  (the corner keeps its angle) or **Square corner** (sets it to 90° and locks it). Tap an edge, **Lock direction**:
  it can move and change length but stays parallel to itself. A dragged point slides or swings so the locks hold;
  where locks contradict each other the point does not move.
- **Darts**: tap the piece, **Dart** (it lands on the straight edge nearest your tap), or
  tap a straight edge, **Add dart**. Drag the dart point to swing or lengthen it, drag a
  dart arm to slide it along its edge, rotate in 5° steps, or set dart value, length and
  angle by number. **Diamond dart** adds one inside the piece. In an SVG, a closed shape
  drawn inside a piece is imported as a cut-out; cut-outs with two or four corners are
  sewn closed as darts straight away.
- **Pleats**: tap an edge, **Pleats…**. Give the number of pleats or the size of one; the
  other follows, and the whole edge is pleated (knife pleats). The piece goes on the body
  already folded, and the edge sews at its pleated length.
- **Drawstring**: tap an edge, **Drawstring…**, and say how far it pulls the edge in
  (a length or a percentage). **Drawstring across** puts one through the middle of a piece.
- **Two-finger tap** undoes, three-finger tap redoes.
- **Example dress**: bodices and skirt panels are on the fold; the right sleeve is the left one mirrored.
- **Mirror**: tap the piece, **Mirror**. Reshaping either piece changes the other.
  **Unlink mirror** separates them.
- **New pieces**: **+ Piece** has **Draw a piece** (tap each corner, tap the first again to
  close), **Rectangle…** by size, blocks drafted from the body, and SVG import.

## Sewing, placing and poses

- **Put on body**: select a piece and pick the place from the menu (in the piece's action
  bar, or under the body).
- **Several pieces on one side of a seam**: Sew tool, tap the seam, **Add another edge**,
  then tap the edge. It joins the shorter side, end to end with the edges already there.
- **Gathered seam**: Sew tool, tap a seam and pick **Pull in to**. Sewing a long edge to
  a shorter one also gathers the long one.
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
