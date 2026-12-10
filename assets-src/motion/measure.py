"""
measure.py: measure how cattle move in response to a musterer in aerial (drone) mustering video.

Run on one clip (reads the video in memory at --fps, never writes frames):

  VENV=/private/tmp/claude-501/-Users-timhams-Documents-mustering-demo/b146720c-4cb6-40b2-bdcf-53628bb509f8/scratchpad/venv
  $VENV/bin/python measure.py /tmp/motion_breaking_in_a_lead.mp4 --key breaking_in_a_lead \
        --source vidrec --slug breaking_in_a_lead --title "Breaking in a lead" [--start 0 --end 120]

  # re-run only the analysis on cached tracks (fast, no video needed):
  $VENV/bin/python measure.py --key breaking_in_a_lead --analyse-only

Outputs (all inside this folder):
  tracks/<key>.npz        per-segment animal tracks + rider tracks in ground metres
  plots/<key>.png         tracked paths from above, musterers highlighted
  debug/<key>_seg<n>.jpg  one annotated frame per segment (detections, riders) for eyeballing
  measurements.json       entry <key> merged in (other keys kept)

Pipeline (see README.md for the reasoning and limits):
  1. Sample frames at --fps (default 5). Detect cuts (thumbnail difference) and split into segments.
  2. Camera motion: LK feature tracks on background pixels + RANSAC homography, chained to the
     segment's first frame ("reference frame"). A failed registration also starts a new segment.
  3. Animals: COCO YOLO misses most top-down cattle, so animals are found classically:
     colour distance (Lab) from a locally estimated ground colour (normalised convolution that
     ignores foreground), connected components; merged components in a dense mob are split into
     round(area / typical animal area) points with k-means.
  4. Musterers: COCO YOLOv8s on 6 overlapping upscaled tiles every --yolo-every seconds
     (person / horse / motorcycle), linked into tracks, interpolated to the frame rate.
  5. Motion: Farneback optical flow minus camera motion gives each animal's velocity; flow-predicted
     positions are matched to the next frame's detections (Hungarian) to build tracks.
  6. Scale: blobs of single animals give body length vs image row (oblique views shrink with
     distance); 2.2 m nose to tail sets metres per pixel at each row, and the ratio of vertical- to
     horizontal-oriented body lengths gives the foreshortening of the ground's y axis.
  7. Analysis in metres: flight-zone onset distance, point of balance switch angle, move-off and
     walking speeds, nearest-neighbour spacing, breakaway run distances.
"""
import argparse, json, math, os, sys, time
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
BODY_M = 2.2  # adult beast nose to tail, metres
SCRATCH = os.environ.get("MOTION_SCRATCH", "/tmp")


# ----------------------------------------------------------------------------- detection
def ground_distance(img, thr):
    """Per-pixel colour distance from the local ground colour, and the foreground mask."""
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    small = cv2.resize(lab, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    wts = np.array([1.0, 2.0, 2.0], np.float32)
    w = np.ones(small.shape[:2], np.float32)
    for _ in range(3):
        num1 = cv2.GaussianBlur(small * w[..., None], (0, 0), 10)
        den1 = cv2.GaussianBlur(w, (0, 0), 10)
        tiny = cv2.resize(small * w[..., None], None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        tw_ = cv2.resize(w, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        sz = (small.shape[1], small.shape[0])
        num2 = cv2.resize(cv2.GaussianBlur(tiny, (0, 0), 11), sz, interpolation=cv2.INTER_LINEAR)
        den2 = cv2.resize(cv2.GaussianBlur(tw_, (0, 0), 11), sz, interpolation=cv2.INTER_LINEAR)
        bg = np.where(den1[..., None] > 0.2, num1 / np.maximum(den1, 1e-3)[..., None],
                      num2 / np.maximum(den2, 1e-3)[..., None])
        d = np.sqrt((((small - bg) ** 2) * wts).sum(2))
        w = (d < 0.8 * thr).astype(np.float32)
    bgf = cv2.resize(bg, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_LINEAR)
    diff = lab - bgf
    d = np.sqrt(((diff ** 2) * wts).sum(2))
    m = (d > thr).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    # shadow-like pixels: darker than the ground but with little colour change
    shadow = (diff[..., 0] < -10) & (np.hypot(diff[..., 1], diff[..., 2]) < 9)
    return m, shadow


def components(mask):
    n, lab, st, cen = cv2.connectedComponentsWithStats(mask, connectivity=8)
    return n, lab, st, cen


def blob_axis(pts):
    """Major-axis endpoints and lengths for a blob's pixel coords (N,2 as x,y)."""
    (cx, cy), (w, h), ang = cv2.minAreaRect(pts.astype(np.float32))
    if w < h:
        w, h = h, w
        ang += 90
    a = math.radians(ang)
    dx, dy = 0.5 * w * math.cos(a), 0.5 * w * math.sin(a)
    return (cx - dx, cy - dy), (cx + dx, cy + dy), w, h


def estimate_typical(frames, thr):
    """Typical single-animal blob area/length from a few frames (median of plausible isolated blobs)."""
    areas, lens = [], []
    for img in frames:
        m, _ = ground_distance(img, thr)
        n, lab, st, _ = components(m)
        for i in range(1, n):
            a = st[i, 4]
            if 40 <= a <= 3000:
                ys, xs = np.nonzero(lab[st[i, 1]:st[i, 1] + st[i, 3], st[i, 0]:st[i, 0] + st[i, 2]] == i)
                _, _, L, W = blob_axis(np.stack([xs, ys], 1))
                if W > 2 and 1.6 <= L / W <= 4.5:
                    areas.append(a)
                    lens.append(L)
    if len(areas) < 10:
        return None, None
    # Single animals dominate the elongated-blob population; take the median of the upper half
    # of areas to drop grass clumps / calves / partial blobs.
    areas = np.array(areas)
    lens = np.array(lens)
    keep = areas >= np.percentile(areas, 40)
    return float(np.median(areas[keep])), float(np.median(lens[keep]))


def detect_animals(img, thr, a_typ, rng):
    """Return points (N,2) of animal centres, and isolated-blob axis samples for scale."""
    m, shadow = ground_distance(img, thr)
    n, lab, st, cen = components(m)
    pts, axes = [], []
    for i in range(1, n):
        a = st[i, 4]
        if a < 0.35 * a_typ:
            continue
        x0, y0, w, h = st[i, :4]
        ys, xs = np.nonzero(lab[y0:y0 + h, x0:x0 + w] == i)
        P = np.stack([xs + x0, ys + y0], 1).astype(np.float32)
        if a <= 1.5 * a_typ:
            pts.append(cen[i])
            if 0.5 * a_typ <= a <= 1.5 * a_typ:
                ns = ~shadow[P[:, 1].astype(int), P[:, 0].astype(int)]
                if ns.sum() >= 0.3 * a_typ:  # measure the body without its shadow
                    p0, p1, L, W = blob_axis(P[ns])
                    if W > 2 and 1.4 <= L / W <= 5:
                        axes.append((p0, p1))
        else:
            k = int(round(a / a_typ))
            k = max(2, min(k, 600))
            if len(P) > max(3000, 6 * k):
                P = P[rng.choice(len(P), max(3000, 6 * k), replace=False)]
            if k >= len(P):
                continue
            crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 5, 1.0)
            _, _, c = cv2.kmeans(P, k, None, crit, 1, cv2.KMEANS_PP_CENTERS)
            pts.extend(list(c))
    return np.array(pts, np.float32).reshape(-1, 2), axes, m


# ----------------------------------------------------------------------------- riders (YOLO)
class RiderDetector:
    CLASSES = {0: "person", 3: "motorcycle", 17: "horse"}

    def __init__(self, weights="yolov8s.pt"):
        from ultralytics import YOLO
        import torch
        weights = os.environ.get("MOTION_YOLO", weights)  # keep model files out of the repo
        self.model = YOLO(weights)
        self.device = "mps" if torch.backends.mps.is_available() else "cpu"

    def __call__(self, img, conf=0.15):
        H, W = img.shape[:2]
        tw, th = W // 2, H // 2
        offs = sorted({(min(x, W - tw), min(y, H - th)) for y in (0, H // 2 - H // 4, H - th)
                       for x in (0, W // 4, W // 2, W - tw)})
        crops = [img[y:y + th, x:x + tw] for x, y in offs]
        res = self.model.predict(crops, imgsz=1280, conf=conf, classes=list(self.CLASSES),
                                 verbose=False, device=self.device)
        dets = []
        for (x, y), r in zip(offs, res):
            for b, k, cf in zip(r.boxes.xyxy.tolist(), r.boxes.cls.tolist(), r.boxes.conf.tolist()):
                dets.append([b[0] + x, b[1] + y, b[2] + x, b[3] + y, cf, int(k)])
        dets = np.array(dets, np.float32).reshape(-1, 6)
        return merge_rider_boxes(dets)


def merge_rider_boxes(d):
    """Merge duplicate tile detections and person+horse pairs into single musterer points.
    Returns (N, 4): cx, cy, conf, has_person_or_bike."""
    out = []
    used = np.zeros(len(d), bool)
    order = np.argsort(-d[:, 4]) if len(d) else []
    for i in order:
        if used[i]:
            continue
        b = d[i]
        size = max(b[2] - b[0], b[3] - b[1])
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        grp = []
        for j in range(len(d)):
            if used[j]:
                continue
            c2 = ((d[j, 0] + d[j, 2]) / 2, (d[j, 1] + d[j, 3]) / 2)
            if math.hypot(c2[0] - cx, c2[1] - cy) < 0.9 * max(size, 20):
                grp.append(j)
        used[grp] = True
        g = d[grp]
        hp = float(np.any(np.isin(g[:, 5], [0, 3])))
        out.append([float(np.mean((g[:, 0] + g[:, 2]) / 2)), float(np.mean((g[:, 1] + g[:, 3]) / 2)),
                    float(g[:, 4].max()), hp])
    return np.array(out, np.float32).reshape(-1, 4)


# ----------------------------------------------------------------------------- geometry
def apply_h(H, pts):
    pts = np.asarray(pts, np.float64).reshape(-1, 2)
    if len(pts) == 0:
        return pts
    p = np.hstack([pts, np.ones((len(pts), 1))]) @ H.T
    return p[:, :2] / p[:, 2:3]


class GroundMap:
    """Reference-frame pixels -> approximate ground metres for a near-planar, roll-free oblique view."""

    def __init__(self, axes_ref, img_h, img_w, vel=None, body_m=BODY_M):
        self.ok = False
        self.notes = ""
        if len(axes_ref) < 30:
            self.notes = f"only {len(axes_ref)} single-animal blobs for scale"
            return
        A = np.array(axes_ref)  # (N, 2, 2)
        mid = A.mean(1)
        d = A[:, 1] - A[:, 0]
        L = np.hypot(d[:, 0], d[:, 1])
        ang = np.degrees(np.abs(np.arctan2(d[:, 1], d[:, 0])))
        ang = np.minimum(ang, 180 - ang)  # 0 = horizontal in image, 90 = vertical
        hor = ang < 30
        ver = ang > 60
        y = mid[:, 1]
        # body length (horizontal orientation) as a linear function of image row
        if hor.sum() >= 15:
            yy, LL = y[hor], L[hor]
        else:
            yy, LL = y, L
        if np.ptp(yy) > 0.25 * img_h and len(yy) >= 20:
            c = np.polyfit(yy, LL, 1)
            # robust refit without outliers
            res = LL - np.polyval(c, yy)
            k = np.abs(res) < 2.5 * np.median(np.abs(res)) + 1e-6
            c = np.polyfit(yy[k], LL[k], 1)
        else:
            c = np.array([0.0, np.median(LL)])
        self.c = c
        lo, hi = np.percentile(y, [2, 98])
        self.ylo, self.yhi = lo - 0.3 * img_h, hi + 0.3 * img_h
        self.L0 = lambda yv: np.clip(np.polyval(self.c, np.clip(yv, self.ylo, self.yhi)),
                                     0.5 * np.median(LL), 2.0 * np.median(LL))
        # y foreshortening k: animals walking up/down the image look slower than those walking across
        # it by the factor k (headings are mixed in a mob, so the true speeds are comparable)
        kf, how = 1.0, "assumed 1"
        if vel is not None and len(vel):
            V = np.asarray(vel)
            l0 = self.L0(V[:, 0])
            u, w = V[:, 1] / l0, V[:, 2] / l0
            sp = np.hypot(u, w)
            a_ = np.degrees(np.abs(np.arctan2(w, u)))
            a_ = np.minimum(a_, 180 - a_)
            mv = sp > np.percentile(sp, 60)  # clearly moving samples only
            hs, vs = mv & (a_ < 25), mv & (a_ > 65)
            if hs.sum() > 100 and vs.sum() > 100:
                kf, how = np.median(sp[vs]) / np.median(sp[hs]), f"speed ratio ({hs.sum()}/{vs.sum()} samples)"
        if how == "assumed 1" and ver.sum() >= 8 and hor.sum() >= 8:
            kf, how = np.median(L[ver] / self.L0(y[ver])), "blob length ratio"
        self.k = float(np.clip(kf, 0.3, 1.0))
        self.k_how = how
        BODY = body_m
        # integrate ground Y along image rows
        self.ygrid = np.arange(int(self.ylo) - 2000, int(self.yhi) + 2000, 1.0)
        s = BODY / self.L0(self.ygrid)
        self.Ycum = np.cumsum(s / self.k)
        self.mpp_mid = float(BODY / self.L0(np.array([img_h / 2]))[0])
        self.body = BODY
        self.xc = img_w / 2
        self.ok = True
        self.notes = (f"body length {np.polyval(c, 0):.1f}px at top row to {np.polyval(c, img_h):.1f}px at bottom, "
                      f"y foreshortening k={self.k:.2f} from {how}, n_blobs={len(L)}, body {BODY} m")

    def to_m(self, pts):
        pts = np.asarray(pts, np.float64).reshape(-1, 2)
        s = self.body / self.L0(pts[:, 1])
        X = (pts[:, 0] - self.xc) * s
        Y = np.interp(pts[:, 1], self.ygrid, self.Ycum)
        return np.stack([X, Y], 1)


class ManualGroundMap(GroundMap):
    """Flat-ground pinhole model from a manual body-length calibration.

    scale = [(y1, L1), (y2, L2)]: animal body length in pixels (side-on, horizontal in the image)
    read off zoomed crops at two image rows of the segment's reference frame. Body length in pixels
    is proportional to sin(pitch + a(y)) where a(y) is the row's angle from the optical axis, so the
    ratio L2/L1 fixes the camera pitch; the ground's y axis is then stretched by 1/sin(pitch + a(y)).
    """

    def __init__(self, scale, img_h, img_w, vfov=46.0, body_m=BODY_M):
        (y1, L1), (y2, L2) = sorted(scale)
        f = (img_h / 2) / math.tan(math.radians(vfov / 2))
        a1, a2 = math.atan((y1 - img_h / 2) / f), math.atan((y2 - img_h / 2) / f)
        best = min((abs(math.sin(th + a2) / max(math.sin(th + a1), 1e-3) - L2 / L1), th)
                   for th in np.radians(np.arange(5, 90.01, 0.25)))
        th = best[1]
        if L2 / L1 < 1.02:
            th = math.radians(90)
        self.pitch = math.degrees(th)
        sin1 = math.sin(th + a1)
        Lmax = L1 / sin1  # body length in px if seen straight down at that range... per unit sin
        self.L0 = lambda yv: Lmax * np.sin(th + np.arctan((np.asarray(yv, float) - img_h / 2) / f)).clip(0.05, 1)
        self.body = body_m
        self.ygrid = np.arange(-3000, img_h + 3000, 1.0)
        a = np.arctan((self.ygrid - img_h / 2) / f)
        sn = np.sin(th + a).clip(0.05, 1)
        self.Ycum = np.cumsum(body_m / self.L0(self.ygrid) / sn)
        self.Ycum -= np.interp(img_h / 2, self.ygrid, self.Ycum)  # 0 at the image centre row
        self.k = float(math.sin(th))
        self.mpp_mid = float(body_m / self.L0(np.array([img_h / 2]))[0])
        self.xc = img_w / 2
        self.ok = True
        self.notes = (f"manual: body {L1}px at y={y1}, {L2}px at y={y2} -> pitch {self.pitch:.0f} deg below horizon "
                      f"(vfov {vfov}), body {body_m} m")


# ----------------------------------------------------------------------------- tracking
def greedy_match(pred, dets, gate):
    """Nearest-first one-to-one matching of predicted positions to detections within a gate."""
    from scipy.spatial import cKDTree
    if len(pred) == 0 or len(dets) == 0:
        return []
    d, j = cKDTree(dets).query(pred, k=3, distance_upper_bound=gate)
    ii = np.repeat(np.arange(len(pred)), 3)
    d, j = d.ravel(), j.ravel()
    ok = np.isfinite(d)
    ii, d, j = ii[ok], d[ok], j[ok]
    o = np.argsort(d, kind="stable")
    ui = np.zeros(len(pred), bool)
    uj = np.zeros(len(dets), bool)
    out = []
    for i, jj in zip(ii[o].tolist(), j[o].tolist()):
        if ui[i] or uj[jj]:
            continue
        ui[i] = uj[jj] = True
        out.append((i, jj))
    return out


def content_roi(imgs):
    """Bounding box of the real picture (drops letterbox / stabilisation borders), shrunk 3%."""
    g = np.mean([cv2.cvtColor(i, cv2.COLOR_BGR2GRAY).astype(np.float32) for i in imgs], 0)
    H, W = g.shape
    rows = np.nonzero(g.std(1) > 12)[0]
    cols = np.nonzero(g.std(0) > 12)[0]
    y0, y1 = (rows[0], rows[-1]) if len(rows) else (0, H - 1)
    x0, x1 = (cols[0], cols[-1]) if len(cols) else (0, W - 1)
    # also drop near-uniform dark borders column/row-wise by mean darkness
    dy, dx = int(0.03 * (y1 - y0)), int(0.03 * (x1 - x0))
    return int(x0 + dx), int(y0 + dy), int(x1 - dx), int(y1 - dy)


# ----------------------------------------------------------------------------- extraction
def frames(path, fps, start, end, maxw, roi=None):
    cap = cv2.VideoCapture(str(path))
    nfps = cap.get(cv2.CAP_PROP_FPS) or 25
    step = max(1, int(round(nfps / fps)))
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    f0 = int(start * nfps)
    f1 = min(n, int(end * nfps)) if end else n
    if f0:
        cap.set(cv2.CAP_PROP_POS_FRAMES, f0)
    i = f0
    while i < f1:
        ok, img = cap.read()
        if not ok:
            break
        if img.shape[1] > maxw:
            s = maxw / img.shape[1]
            img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        if roi is not None:
            img = img[roi[1]:roi[3], roi[0]:roi[2]]
        yield i / nfps, img
        for _ in range(step - 1):
            cap.grab()
        i += step
    cap.release()


def extract(path, fps=5.0, start=0.0, end=None, thr=28.0, yolo_every=1.0, maxw=1440, log=print, debug_key=None):
    rng = np.random.default_rng(0)
    # typical animal size from frames spread through the clip
    cap = cv2.VideoCapture(str(path))
    n, nfps = cap.get(7), cap.get(5) or 25
    probe = []
    for f in np.linspace(0.1, 0.9, 8):
        t = start + f * (((end or n / nfps)) - start)
        cap.set(1, int(t * nfps))
        ok, im = cap.read()
        if ok:
            if im.shape[1] > maxw:
                im = cv2.resize(im, None, fx=maxw / im.shape[1], fy=maxw / im.shape[1], interpolation=cv2.INTER_AREA)
            probe.append(im)
    cap.release()
    roi = content_roi(probe)
    probe = [p[roi[1]:roi[3], roi[0]:roi[2]] for p in probe]
    log(f"content roi {roi}")
    a_typ, l_typ = estimate_typical(probe, thr)
    if a_typ is None:
        return {"error": "no animal-like blobs found"}
    log(f"typical animal blob: area {a_typ:.0f}px, length {l_typ:.1f}px")
    rider_det = RiderDetector()

    segs = []
    seg = None
    prev = None
    next_yolo = start
    t_wall = time.time()
    lk = dict(winSize=(21, 21), maxLevel=3, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 20, 0.03))

    def new_seg(t, img):
        return {"t0": t, "frames": [], "axes": [], "riders": [], "H": np.eye(3), "debug": None,
                "shape": img.shape[:2], "tracks": {}, "next_id": 0, "debug_r": 0, "prev_pts": None, "prev_ids": None}

    for t, img in frames(path, fps, start, end, maxw, roi):
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        g2 = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        thumb = cv2.resize(gray, (64, 36), interpolation=cv2.INTER_AREA).astype(np.float32)
        pts, axes, fg = detect_animals(img, thr, a_typ, rng)
        cut = False
        Hstep = None
        if prev is not None:
            if np.mean(np.abs(thumb - prev["thumb"])) > 35:
                cut = True
            else:
                bgmask = (cv2.dilate(prev["fg"], np.ones((15, 15), np.uint8)) == 0).astype(np.uint8) * 255
                bgmask = cv2.resize(bgmask, (g2.shape[1], g2.shape[0]), interpolation=cv2.INTER_NEAREST)
                p0 = cv2.goodFeaturesToTrack(prev["g2"], 600, 0.01, 8, mask=bgmask)
                if p0 is None or len(p0) < 40:
                    cut = True
                else:
                    p1, st, _ = cv2.calcOpticalFlowPyrLK(prev["g2"], g2, p0, None, **lk)
                    ok = st.ravel() == 1
                    if ok.sum() < 40:
                        cut = True
                    else:
                        Hs, inl = cv2.findHomography(p0[ok].reshape(-1, 2) * 2, p1[ok].reshape(-1, 2) * 2,
                                                     cv2.RANSAC, 3.0)
                        if Hs is None or inl.sum() < 30 or inl.mean() < 0.4:
                            cut = True
                        else:
                            Hstep = Hs  # prev -> cur (full-res coords)
        if prev is None or cut:
            if seg is not None:
                segs.append(seg)
            seg = new_seg(t, img)
            if debug_key:  # reference frame of the segment, for manual scale calibration (scratch, not repo)
                cv2.imwrite(os.path.join(SCRATCH, f"{debug_key}_seg{len(segs)}_ref.jpg"), img,
                            [cv2.IMWRITE_JPEG_QUALITY, 85])
            Hcur = np.eye(3)  # cur -> ref
        else:
            Hcur = seg["H"] @ np.linalg.inv(Hstep)
        # ---- flow-based velocities for previous detections, then tracking
        ids = np.full(len(pts), -1, int)
        flow = None
        if prev is not None and not cut:
            flow = cv2.calcOpticalFlowFarneback(prev["g2"], g2, None, 0.5, 4, 15, 3, 5, 1.2, 0)
            # keep only single-animal blobs that are moving (rules out grass clumps, mounds, gear)
            mov = []
            for p0_, p1_ in axes:
                c_ = (np.array(p0_) + np.array(p1_)) / 2
                xi = int(np.clip(c_[0] / 2, 1, g2.shape[1] - 2))
                yi = int(np.clip(c_[1] / 2, 1, g2.shape[0] - 2))
                fv = np.median(flow[yi - 1:yi + 2, xi - 1:xi + 2].reshape(-1, 2), 0) * 2
                cam = apply_h(Hstep, c_[None])[0] - c_
                if np.hypot(*(fv - cam)) > 1.2:
                    mov.append((p0_, p1_))
            axes = mov
        else:
            axes = []
        if flow is not None and seg["prev_pts"] is not None and len(seg["prev_pts"]):
            pp = seg["prev_pts"]
            fx = np.zeros((len(pp), 2), np.float32)
            for k, (x, y) in enumerate(pp / 2):
                xi, yi = int(np.clip(x, 1, g2.shape[1] - 2)), int(np.clip(y, 1, g2.shape[0] - 2))
                fx[k] = np.median(flow[yi - 1:yi + 2, xi - 1:xi + 2].reshape(-1, 2), 0) * 2
            pred = pp + fx  # in current image coords
            dt = t - prev["t"]
            q0 = apply_h(seg["H"], pp)
            q1 = apply_h(Hcur, pred)
            vel = (q1 - q0) / dt
            for k, tid in enumerate(seg["prev_ids"]):
                tr = seg["tracks"][tid]
                tr["v"].append(vel[k].tolist())
            m = greedy_match(pred, pts, gate=0.8 * l_typ)
            for i, j in m:
                ids[j] = seg["prev_ids"][i]
        for j in range(len(pts)):
            if ids[j] < 0:
                ids[j] = seg["next_id"]
                seg["next_id"] += 1
                seg["tracks"][ids[j]] = {"t": [], "p": [], "v": []}
        pref = apply_h(Hcur, pts)
        for j in range(len(pts)):
            tr = seg["tracks"][ids[j]]
            tr["t"].append(t)
            tr["p"].append(pref[j].tolist())
        for p0_, p1_ in axes:
            seg["axes"].append(apply_h(Hcur, np.array([p0_, p1_])).tolist())
        # ---- riders
        if t >= next_yolo:
            rd = rider_det(img)
            next_yolo = t + yolo_every
            if len(rd):
                rp = apply_h(Hcur, rd[:, :2])
                for r, q in zip(rd, rp):
                    seg["riders"].append([t, q[0], q[1], r[2], r[3]])
            if (seg["debug"] is None or (seg["debug_r"] == 0 and len(rd))) and len(pts) > 5:
                seg["debug_r"] = len(rd)
                dbg = img.copy()
                for x, y in pts:
                    cv2.circle(dbg, (int(x), int(y)), 3, (0, 255, 0), -1)
                for r in rd:
                    cv2.circle(dbg, (int(r[0]), int(r[1])), 14, (0, 0, 255) if r[3] else (255, 0, 255), 2)
                seg["debug"] = cv2.resize(dbg, None, fx=0.6, fy=0.6)
        seg["frames"].append([t, len(pts)])
        seg["H"] = Hcur
        seg["prev_pts"], seg["prev_ids"] = pts, ids
        prev = {"t": t, "g2": g2, "thumb": thumb, "fg": fg}
        if len(seg["frames"]) % 50 == 0:
            log(f"  t={t:.1f}s  animals={len(pts)}  segs={len(segs) + 1}  wall={time.time() - t_wall:.0f}s")
    if seg is not None:
        segs.append(seg)
    return {"segs": segs, "a_typ": a_typ, "l_typ": l_typ, "fps": fps}


def to_metric(ex, body_m=BODY_M, scale=None, vfov=46.0, seg_scales=None):
    """Convert each segment to metres; returns list of dicts with animal and rider tracks."""
    out = []
    for si, s in enumerate(ex["segs"]):
        dur = s["frames"][-1][0] - s["t0"] if s["frames"] else 0
        if dur < 8:
            continue
        H, W = s["shape"]
        vel = []
        for tr in s["tracks"].values():
            if len(tr["v"]) >= 5:
                pv = np.array(tr["p"])[:len(tr["v"])]
                vv = np.array(tr["v"])
                vel.append(np.hstack([pv[:, 1:2], vv]))
        vel = np.vstack(vel) if vel else None
        sc = (seg_scales or {}).get(si, scale)
        gm = ManualGroundMap(sc, H, W, vfov, body_m) if sc else GroundMap(s["axes"], H, W, vel, body_m)
        if not gm.ok:
            continue
        animals = []
        for tid, tr in s["tracks"].items():
            if len(tr["t"]) < 5:
                continue
            P = gm.to_m(np.array(tr["p"]))
            T = np.array(tr["t"])
            # velocity from flow in ref px/s -> metres via local Jacobian
            V = np.full_like(P, np.nan)
            if tr["v"]:
                pv = np.array(tr["p"])[:len(tr["v"])]
                vv = np.array(tr["v"])
                fwd = gm.to_m(pv + vv * 0.2)
                V[:len(vv)] = (fwd - P[:len(vv)]) / 0.2
            animals.append({"t": T, "p": P, "v": V})
        riders = link_riders(np.array(s["riders"]).reshape(-1, 5), gm)
        out.append({"seg": si, "t0": s["t0"], "dur": dur, "animals": animals, "riders": riders,
                    "mpp_mid": gm.mpp_mid, "k": gm.k, "scale_notes": gm.notes, "debug": s["debug"]})
    return out


def link_riders(R, gm, fps=5.0):
    """Link per-second rider detections into tracks (greedy), keep tracks with a person/bike detection."""
    if len(R) == 0:
        return []
    P = gm.to_m(R[:, 1:3])
    tracks = []
    for t in np.unique(R[:, 0]):
        idx = list(np.nonzero(R[:, 0] == t)[0])
        cands = []
        for ti, tr in enumerate(tracks):
            dt = t - tr["t"][-1]
            if dt > 4.0:
                continue
            for j in idx:
                d = float(np.hypot(*(P[j] - tr["p"][-1])))
                if d < 4 + 9 * dt:
                    cands.append((d, ti, j))
        used_t, used_j = set(), set()
        for d, ti, j in sorted(cands):
            if ti in used_t or j in used_j:
                continue
            tracks[ti]["t"].append(t)
            tracks[ti]["p"].append(P[j])
            tracks[ti]["hp"].append(R[j, 4])
            used_t.add(ti)
            used_j.add(j)
        for j in idx:
            if j not in used_j:
                tracks.append({"t": [t], "p": [P[j]], "hp": [R[j, 4]]})
    out = []
    for tr in tracks:
        if len(tr["t"]) < 3 or np.mean(tr["hp"]) < 0.3:
            continue
        T = np.array(tr["t"])
        Pp = np.array(tr["p"])
        tt = np.arange(T[0], T[-1] + 1e-6, 1 / fps)
        # interpolate only across gaps <= 3 s
        gaps = np.interp(tt, T[:-1], np.diff(T)) if len(T) > 1 else np.zeros_like(tt)
        pi = np.stack([np.interp(tt, T, Pp[:, 0]), np.interp(tt, T, Pp[:, 1])], 1)
        keep = gaps <= 3.0
        out.append({"t": tt[keep], "p": pi[keep]})
    return out


# ----------------------------------------------------------------------------- analysis
def smooth(x, n=5):
    if len(x) < n:
        return x
    k = np.ones(n) / n
    pad = np.pad(x, ((n // 2, n - 1 - n // 2),) + ((0, 0),) * (x.ndim - 1), mode="edge")
    if x.ndim == 1:
        return np.convolve(pad, k, "valid")
    return np.stack([np.convolve(pad[:, i], k, "valid") for i in range(x.shape[1])], 1)


def rider_at(riders, t):
    """Positions of all musterers at time t (interpolated on their tracks; none across gaps)."""
    ps = []
    for r in riders:
        T = r["t"]
        if len(T) < 2 or t < T[0] or t > T[-1]:
            continue
        i = int(np.searchsorted(T, t))
        i = min(max(i, 1), len(T) - 1)
        if T[i] - T[i - 1] > 0.5:  # gap in the track
            continue
        w = (t - T[i - 1]) / max(T[i] - T[i - 1], 1e-6)
        ps.append(r["p"][i - 1] * (1 - w) + r["p"][i] * w)
    return np.array(ps).reshape(-1, 2)


def analyse(segs, fps=5.0):
    from scipy.spatial import cKDTree
    onsets, bal, moving_speeds, nn_walk, breaks, moveoff = [], [], [], [], [], []
    n_rider_frames = 0
    w1 = max(3, int(round(fps)))  # samples per second
    for s in segs:
        an, riders = s["animals"], s["riders"]
        # strip animal tracks that are actually the musterers' horses/bikes
        clean = []
        for a in an:
            near = 0
            for k in range(0, len(a["t"]), 4):
                rp = rider_at(riders, a["t"][k])
                if len(rp) and np.min(np.hypot(*(rp - a["p"][k]).T)) < 3.0:
                    near += 1
            if near < 0.3 * math.ceil(len(a["t"]) / 4):
                clean.append(a)
        an = clean
        for a in an:
            sp = np.hypot(*a["v"].T)
            a["spd"] = smooth(np.nan_to_num(sp, nan=0.0), w1)
            a["vs"] = smooth(np.nan_to_num(a["v"], nan=0.0), w1)
        # frame table
        times = sorted({round(float(t), 3) for a in an for t in a["t"]})
        by_t = {}
        for ai, a in enumerate(an):
            for k, t in enumerate(a["t"]):
                by_t.setdefault(round(float(t), 3), []).append((ai, k))
        for t in times:
            lst = by_t[t]
            if len(lst) < 3:
                continue
            P = np.array([an[ai]["p"][k] for ai, k in lst])
            S = np.array([an[ai]["spd"][k] for ai, k in lst])
            rp = rider_at(riders, t)
            if len(rp):
                n_rider_frames += 1
            mob_moving = np.median(S) > 0.5
            if mob_moving:
                moving_speeds.extend(S[S > 0.4].tolist())
                if int(round(t * fps)) % w1 == 0:  # one sample per second for spacing
                    d, _ = cKDTree(P).query(P, 2)
                    nn_walk.extend(d[:, 1].tolist())
        # ---- per-animal events
        for a in an:
            T, P, S, Vs = a["t"], a["p"], a["spd"], a["vs"]
            n = len(T)
            if n < 3 * w1:
                continue
            # flight-zone onsets: >=2 s standing (<0.25 m/s) then >=1 s moving (>0.5 m/s)
            k = 2 * w1
            while k < n - w1:
                if S[k] >= 0.3 and S[k - 1] < 0.3 and np.all(S[k - 2 * w1:k] < 0.25) and np.all(S[k + 1:k + w1 + 1] > 0.5):
                    rp = rider_at(riders, T[k])
                    if len(rp):
                        dv = P[k] - rp
                        dist = np.hypot(*dv.T)
                        j = int(np.argmin(dist))
                        away = float(np.dot(Vs[min(k + w1 // 2, n - 1)], dv[j]) / (dist[j] * max(S[min(k + w1 // 2, n - 1)], 1e-6) + 1e-9))
                        # neighbours already moving at onset (contagion vs direct pressure)
                        lst = by_t.get(round(float(T[k]), 3), [])
                        PN = np.array([an[ai]["p"][kk] for ai, kk in lst])
                        SN = np.array([an[ai]["spd"][kk] for ai, kk in lst])
                        dn = np.hypot(*(PN - P[k]).T)
                        nb = (dn < 10) & (dn > 0.1)
                        frac = float(np.mean(SN[nb] > 0.5)) if nb.any() else 0.0
                        later = S[k + w1:min(n, k + 4 * w1)]
                        onsets.append({"t": float(T[k]), "dist": float(dist[j]), "away": away,
                                       "nbMoving": frac, "seg": s["seg"],
                                       "speedAfter": float(np.median(later)) if len(later) else float("nan")})
                    k += 2 * w1
                else:
                    k += 1
            # point of balance samples: once per second while moving with a musterer within 30 m
            for k in range(0, n - 2 * w1, w1):
                if S[k] < 0.5:
                    continue
                rp = rider_at(riders, T[k])
                if not len(rp):
                    continue
                dv = rp - P[k]
                dist = np.hypot(*dv.T)
                j = int(np.argmin(dist))
                if dist[j] > 30:
                    continue
                h0 = Vs[k] / (np.hypot(*Vs[k]) + 1e-9)
                h1v = Vs[k + 2 * w1]
                if np.hypot(*h1v) < 0.3:
                    continue
                h1 = h1v / np.hypot(*h1v)
                rdir = dv[j] / dist[j]
                ang = math.degrees(math.acos(np.clip(np.dot(-h0, rdir), -1, 1)))  # 0 = rider straight behind
                dpsi = math.degrees(math.atan2(h0[0] * h1[1] - h0[1] * h1[0], np.dot(h0, h1)))
                # rider side: sign of cross(h0, rdir); turning away = opposite sign
                side = h0[0] * rdir[1] - h0[1] * rdir[0]
                away_turn = (dpsi * side) < 0
                bal.append({"angle": ang, "dpsi": dpsi, "awayTurn": bool(away_turn), "dist": float(dist[j])})
            # breakaways: fast (>2 m/s) run heading away from the mob centre, ending when it slows/turns
            k = 0
            while k < n - w1:
                if S[k] > 2.0:
                    lst = by_t.get(round(float(T[k]), 3), [])
                    PN = np.array([an[ai]["p"][kk] for ai, kk in lst])
                    c = np.median(PN, 0)
                    rad = P[k] - c
                    if np.dot(Vs[k], rad) / (np.hypot(*rad) * S[k] + 1e-9) > 0.6:
                        e = k
                        while e < n - 1 and S[e] > 0.7 and np.dot(Vs[e], rad) > 0:
                            e += 1
                        run = float(np.hypot(*(P[e] - P[k])))
                        dn = np.sort(np.hypot(*(PN - P[k]).T))
                        if (run > 15 and (T[e] - T[k]) > 2 and (T[k] - T[0]) >= 3.0
                                and S[k:e + 1].max() < 9 and dn[min(5, len(dn) - 1)] < 8):
                            breaks.append({"t": float(T[k]), "runM": run, "secs": float(T[e] - T[k]),
                                           "peakSpeed": float(S[k:e + 1].max()),
                                           "startNN5": float(dn[min(5, len(dn) - 1)]), "seg": s["seg"]})
                        k = e + w1
                        continue
                k += 1
    return {"onsets": onsets, "balance": bal, "movingSpeeds": moving_speeds, "nnWalk": nn_walk,
            "breaks": breaks, "riderFrames": n_rider_frames}


def stats(x):
    x = np.asarray([v for v in x if np.isfinite(v)])
    if len(x) == 0:
        return None
    return {"median": round(float(np.median(x)), 2),
            "iqr": [round(float(np.percentile(x, 25)), 2), round(float(np.percentile(x, 75)), 2)], "n": int(len(x))}


def fit_balance(bal):
    """Logistic fit of P(turn away) vs musterer angle (0 = straight behind). Returns switch angle."""
    if len(bal) < 30:
        return None
    A = np.array([b["angle"] for b in bal])
    turn = np.array([abs(b["dpsi"]) > 40 and b["awayTurn"] for b in bal], float)
    fwd = np.array([abs(b["dpsi"]) < 20 for b in bal])
    use = (turn > 0) | fwd
    A, Y = A[use], turn[use]
    if len(A) < 30 or Y.sum() < 5 or (1 - Y).sum() < 5:
        return None

    def nll(a0, s):
        p = 1 / (1 + np.exp(-(A - a0) / s))
        p = np.clip(p, 1e-6, 1 - 1e-6)
        return -np.sum(Y * np.log(p) + (1 - Y) * np.log(1 - p))

    def best(Ab, Yb):
        g = [(nll_b(Ab, Yb, a0, s), a0, s) for a0 in np.arange(20, 181, 2.5) for s in (5, 10, 20, 35)]
        return min(g)[1:]

    def nll_b(Ab, Yb, a0, s):
        p = np.clip(1 / (1 + np.exp(-(Ab - a0) / s)), 1e-6, 1 - 1e-6)
        return -np.sum(Yb * np.log(p) + (1 - Yb) * np.log(1 - p))

    a0, s = best(A, Y)
    rng = np.random.default_rng(1)
    boots = []
    for _ in range(100):
        i = rng.integers(0, len(A), len(A))
        boots.append(best(A[i], Y[i])[0])
    bins = np.arange(0, 181, 30)
    table = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (A >= lo) & (A < hi)
        if m.sum():
            table.append({"from": int(lo), "to": int(hi), "n": int(m.sum()), "pTurn": round(float(Y[m].mean()), 2)})
    return {"switchAngleFromBehind": round(float(a0), 1),
            "switchAngleFromNose": round(180 - float(a0), 1),
            "ci90FromBehind": [round(float(np.percentile(boots, 5)), 1), round(float(np.percentile(boots, 95)), 1)],
            "n": int(len(A)), "nTurn": int(Y.sum()), "byAngle": table}


# ----------------------------------------------------------------------------- plot
def plot(segs, key, title, path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    cand = [s for s in segs if s["riders"]] or segs
    if not cand:
        return
    s = max(cand, key=lambda s: sum(len(r["t"]) for r in s["riders"]) + 0.01 * s["dur"])
    fig, ax = plt.subplots(figsize=(6, 5), dpi=90)
    an = sorted(s["animals"], key=lambda a: -len(a["t"]))[:400]
    for a in an:
        ax.plot(a["p"][:, 0], -a["p"][:, 1], "-", color="#8a7a66", lw=0.5, alpha=0.5)
    for i, r in enumerate(s["riders"]):
        ax.plot(r["p"][:, 0], -r["p"][:, 1], "-", color="#d0312d", lw=2)
        ax.plot(r["p"][0, 0], -r["p"][0, 1], "o", color="#d0312d", ms=4)
    ax.set_aspect("equal")
    ax.set_xlabel("m")
    ax.set_ylabel("m (approx. ground, up = away from camera)")
    ax.set_title(f"{title[:50]}\nsegment {s['seg']}, {s['dur']:.0f}s; brown = cattle tracks, red = musterers", fontsize=8)
    ax.tick_params(labelsize=7)
    fig.tight_layout()
    fig.savefig(path, dpi=90)
    plt.close(fig)


# ----------------------------------------------------------------------------- main
def save_tracks(segs, path):
    d = {}
    for i, s in enumerate(segs):
        d[f"s{i}_meta"] = np.array([s["seg"], s["t0"], s["dur"], s["mpp_mid"], s["k"]])
        d[f"s{i}_note"] = np.array(s["scale_notes"])
        for j, a in enumerate(s["animals"]):
            d[f"s{i}_a{j}"] = np.hstack([a["t"][:, None], a["p"], a["v"]]).astype(np.float32)
        for j, r in enumerate(s["riders"]):
            d[f"s{i}_r{j}"] = np.hstack([r["t"][:, None], r["p"]]).astype(np.float32)
    np.savez_compressed(path, **d)


def load_tracks(path):
    z = np.load(path)
    segs = {}
    for k in z.files:
        si = int(k.split("_")[0][1:])
        s = segs.setdefault(si, {"animals": [], "riders": []})
        part = k.split("_", 1)[1]
        if part == "meta":
            m = z[k]
            s.update(seg=int(m[0]), t0=float(m[1]), dur=float(m[2]), mpp_mid=float(m[3]), k=float(m[4]))
        elif part == "note":
            s["scale_notes"] = str(z[k])
        elif part[0] == "a":
            a = z[k].astype(np.float64)
            s["animals"].append({"t": a[:, 0], "p": a[:, 1:3], "v": a[:, 3:5]})
        elif part[0] == "r":
            r = z[k].astype(np.float64)
            s["riders"].append({"t": r[:, 0], "p": r[:, 1:3]})
    return [segs[i] for i in sorted(segs)]


def summarise(res, segs):
    out = {}
    ons = res["onsets"]
    direct = [o for o in ons if o["away"] > 0.3 and o["dist"] < 80]
    first = [o for o in direct if o["nbMoving"] < 0.5]
    if first:
        out["flightZone"] = stats([o["dist"] for o in first])
        out["flightZone"]["def"] = ("distance to nearest musterer when a standing animal (<0.25 m/s for 2 s) "
                                    "starts moving away (>0.3 m/s, then >0.5 m/s for 1 s), fewer than half its "
                                    "neighbours within 10 m already moving")
        out["flightZoneAllOnsets"] = stats([o["dist"] for o in direct])
        out["moveOffSpeed"] = stats([o["speedAfter"] for o in direct])
        out["moveOffSpeed"]["def"] = "median speed 1-4 s after each onset (m/s)"
    b = fit_balance(res["balance"])
    if b:
        out["balanceAngle"] = b
    if len(res["movingSpeeds"]) > 50:
        ms = np.array(res["movingSpeeds"])
        out["walkSpeed"] = stats(ms)
        out["walkSpeed"]["fracAbove2"] = round(float(np.mean(ms > 2.0)), 3)
        out["walkSpeed"]["def"] = "speeds (>0.4 m/s) of animals in frames where the median animal moves >0.5 m/s"
    if len(res["nnWalk"]) > 50:
        out["spacing"] = stats(res["nnWalk"])
        out["spacing"]["def"] = "nearest-neighbour centre distance, frames where the mob is walking (1 sample/s)"
    if res["breaks"]:
        out["breakaways"] = [{k: round(v, 1) if isinstance(v, float) else v for k, v in b.items()} for b in res["breaks"]]
    out["metresPerPixel"] = round(float(np.median([s["mpp_mid"] for s in segs])), 4)
    out["segments"] = [{"seg": s["seg"], "t0": round(s["t0"], 1), "dur": round(s["dur"], 1),
                        "animalTracks": len(s["animals"]), "musterers": len(s["riders"]),
                        "mppMid": round(s["mpp_mid"], 4), "scale": s["scale_notes"]} for s in segs]
    out["nOnsetsRaw"] = len(ons)
    return out


def merge_json(key, entry):
    p = HERE / "measurements.json"
    d = json.loads(p.read_text()) if p.exists() else {}
    old = d.get(key, {})
    old.update(entry)
    d[key] = old
    p.write_text(json.dumps(d, indent=1) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video", nargs="?")
    ap.add_argument("--key", required=True)
    ap.add_argument("--source", default="local")
    ap.add_argument("--slug", default="")
    ap.add_argument("--title", default="")
    ap.add_argument("--fps", type=float, default=5.0)
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--end", type=float, default=None)
    ap.add_argument("--thr", type=float, default=28.0)
    ap.add_argument("--yolo-every", type=float, default=1.5)
    ap.add_argument("--analyse-only", action="store_true")
    ap.add_argument("--scale", default="", help="manual calibration 'y1:L1,y2:L2' (body px at rows, ref frame)")
    ap.add_argument("--seg-scale", action="append", default=[], help="per segment 'seg=y1:L1,y2:L2'")
    ap.add_argument("--vfov", type=float, default=46.0)
    ap.add_argument("--body-m", type=float, default=BODY_M, help="nose-to-tail length used for scale (weaners ~1.8)")
    a = ap.parse_args()
    (HERE / "tracks").mkdir(exist_ok=True)
    (HERE / "plots").mkdir(exist_ok=True)
    (HERE / "debug").mkdir(exist_ok=True)
    tp = HERE / "tracks" / f"{a.key}.npz"
    rawp = HERE / "tracks" / f"{a.key}.raw.pkl.gz"
    import gzip, pickle
    if a.analyse_only:
        with gzip.open(rawp, "rb") as fh:
            ex = pickle.load(fh)
    else:
        ex = extract(a.video, a.fps, a.start, a.end, a.thr, a.yolo_every, debug_key=a.key)
        if "error" not in ex:
            with gzip.open(rawp, "wb") as fh:
                pickle.dump(ex, fh)
    if True:
        if "error" in ex:
            merge_json(a.key, {"source": a.source, "slug": a.slug, "title": a.title, "measurable": False,
                               "reason": ex["error"]})
            print(ex["error"])
            return
        parse = lambda t: [tuple(map(float, q.split(":"))) for q in t.split(",")] if t else None
        seg_sc = {int(q.split("=")[0]): parse(q.split("=")[1]) for q in a.seg_scale}
        segs = to_metric(ex, a.body_m, parse(a.scale), a.vfov, seg_sc)
        if not seg_sc and not a.scale:
            print("WARNING: automatic scale (unreliable); calibrate with --scale/--seg-scale")
        for s in segs:
            if s["debug"] is not None:
                cv2.imwrite(str(HERE / "debug" / f"{a.key}_seg{s['seg']}.jpg"), s["debug"],
                            [cv2.IMWRITE_JPEG_QUALITY, 60])
        save_tracks(segs, tp)
    res = analyse(segs, a.fps)
    summ = summarise(res, segs) if segs else {}
    entry = {"source": a.source, "slug": a.slug, "title": a.title, "view": "aerial", "measurable": bool(segs)}
    entry.update(summ)
    merge_json(a.key, entry)
    plot(segs, a.key, a.title or a.key, HERE / "plots" / f"{a.key}.png")
    print(json.dumps({k: v for k, v in summ.items() if k != "segments"}, indent=1)[:3000])
    print("segments:", json.dumps(summ.get("segments", []))[:1500])


if __name__ == "__main__":
    main()
