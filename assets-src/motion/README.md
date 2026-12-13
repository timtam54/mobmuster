# Cattle motion measurement from mustering video

Goal: measure how cattle respond to a musterer (flight-zone onset distance, point of balance, move-off and
walking speed, spacing, breakaway runs) in real footage, to calibrate `src/sim/config.ts`.

**Status: proof of concept. Four aerial clips measured (Clancy's 116, 96, 124, 97; 40-90 s each). Treat the
numbers as indicative, not calibration-grade. Pooled values are in `measurements.json["pooled"]` (run `pool.py`).**

## Files

- `measure.py`: the pipeline. Its docstring explains how to run it on one clip. `--analyse-only` re-runs the
  analysis on the cached extraction (`tracks/<key>.raw.pkl.gz`), for example after changing the scale calibration.
- `fetch_one.py`: downloads one Clancy's video by slug to `/tmp` (never prints the tokenised URL).
- `pool.py`: pools all measured aerial clips into `measurements.json["pooled"]`, keeping per-clip medians and n.
  Walk speed and spacing get equal weight per clip; events (onsets, breakaways, balance samples) are pooled as is.
- `local_clips.py`: writes the verdicts for the 16 local clips in `public/`.
- `measurements.json`: results per clip, including the clips that could not be measured and why.
- `plots/<key>.png`: tracked paths from above. Brown is cattle, red is musterers.
- `debug/<key>_seg<n>.jpg`: an annotated frame for each segment. Green is cattle detections, red/magenta is musterers.
- `tracks/`: the cached tracks; `tracks/<key>.samples.json` holds the raw samples that `pool.py` reads.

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

### Changes in the second run (Dec 2026)

- **Memory fix (the cause of the earlier OOM kills).** YOLO used to run the 6 tiles as one batch at 1280 px.
  On MPS that costs about 2.5 GB of unified memory, and the process grew to a 5 GB footprint and pushed the Mac
  into swap. Tiles now go through one at a time, and the MPS cache is emptied after each call. The peak footprint
  is now 2.3-2.8 GB per clip, and the log prints maxrss.
- **Static clutter suppression** (`refine`). A track is dropped if it lasts at least min(20 s, half the segment),
  moves less than 1.5 m net and has a 90th-percentile speed under 0.35 m/s. Detections are also counted on a
  1.5 m ground grid. A cell occupied by a slow detection in more than 60% of frames counts as static, and a slow
  track that spends more than 70% of its life in static cells is dropped. This removed 14.6k track pieces (trees,
  wheel ruts) in clip 96 and 2.3k in clip 124. Side effect: an animal that stands still for the whole segment is
  dropped too.
- **YOLO-seeded rider tracks** (`refine`). Each YOLO person or motorbike hit is attached to the nearest colour
  blob within 2.5 m. That blob's track then becomes a musterer track over its whole life, which bridges the
  frames between YOLO calls and YOLO misses. The number of frames with a musterer in view rose sharply. For
  example, in clip 116 the first-mover onsets went from n=2 to n=7 and all onsets from 4 to 15. Some seeded
  tracks are cattle at the mob edge right next to a rider.
- **Isolated-mover riders** (`--iso-riders`, off by default). Tried and found **ineffective**. The idea was to
  treat blobs clear of the mob (lockstep shadow and split blobs within 4.5 m grouped together) as riders. In clip
  96 the isolated detections were almost all static clutter, and the riders, who move slowly and break into
  fragmented tracks, did not pass the test.
- **Walk speed** now uses the magnitude of the 2 s mean velocity vector. The old 1 s smoothed magnitude
  rectified per-frame flow noise and inflated the speeds of small, densely packed animals.
- **Milling analysis** (`ring_frame`), once a second. The rotation centre is fitted by least squares, so that the
  velocities are perpendicular to (p - c). A frame counts as milling if at least 70% of the moving animals
  circulate the same way, the centre lies inside the mob, and tangential speed exceeds 1.5 times radial speed.
  Reported per frame: R90, R50 and R10 radii, omega, tangential speed and period.
- **Speed.** The run uses 4 fps (3.75 actual on 30 fps video) with YOLO every 3 s. That is about 5 s of wall time
  per second of video while other jobs load the machine.

## Clips

| clip | verdict |
|---|---|
| Clancy's 116 "Breaking in a lead" | **measured** (first 60 s): hovering drone, about 550 head on open ground, 4-5 riders |
| Clancy's 96 "Ringing at a walk" | **measured** (0-80 s): near top-down, about 300 weaners rung at a walk around a tree, 6-7 riders circling, low sun with long shadows. Milling on 67 of 80 s |
| Clancy's 124 "Ringing large mob" | **measured** (0-90 s): about 700 cows and calves tightening into a ring. Higher altitude (body 16-23 px), riders tiny and rarely detected. Walk speed excluded from pooling (noise) |
| Clancy's 97 "Mothering tale" | **measured** (40-80 s only): cows and calves walking strung out along a track, riders following behind. The drone moves, and the 25-35 s and 85 s shots are near-horizon views that cut detection misses, so a 0-82 s run gave nonsense (walk speed 8.7 m/s) and was redone on the close shot |
| Clancy's 115 "Weaner breaking" | not re-run. Cattle are in a yard on a sand floor (3x false detections), so there is no open-ground flight response. The earlier crash was the YOLO batch memory problem (now fixed) |
| Clancy's 128, 133 "Yard up"; 137/138/170/173 weaner yard series; 174 | not run in the time box. 137/138/170/173 are the same sand-floored yard as 115. 174 is made of fast-forwarded pieces (speeds would be wrong unless the real-time parts are picked out). 128 and 133 (open ground, riders visible) are the next best candidates |
| Clancy's 57 "Example of what we're trying to achieve" | not measurable: high altitude, cattle about 10 px long, letterbox, no rider in view |
| 15 local eye-level clips (`public/*.MP4`) | not measurable: the camera rides with the musterer, and without camera height and horizon calibration there is no metric ground plane. YOLO detects the near cattle well (15-25 per frame), so a monocular ground-plane approach is possible future work |
| local "Step 3 Stacking them up" | aerial but feedlot pens, handler on foot; same footage as Clancy's 149 |

Clancy's thumbnails (all 118 checked) show that nearly every course video is drone footage, and many have
riders in view. Those likely to work are: 97, 115, 116, 121, 128, 133, 137/138, 170, 173 and 174. The run
stopped at one clip because of the machine's disk space (about 600 MB free at one point) and the
processing speed (about 10 s of wall time per second of video at 4 fps, with another job loading the CPU).

## Results (pooled over 4 aerial clips, `measurements.json["pooled"]`)

Per-clip values are listed in the order 116 lead / 96 ring-walk / 124 ring-large / 97 mothering.

| quantity | pooled median [IQR] (n) | per clip | sim (config.ts) | confidence |
|---|---|---|---|---|
| walking speed, moving mob | 1.04 [0.69-1.66] m/s; 19% of samples >2 m/s | 1.02 / 1.12 / (1.61, excluded as noise) / none qualified | walkSpeed 1.2, trotThreshold 2.0 | medium |
| move-off speed, 1-4 s after onset | 0.81 [0.56-1.28] m/s (85) | 0.66 / 0.84 / 0.98 / 1.08 | walk x (1 + pressureSpeedGain) | low-medium |
| flight-zone onset, first movers | 23.9 [15.7-29.8] m (52) | 28 (7) / 22 (16) / 27 (25) / 10.5 (4) | flightRadius 14 | low |
| flight-zone onset, all onsets | 23.8 [12.5-30.5] m (85) | 28 / 18 / 29 / 7 | | low |
| nearest-neighbour spacing, walking | 1.31 [1.05-1.70] m | 1.39 / 1.03 / 1.59 / none | separationRadius 2.2 | low (over-splitting biases it low) |
| point of balance | no signal: P(turn away within 2 s) is 2-4% at every angle (n=12,362) | flat in all four clips | balanceAngle 95 | not measurable |
| breakaway run | 19 [19-25] m (3) | 2 / 0 / 0 / 1 runs | breakSpillDistance 22, breakEscapeDistance 55 | very low |
| milling: ring radius R90 | 29 m (300 weaners), 63 m (700 cows) | | millSearch 40 | medium |
| milling: tangential speed | 0.55 [0.51-0.59] m/s (146 s) | 0.57 / 0.53 | millMinOrbit 0.6 (rider orbit) | medium |
| milling: rotation | omega 0.02-0.04 rad/s, period about 170 s (96) and 375 s (124) | | | medium |
| milling: hollow centre R10 | 10 m (96, around a tree), 15 m (124) | | | low-medium |

Reading notes:

- The flight-zone distance is the distance to the nearest **detected** musterer. Rider tracks are still
  incomplete, so the true nearest rider can be missed, which biases the distance up.
- The settled, mothered-up cows in clip 97 give about 7-14 m. The fresh or breaking-in mobs (116, 96, 124) give
  about 22-28 m.
- The point of balance cannot be measured with the current rider tracks. Turns are rare and do not depend on the
  rider's angle, and in a ring the cattle turn continuously anyway.
- No lead roll was measured. None of the four clips shows a clean, rider-tracked roll of a lead, and
  `leadRollDistance` and `mismotherDistance` remain unmeasured.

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
- **Sample.** Four clips of 40-90 s each, two of them milling. This is still not a calibration set. Clips 128 and
  133 (riders and an open-ground walk to the yard) are the next to add.
- **Scale per clip** was hand-read from zoomed crops: 116 at 21/27 px, 96 at 27/27 px (top-down, 1.9 m weaners),
  124 at 16/23 px (blurry, ±20%), 97 at 32/52 px (cow and horse, ±20%).
