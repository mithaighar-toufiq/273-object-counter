# 273 Object Counter - AI

Draw shapes on a grid or load a sample scene, then a connected-components
algorithm thresholds the pixels, flood-fills each blob, and counts the
separate objects. Runs fully offline from file:// with no libraries.

## Honest label
This is a classical computer-vision demo, not deep learning and not a
cloud LLM. It does not know what an object is. It only counts connected
blobs of dark pixels on a plain background. Touching shapes count as one,
a shape split by a gap counts as two, and photo backgrounds, shadows or
gradients will break it.

## How it works
1. The scene is a 180 x 130 grayscale grid. Brush, eraser and shape
   stamps write into the grid; the canvas only displays it.
2. Threshold: cells at or below the threshold become foreground
   (or at or above, when inverted).
3. Row-by-row scan: each unvisited foreground cell starts an iterative
   flood fill (4-way or 8-way connectivity) that marks one blob.
4. Each blob records area, bounding box and centroid. Blobs under the
   minimum area are dropped as noise.
5. Remaining blobs are the count, numbered on the canvas.

## Sample scenes (known answers)
- Five shapes: count 5 at default settings.
- Touching pair: five shapes drawn, count 4 because two circles overlap.
- Shapes plus noise: 3 shapes + 12 specks; count 3 at minimum area 20,
  count 15 at minimum area 1.
- Four gray levels (40/90/140/190): count 2 at threshold 128,
  count 4 at threshold 200.

## Features
- Brush, eraser, circle/square/triangle stamps, adjustable size.
- Threshold, minimum area, 4/8-way connectivity, invert controls.
- Per-object table: area, bounding box, size, centroid.
- Saved count runs in localStorage (guarded, browser only), with labels
  escaped before display.
- Validation and plain error messages for bad settings or empty scenes.

## Limits
- Plain-background synthetic scenes only; no photo upload, no object
  recognition, no classification of what a blob is.
- Counting depends entirely on threshold and minimum area choices.

Built by MITHAIGHAR TOUFIQ
