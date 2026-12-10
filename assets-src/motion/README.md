# Cattle motion measurement from mustering video

Goal: measure how cattle respond to a musterer (flight-zone onset distance, point of balance, move-off and
walking speed, spacing, breakaway runs) in real footage, to calibrate `src/sim/config.ts`.

**Status: proof of concept. One clip measured (60 s of "Breaking in a lead"). Treat the numbers as
indicative, not calibration-grade.**

## Files

- `measure.py`: the pipeline. Its docstring explains how to run it on one clip. `--analyse-only` re-runs the
  analysis on the cached extraction (`tracks/<key>.raw.pkl.gz`), for example after changing the scale calibration.
- `fetch_one.py`: downloads one Clancy's video by slug to `/tmp` (never prints the tokenised URL).
- `local_clips.py`: writes the verdicts for the 16 local clips in `public/`.
- `measurements.json`: results per clip, including the clips that could not be measured and why.
- `plots/<key>.png`: tracked paths from above. Brown is cattle, red is musterers.
- `debug/<key>_seg<n>.jpg`: an annotated frame for each segment. Green is cattle detections, red/magenta is musterers.
- `tracks/`: the cached tracks.

## Method

1. **Frames** are read with OpenCV in memory at 4-5 fps. No frames are written to disk.
2. **Camera motion.** LK features are tracked on background pixels and fitted with a RANSAC homography, which is
   chained to the first frame of each segment. A cut or a failed registration starts a new segment.
3. **Cattle detection is classical.** COCO YOLOv8s finds only about 5-10% of top-down cattle (26 of about 550 in a
   test frame at 1440 px, 62 with 2x tiling), so it is not used for cattle. Instead the pipeline computes the
   Lab colour distance from a locally estimated ground colour (a normalised convolution that ignores
   foreground), then takes connected components. A merged dense-mob blob is split into
   round(area / typical animal area) points with k-means.
4. **Musterers** are found with COCO YOLOv8s on 6 overlapping tiles upscaled about 1.8x (person, horse and
   motorcycle), every 1.5-2 s. Detections are linked into tracks and interpolated. A track must include a person
   or motorbike detection to count as a musterer.
5. **Velocities and tracks.** Velocity comes from Farneback optical flow minus the camera motion. Positions
   predicted from the flow are greedily matched to the next frame's detections.
6. **Scale.**
   - The automatic method fits single-animal blob length against image row. It proved unreliable: it is biased
     about 1.5x short by partial blobs and grass clumps, and shadows bias it the other way.
   - The pipeline therefore uses a **manual calibration**: body length in pixels is read off zoomed crops at two
     rows of the reference frame (`--scale y1:L1,y2:L2`).
   - A flat-ground pinhole model then gives the camera pitch from the ratio of the two lengths, and from that the
     metres per pixel along x and the foreshortened ground y axis.
   - Body length is assumed to be 2.2 m (`--body-m`; use about 1.8 for weaners).
7. **Analysis** (all in metres):
   - **Onset:** an animal stands (<0.25 m/s for 2 s), then moves (>0.3 m/s, then >0.5 m/s for 1 s) away from the
     nearest musterer. The "first movers" filter keeps animals where fewer than half of the neighbours within
     10 m are already moving.
   - **Balance:** while moving with a musterer within 30 m, the musterer's angle is measured from straight behind.
     The outcome is a turn away (>40° in 2 s) or forward (<20°).
   - **Walk speed:** animal speeds in frames where the median animal moves faster than 0.5 m/s.
   - **Spacing:** nearest-neighbour distance in those walking frames.
   - **Breakaways:** fast (>2 m/s) radial runs from the mob edge.

## Clips

| clip | verdict |
|---|---|
| Clancy's 116 "Breaking in a lead" | **measured** (first 60 s): hovering drone, about 550 head on open ground, 4-5 riders |
| Clancy's 115 "Weaner breaking" | best candidate (hovering drone, about 8 riders working weaners in a yard), but the run was killed by the OS under memory/disk pressure; not re-run |
| Clancy's 57 "Example of what we're trying to achieve" | not measurable: high altitude, cattle about 10 px long, letterbox, no rider in view |
| 15 local eye-level clips (`public/*.MP4`) | not measurable: the camera rides with the musterer, and without camera height and horizon calibration there is no metric ground plane. YOLO detects the near cattle well (15-25 per frame), so a monocular ground-plane approach is possible future work |
| local "Step 3 Stacking them up" | aerial but feedlot pens, handler on foot; same footage as Clancy's 149 |

Clancy's thumbnails (all 118 checked) show that nearly every course video is drone footage, and many have
riders in view. Those likely to work are: 97, 115, 116, 121, 128, 133, 137/138, 170, 173 and 174. The run
stopped at one clip because of the machine's disk space (about 600 MB free at one point) and the
processing speed (about 10 s of wall time per second of video at 4 fps, with another job loading the CPU).

## Results ("Breaking in a lead", 0-60 s)

| quantity | measured | sim (config.ts) | confidence in measurement |
|---|---|---|---|
| walking speed of a moving mob | median 1.07 m/s, IQR 0.75-1.48, 16% of samples >2 m/s | walkSpeed 1.2, trotThreshold 2.0 | medium |
| move-off speed after onset | median 1.15 m/s (n=4) | walk × (1 + pressureSpeedGain) up to 2.4 | low |
| flight-zone onset (first movers) | 21-25 m (n=2); all onsets 25-43 m, median 34 (n=4) | flightRadius 14 | very low (n tiny) |
| point of balance | P(turn away) is 1% with the rider behind, 4% at 30-60°, 10% at 60-90°, 11% at 90-120°, 16% at 120-150°, 25% at 150-180° (n=1076). No sharp switch | balanceAngle 95 (from the nose) | low |
| nearest-neighbour spacing, walking | median 1.41 m, IQR 1.18-1.71 | separationRadius 2.2 | low, biased low by over-splitting |
| breakaway runs | 6 auto-detected runs of 15-35 m (4.9-13 s, peak 2.6-6.6 m/s) | breakSpillDistance 22, breakEscapeDistance 55 | low, not visually verified |

## Limitations

- **Scale.** The manual two-row calibration has an error of about ±15%. The 2.2 m body length is an assumption.
  The flat-ground and zero-roll model is an approximation.
- **Detection.** k-means splitting over-counts dense mobs, which biases spacing low and fragments the tracks.
  Static clutter (grass clumps, gear) also gives false blobs. These never "move", so they do not create
  onsets, and spacing only uses walking frames.
- **Musterers.** COCO YOLO detects riders seen from above only intermittently, so rider tracks are short and
  most potential flight-zone events are lost. This is the main bottleneck. A small detector fine-tuned on about
  100 hand-labelled aerial frames, for both cattle and riders, would fix most of the problems here.
- **Confounding.** Cattle in a mob mostly respond to their neighbours rather than directly to the rider. The
  first-mover filter helps but leaves very few events.
- **Sample.** One clip and 60 s is not a calibration set.
