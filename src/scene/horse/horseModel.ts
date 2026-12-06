import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Hip height of a stock horse, used to scale the model to metres. */
const TARGET_HIP_HEIGHT = 1.55;
/** Rider's eye above the saddle bone, seated. */
const EYE_ABOVE_SADDLE = 0.72;

export interface HorseModel {
  /** Horse facing +z, hooves on y = 0, saddle seat at x = z = 0. Add to the scene as-is. */
  root: THREE.Group;
  /** Eye height above the ground for a rider in the saddle, metres. */
  eyeHeight: number;
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction | null;
  walk: THREE.AnimationAction | null;
}

/**
 * Load the rigged horse and normalise it for the rider's view: metres, facing
 * +z, hooves on the ground, with the saddle at the origin so the camera can sit
 * straight above it.
 */
export async function loadHorse(url: string): Promise<HorseModel> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;
  model.updateMatrixWorld(true);

  const bones = new Map<string, THREE.Object3D>();
  model.traverse((o) => {
    // three strips "." from names; the export appends "_<n>".
    if ((o as THREE.Bone).isBone) bones.set(o.name.replace(/_\d+$/, ""), o);
    if ((o as THREE.Mesh).isMesh) {
      o.frustumCulled = false; // skinned bounds are unreliable and it's always in view
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (mat) mat.side = THREE.FrontSide;
    }
  });
  const pos = (name: string) => {
    const b = bones.get(name);
    return b ? new THREE.Vector3().setFromMatrixPosition(b.matrixWorld) : null;
  };

  const head = pos("head");
  const hips = pos("hips") ?? pos("pelvis");
  const hoof = pos("toes_end_l") ?? pos("foot_l");
  const seat = pos("saddle") ?? hips;
  if (!head || !hips || !hoof || !seat) throw new Error("horse rig is missing expected bones");

  // The file is y-up; only its facing needs fixing. (The rig's "mountpoint" bone
  // sits under the belly, so it's no use for the seat.)
  const up = new THREE.Vector3(0, 1, 0);
  const fwd = head.clone().sub(hips).setY(0).normalize();
  const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
  // Rows of the rotation that maps model axes (side, up, fwd) to world (x, y, z).
  const rot = new THREE.Matrix4().makeBasis(side, up, fwd).transpose();

  const s = TARGET_HIP_HEIGHT / (hips.y - hoof.y);
  const seatR = seat.clone().applyMatrix4(rot);
  const groundY = hoof.y;
  const saddleHeight = (seat.y - groundY) * s;

  const pivot = new THREE.Group();
  pivot.add(model);
  pivot.matrixAutoUpdate = false;
  pivot.matrix
    .makeScale(s, s, s)
    .multiply(new THREE.Matrix4().makeTranslation(-seatR.x, -groundY, -seatR.z))
    .multiply(rot);

  const root = new THREE.Group();
  root.add(pivot);

  const mixer = new THREE.AnimationMixer(model);
  const find = (re: RegExp) => gltf.animations.find((a) => re.test(a.name));
  const strip = (clip: THREE.AnimationClip | undefined) => {
    if (!clip) return null;
    // Drop root translation so the walk stays on the spot (the sim moves the horse).
    const c = clip.clone();
    c.tracks = c.tracks.filter((t) => !(/(^|\/)(_rootJoint|root_?\d*)\.position$/.test(t.name) || /^root_\d+\.position$/.test(t.name)));
    return mixer.clipAction(c);
  };
  const idle = strip(find(/idle/i));
  const walk = strip(find(/walk/i));
  idle?.play();
  walk?.play();
  if (walk) walk.weight = 0;

  return { root, eyeHeight: saddleHeight + EYE_ABOVE_SADDLE, mixer, idle, walk };
}
