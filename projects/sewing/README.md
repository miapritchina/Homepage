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
| `src/view2d.js` | The pattern table: Shape, Place and Sew tools. |
| `src/prints.js` | Stripes and grids: one repeat, drawn for the table and for the body. |
| `src/view3d.js` | The body view: placed pieces, nudging, tugging the fabric. |
| `src/design.js` | The design sketchbook: the catalogue of elements, their flat sketches, and the pattern drafts. |
| `src/printpdf.js` | Writes the full-size tiled pattern PDF. |
| `src/svgimport.js` | Reads closed shapes out of an SVG file. |
| `src/store.js` | Saved bodies and garments: this browser, plus Supabase when configured. |
| `src/telemetry.js` | Sends caught errors to PostHog. |
| `src/main.js` | App state, undo/redo, drawers and toolbars. |
| `vendor/` | three.js (with OrbitControls) and Delaunator, bundled so the app has no CDN dependency. |

## Design: the sketchbook

**Design** (a tab on a phone, a button in the top bar on a wider screen) builds a garment from prebuilt
elements, each shown as a small flat sketch: a top (fitted, relaxed or a corset), its shaping, collar, neckline, sleeves and length
(cropped to a knee-length shift dress), a skirt (straight, A-line, a quarter, half or full circle, six panels, eight
gores, gathered, three tiers, a hip yoke with a gathered panel, godets, a wrap or a tulip), its length and hem, trousers, and how the waist
is finished. The choices are split the way the pattern books split them: a sleeve, for instance, is a length, a head,
a fullness and a hem or cuff, each chosen on its own. The drafts follow Winifred Aldrich, *Metric Pattern Cutting for Women's Wear* (6th edition), and live in
`src/blocks.js` with the book's point numbers in the comments:

**Start from** at the top of the list holds named garments (shirt, T-shirt, slip, empire dress, trapeze dress, batwing top, jeans, jumpsuit, culottes…):
each sets several choices at once, and every choice can then be changed.

A garment drafted here remembers its design. Opening **Design** again shows that design; change a part (the sleeve,
say) and **Update garment** redrafts only the pieces that part changes. The line above the button names them. Every
other piece stays as it is on the table, with whatever was done to it by hand, its colour and its seams; the new
pieces are laid to the right and sewn to the kept ones. If a kept piece has lost the edge a new seam needs, the seam
is left out and the message says how many. Some changes reach further than they look: a raglan or kimono sleeve
changes the front and back too. **Create new pattern** still starts afresh. (`redraft` in `src/design.js` drafts the
old and the new design and keeps the pieces that come out the same in both.)

A strapless corset can have **straps**, spaghetti (1 cm) or wide (4 cm): each runs from the top of the front seam
over the shoulder to the top of the back seam, where a short edge is marked off on the side panels for it.

- **Fitted top**: the close fitting bodice block (p. 62). The bust dart is drafted in the shoulder and moved to the
  side seam (p. 84); waist darts and side shaping follow p. 77, in proportion to the figure. Below the waist the
  darts become diamonds, 11 cm long on the front and 13 cm on the back (p. 79).
- **Relaxed top**: the easy fitting bodice block (p. 64): more ease, a deeper armscye, half the bust dart, no waist shaping.
- **Sleeves**: the one-piece sleeve block (p. 70), drafted from the measured armscye of that bodice, then cut or
  spread for the style (pp. 128-131).
- **Straight and A-line skirts**: the basic skirt block (p. 24) and its A-line adaptation, where darts are closed to
  open the hem (p. 34). **Gathered** and the **circular skirts** follow p. 172: a quarter, a half or a whole circle,
  cut as a front and a back. The half and the whole circle are put on flat round the waist and fall from there, so
  drape them in the T-pose, or they land on the hands.
- **Six panels** hang straight, **four** and **eight gores** flare; every gore is the same, an equal share of the waist and the
  hip, shaped over the hip at both sides. Calico's own simple draft, not the book's panel lines.
- **Peplum** is a skirt length: any skirt cut 16 cm long and sewn to the hem of the top. A **frill** on the hem is a
  strip half as long again as the hem, gathered onto it.
- **Trousers**: the trouser block (pp. 44-46), a front and a back for each leg drawn about the crease line, with the
  leg shapes of p. 48 (straight, tapered, bootcut, wide) and flared culottes as a very wide leg. Lengths: shorts,
  knee, cropped, full. *On the hips* cuts the top 6 cm lower. *Joined to the top* (offered with a top that ends at
  the waist) sews the trousers to its hem: a jumpsuit. *Pleated* cuts the front 4 cm wider and folds that, with the
  dart, into the waist. *Gathered into a cuff* draws each hem into a 6 cm cuff and cuts the leg that much shorter.
- **Waist finish**, for trousers and for a skirt that is not sewn to a top: a faced waist (nothing added), a
  **straight waistband** opening at the left side, a **shaped waistband** cut as a curved front and back, or
  **elasticated**: no darts, the waist as wide as the hips and gathered onto a band the length of the waist.

- **Shaping** of a fitted top: bust and waist darts, the bust dart alone, or **princess seams** from the shoulder
  through the bust point and the waist dart (pp. 86-87), which make six panels.
- **Bust dart**: where the front is one piece with a set-in armhole, the dart can be moved from the side seam to the
  shoulder, the armhole, the neckline or the waist by pivoting about the bust point (p. 84), and in the shoulder,
  neckline or waist it can be **gathers** instead of a dart (p. 91): the edge is that much longer and is drawn in.
- **Sleeves** are chosen in parts. *Length*: cap to long. *Head*: plain or gathered. *Fullness*: straight, flared,
  very full, **lantern** (two sections, widest at the seam between them, p. 130) or a **flared lower section** (p. 129).
  *Hem and cuff*: plain, gathered, a narrow cuff, a wide one, or a gathered frill. So a bishop sleeve is long, flared, with a narrow
  cuff; a puff sleeve is short, gathered at the head, flared, with a gathered hem. Designs saved with the old sleeve
  names open as the same sleeve.
- **Camisole** and **V camisole** are necklines of a fitted or relaxed top: no shoulders, the front cut across above
  the bust, the back straight across at the underarm, and spaghetti or wide straps over the shoulders. With the
  shift-dress length it is a slip.
- **Front opening**: *Buttoned front* cuts two fronts, each carried 1.5 cm past the centre front as a button stand;
  *Double breasted* carries them 6 cm (less on a narrow neckline). In the drape the two fronts are joined where they
  overlap at the neckline and at the hem, since buttons are not simulated.
- **Yoke**: the back, or the front and back, cut straight across through the armholes and sewn together again.
- **Under the bust** is a top length: with a skirt it gives an empire line. Gathers in the waist of a top worn on its
  own are sewn onto a 3 cm band, which holds them.
- **Shirt collar**: a stand open at the centre front with a fall sewn to its top edge.
- **Sleeve cut**: set-in, **raglan** (the shoulder above a line from the neck to the balance point of the armscye
  goes to the sleeve, which gets a shoulder dart), or **kimono** (sleeve and bodice in one piece, the bust dart left
  unsewn as ease). **Dolman** and **batwing** are kimono sleeves whose underarm seam meets the side seam 10 cm down,
  or at the waist. **Dropped shoulder** carries the shoulder seam 5 cm down the arm, lowers the underarm and flattens
  the sleeve head to match. Cuffs fit set-in, dropped and raglan sleeves.
- **Cowl** neckline: the front is swung out about the centre of its hem and the neckline drawn in a shallow curve to
  the fold, so the extra cloth down the centre front falls in folds. For a fitted or relaxed top with no front opening.
- **Side seams** *flared out* (hip length and longer): no waist shaping, the side seam straight from the underarm to
  a wide hem. On a shift dress this is a trapeze dress.
- **Midriff band**, with the under-the-bust length: a band from that seam down to the waist, to which a skirt is sewn.
- **Top hem**, on a top with no skirt sewn to it: plain, gathered into a 5 cm band four fifths its length, or a frill.
- **Princess seams from the armhole**: the same panels, with the seams starting where the armscye turns into its
  shoulder part instead of in the shoulder; each armhole is then in two parts, and the sleeve is sewn to both.
- **Hood** (a collar): one piece with its fold down the back of the head, the top edge sewn together from the fold to
  the face, and the lower edge, at least 54 cm, eased onto the neckline. It is put on round the head (a placement
  point of its own, *Head*).
- **Three tiers**: a gathered skirt a third as long, and two more tiers, each a strip 1.4 times as long as the hem
  above it and gathered onto that hem.
- **Tulip** skirt: a wrap whose two fronts curve away from the waist to the hem.
- **Collars**: stand, mandarin (open at the centre front) and funnel, each a straight band the length of the
  neckline, and **Peter Pan**: a flat ring whose inner edge is the neckline, open at the centre front, which lies on
  the shoulders. A collar sets the neckline to round.
- **Corset**: a close-fitting bodice in six panels (2 cm of ease round the waist) that takes every bodice option:
  neckline, collar, set-in sleeves, cuffs and length. With the **Strapless** neckline it is drafted without shoulders:
  six panels from above the bust to the high hip with no ease, each as wide at every level as its share
  of the body; the seams carry the shaping. It is Calico's own draft, not the book's.
- **Godets**: a straight skirt with six triangles let into the side seams and into slits in the hem.
  **Wrap**: the A-line back with two front panels that overlap across the middle and are joined at the waist.
- A skirt chosen with a top is **sewn to the hem of the top** and starts there, so *To the hip* or *Tunic* with a
  skirt gives a dropped waist. A cropped top stays separate. Every dart is sewn closed.

Where the body has no such measurement (back width, chest, bust dart, wrist) the book's size chart is used, by bust.
Two departures from the book: the 1 cm back shoulder dart is left out and taken off at the armscye end, and the
skirt waist gets 0.5 cm of ease a quarter so the cloth, which has thickness, can close. The same blocks are under
**+ Piece**. The page on the left shows the whole design as a
flat on a fashion figure. **Create pattern** drafts the pieces for the current body, on the fold and
mirrored where that applies, placed on the body and sewn. Every element is a fixed recipe in
`src/design.js`; nothing is generated by a model. The result is ordinary pieces, so the Shape and Sew
tools work on it as usual.

## Saving

- Work in progress is saved in the browser after every change.
- **Body → Save / Save as new** keeps a named body (yours, a friend's).
  **Garment → Save / Save as new** keeps a named garment. Load a saved garment,
  switch the body, press Simulate: that is how you see one garment on several people.
- **+ Piece → Export project file** writes a `.calico.json` file holding the garment
  and the current body; **Open project file** reads it back.

Without Supabase, saved items live in this browser on this device only.

## Printing

**+ Piece → Print pattern (PDF)…** saves the pattern at full size, split over Letter or A4 pages.
Print at 100% ("actual size"). The cover sheet carries the same frame, diamonds and 5 cm bar as the pattern
pages, plus a 10 cm test square, so you can print it alone first and measure it. Pages are named A1, A2, B1…;
glue them edge to edge on their frames, where the diamonds meet. The cover sheet shows how they go
together. By default the pieces lie over one another in different colours, which takes far fewer
pages and suits tracing with carbon paper; untick the box to lay them side by side. Pieces on the
fold print as the half with its fold line, a mirrored pair prints once, seam numbers sit on the
edges, and no seam allowance is added.

## Drafting: the Shape tool

Tap a piece in the Shape tool; everything that changes a piece is there. The names follow
*How Patterns Work* (Assembil Books): blocks, dart point, dart arms and dart value, truing
and blending, flow through, cut and spread, pivot.

| In the book | In Calico |
|---|---|
| Adding a seam line | **Cut**: tap the outline where the seam line starts and where it ends. Drag either mark to adjust, then press **Cut**. |
| Removing a seam line | Tap a straight edge, **Glue to…**, tap the edge of the other piece. |
| Moving dart value (pivot) | Tap a dart point, **Pivot around its point**, then drag along the outline: the dart's point stays, its mouth follows the finger and the piece turns around the point as it goes. A tap on the outline moves it there in one step. |
| Increasing or decreasing volume, evenly | **Cut and spread**, mark the slash line, choose *Evenly along the line*. |
| Increasing or decreasing volume around a point | **Cut and spread**, choose *Around the first / second point*. The larger part keeps its place; a slash down the middle (a sleeve) opens equally to both sides. |
| Flare with a smooth edge (a flared sleeve, a flared skirt) | **Cut and spread** with *Slashes* set to 3 or more: parallel slashes, evenly spaced across the piece, share the amount. |
| Truing a dart | Tap a dart point; when its arms differ, **True dart**. |
| Truing a seam (walking) | Shape tool, tap a sewn edge: its length, the length it is sewn to and the difference are shown, and follow as you reshape. The Sew tool shows the same for a tapped seam. |
| Blending, flow through | Tap a corner point, **Blend**. |
| Half block, cut on the fold | Tap the centre front or back edge, **Unfold (on the fold)**; or tap a whole piece, **On the fold**. The fold line can be at any angle; it is drawn dash-dot, and reshaping either half reshapes the other. **Unlink fold** frees them. |
| One curve across the fold (neckline, hem) | A point on the fold line is drawn as a heart and only slides along the fold. Tap the line beside it, **Make curved**: the heart goes and the two halves become one curve whose handle sits on the fold line. Or tap the heart, **Make curve handle**. |
| A point as a curve handle | Tap a round point, **Make curve handle**: the point leaves the line and becomes the handle of one curve between its neighbours. |

- **Curve through points**: tap a round point (or a line next to one), **Curve through points**: the whole edge,
  from corner to corner, becomes one flowing curve through its points. **Make curved** bends a single line.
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
- **Hold at body**: tap an edge, **Hold at body**. In the drape that edge stays at the height it is put on,
  like elastic or a fastened waistband, so a skirt on its own does not slide off.
- **Darts**: tap the piece, **Dart** (it lands on the straight edge nearest your tap), or
  tap a straight edge, **Add dart**. Drag the dart point to swing or lengthen it, drag a
  dart arm to slide it along its edge, rotate in 5° steps, or set dart value, length and
  angle by number. **Diamond dart** adds one inside the piece. Select it by a point or an edge: the handle in its middle (beside it when zoomed out) moves the whole dart, **Turn** rotates it, its two side points move together and each end point sets the length on its side. On a piece on the fold the dart is cut on both halves and the two follow each other. In an SVG, a closed shape
  drawn inside a piece is imported as a cut-out; cut-outs with two or four corners are
  sewn closed as darts straight away.
- **Pleats**: in Sew, tap an edge, **Pleats…**. Give the number of pleats or the size of one; the
  other follows, and the whole edge is pleated (knife pleats). The piece goes on the body
  already folded, and the edge sews at its pleated length.
- **Drawstring**: in Sew, tap an edge, **Drawstring…**, and say how far it pulls the edge in
  (a length or a percentage). Tap a piece there for **Drawstring across**, which puts one through its middle.
- **Two-finger tap** undoes, three-finger tap redoes.
- **Example dress**: bodices and skirt panels are on the fold; the right sleeve is the left one mirrored.
- **Mirror**: tap the piece, **Mirror**. Reshaping either piece changes the other.
  **Unlink mirror** separates them. Moving, turning or bringing one of them closer on the body moves the other the
  same way on the other side.
- **New pieces**: **+ Piece** has **Draw a piece** (tap each corner, tap the first again to
  close), **Rectangle…** and **Circle…** by size (a circle can have a hole in the middle, for a circular skirt or a cape), blocks drafted from the body, and SVG import.

## Fabrics

The fabric menu above the body has six cloths: **Chiffon** (sheer, floaty, collapses into folds), **Satin**
(fluid, slippery, shiny), **Jersey** (a knit: it stretches and hangs longer), **Cotton**, **Taffeta** (light
but crisp) and **Denim** (thick and stiff; it stands away from the body). They differ in how easily they fold,
how much they may stretch (wovens about 1-2%, jersey far more), how the air slows them, how they slide on the
body, how thick they are, and how they look. There is no grain: cloth behaves the same along and across, so
bias cuts do not hang differently yet. Garments saved as Light, Medium or Heavy open as Chiffon, Cotton or Denim.

Each piece can carry a print in its own colour: with a piece selected in Place (where its name, colour and Delete also are), the menu beside the colour swatch
offers **Plain**, **Stripes down**, **Stripes across** and **Grid**, and **Same on every piece**. The print is laid
on the flat pattern (3 cm stripes, a 4 cm grid), so the table and the body both show how it really falls on the
piece: where stripes meet at a seam, how a dart bends them, how a flared skirt throws them onto the bias. Changing a
colour or a print leaves the drape as it is.

**View → Show where it is tight** shades the draped cloth from its own colour to red wherever it is pulled longer
than it was cut. The cloth cannot refuse to go round the body, so a piece that is too small stretches instead:
red is where the pattern needs more room.

## Sewing, placing and poses

- **Put on body**: in the Place tool, select a piece and pick the place from the menu (in the piece's action
  bar, or under the body), then turn it or bring it closer. Besides the places on the torso, arms, legs and neck there
  are three **flat** ones, round the neck, the waist and the hips: the piece lies level like a table top with the body
  through its middle, and falls from there. That is how a circular skirt or a cape goes on. Two more go **over a
  shoulder**: the middle of the piece sits on top of the shoulder, its upper half hangs down the back and its lower
  half down the front. That is where a strap goes.
- **Lay side by side**: select a seam in Sew and the second piece is drawn, dashed, where it would lie if the seam were
  sewn and both were flat on the table, pinned at one end of the seam (**Meet at the other end** swaps ends). The
  picture stays while you reshape, so the hem, waist or neckline can be trued across the seam. Nothing is moved.
- **Seams mirror themselves**: when the edges you sew belong to pieces on the fold or to mirrored pieces, the matching
  seam on the other side is sewn too (left sleeve to left armhole also sews right to right). Removing a seam,
  adding an edge to it, gathering it or tying it behind the neck does the same to its mirror image.
- **Several pieces on one side of a seam**: Sew tool, tap the seam, **Add another edge**,
  then tap the edge. It joins the shorter side, end to end with the edges already there.
- **Halter straps**: Sew tool, tap the seam that joins the two strap ends, **Tie behind neck**. In the drape the
  ends are led round the sides of the neck and held at the nape, so the garment hangs from them.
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

## Safeguards

- **Seams always close.** Once the two sides of a seam have met they are welded, in groups where several seams meet.
  A seam that a tight fit or the body holds open is closed all the same and shows as strain on the tightness map.
- **Edits that tangle a piece are refused.** A spread or overlap, a dart, a moved dart or a glue that would make the
  outline cross itself is undone with a message; so is a cut that would leave a sliver under 1 cm, and a spread of
  more than 2 m.
- **Damaged files.** A project file with points more than 30 m from the origin is refused, and a piece more than 6 m
  across is left out of the drape.

## Poses

Until a garment is draped, choosing a pose simply puts the mannequin in it, and the pieces are laid on the body as
it then stands: the arm places follow the arms, and pieces on a sitting body are bent and lifted onto the stool. So a
circle laid flat round the waist can start in the T-pose, clear of the hands.

Choosing another pose for a draped garment does not start the drape again. The body moves on from where it is (the
arms swing, the legs fold at the hips and knees or straighten) and the cloth is carried along; a paused drape starts
running again to do it. Sitting, the body keeps its height and the floor and the stool come up to it; the camera
rides with the floor, so what is seen is the body coming down onto the stool.

The body's collision shape is a table of rings for the torso and chains of capsules for the limbs. Hands and feet
are drawn with oval rings (a flat palm, a sole that lies on the floor) around the same capsules; the thumb is drawn
only, so cuffs do not catch on it.

A device that cannot keep up runs the drape in slow motion: it takes fewer steps a frame, each as long as before.
Taking longer steps instead made the cloth more elastic and less grippy, and a slippery top slid off the shoulders.

Where an edge runs on past a dart, the dart's mouth is no part of the edge's length when the two sides of a seam are
matched; counting it made the side seams of every darted bodice pucker.

## Known limits

- Cloth does not collide with itself or with other pieces, only with the body.
- A seam joins one whole edge to one whole edge. To sew part of an edge, add a
  corner point with the Shape tool to split it.
- One body shape (female).
