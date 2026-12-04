# Toile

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
| `src/telemetry.js` | Error reporting to PostHog when configured. |
| `src/main.js` | App state, undo/redo, drawers and toolbars. |
| `vendor/` | three.js (with OrbitControls), Delaunator and supabase-js, bundled so the app has no CDN dependency. |

## Saving

- Work in progress is saved in the browser after every change.
- **Body → Save / Save as new** keeps a named body (yours, a friend's).
  **Garment → Save / Save as new** keeps a named garment. Load a saved garment,
  switch the body, press Simulate: that is how you see one garment on several people.
- **Garment → Export project file** writes a `.toile.json` file holding the garment
  and the current body; **Open project file** reads it back.

Without Supabase, saved items live in this browser on this device only.

## Supabase (optional: keeps saved bodies and garments in an account)

1. Create a Supabase project.
2. In its SQL editor, run [`supabase/schema.sql`](supabase/schema.sql). It creates
   `mannequins` and `garments` tables where each row is readable and writable only
   by the signed-in user who owns it.
3. In **Authentication → URL configuration**, set the site URL to where the app is
   served (for example `https://miapritchina.github.io/Homepage/sewing/`) and add
   the same address to the redirect URLs.
4. Put the project URL and the **anon** key in [`config.js`](config.js).

A "Sign in with email" button then appears in the Body and Garment drawers. It
sends a sign-in link by email; once signed in, saved items sync across devices
(the newest edit of each item wins).

The anon key is meant to be public. Never put the `service_role` key in `config.js`.

## PostHog (optional: error reports)

Put the project API key (`phc_…`) and host in [`config.js`](config.js). Only
errors are sent: uncaught exceptions, rejected promises, and errors the app
catches itself. Page views, clicks, session recording and person profiles are
switched off, and no measurements or pattern data are attached.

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
