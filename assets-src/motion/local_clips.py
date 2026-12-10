"""Record the step-1 verdict for the local clips in public/ (all eye-level except one) in measurements.json.

  python local_clips.py

The verdicts come from looking at sampled frames (3 per clip) and a YOLOv8s test on four of them
(see README.md). None is measurable with this pipeline; the reasons are recorded per clip.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
HELMET = ("eye-level camera carried by the musterer (helmet/chest/handheld), moving and bobbing with "
          "the horse; no ground plane or camera height known, so distances and speeds cannot be "
          "recovered without a monocular ground-plane model (not attempted). YOLOv8s does detect the "
          "near cattle well at this view (15-25 cows per frame), so it is a candidate for future work.")
CLIPS = {
    "Keeping the lead Thin.MP4": HELMET,
    "Soft lead.MP4": HELMET + " Some shots are from a fixed point with a rider in view, but the cattle are "
                     "seen side-on at long range (scale changes ~10x across the frame).",
    "Turning down the road.MP4": HELMET,
    "blown the lead.MP4": HELMET + " Dust and occlusion in the mob.",
    "example of strung out mob.MP4": HELMET + " Mob is a thin line on the horizon.",
    "first start off dam.MP4": HELMET + " Low sun / glare, mob at long range.",
    "fixing the wing.MP4": HELMET,
    "gently shapeing lead..MP4": HELMET,
    "mob of fresh in the lead.MP4": HELMET,
    "rolling the lead on its self.MP4": HELMET,
    "starting 5000 head .MP4": HELMET + " Mob at long range on the horizon.",
    "starting off out of the pricle bush.MP4": HELMET + " Dust, low sun.",
    "starting off with fresh cattle.MP4": HELMET,
    "trouble starting off rolling wings.MP4": HELMET + " Trees occlude.",
    "turning heads before starting to walk.MP4": HELMET + " Dense mob, heavy overlap.",
}


def main():
    p = HERE / "measurements.json"
    d = json.loads(p.read_text()) if p.exists() else {}
    for f, why in CLIPS.items():
        key = "local_" + f.rsplit(".", 1)[0].strip(" .").lower().replace(" ", "_")
        d[key] = {"source": "local", "slug": "", "title": f, "measurable": False, "view": "eye-level", "reason": why}
    d["local_step_3_stacking_them_up"] = {
        "source": "local", "slug": "step_3_standing_them_up_149", "title": "Step 3 Stacking them up.mp4",
        "measurable": False, "view": "aerial",
        "reason": "aerial, but cattle are packed in feedlot pens (no open-ground flight response) and the "
                  "handler is on foot inside the pen; same footage as Clancy's video 149. Not used.",
    }
    p.write_text(json.dumps(d, indent=1) + "\n")


if __name__ == "__main__":
    main()
