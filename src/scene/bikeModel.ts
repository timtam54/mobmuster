import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Where the rider sits, in the model's own coordinates (metres; the model
 * faces -z with its wheels on y = 0): on the seat, far enough back that the bars sit at the bottom of the view.
 */
const SEAT_Z = 0.32;
/** Rider's eye height seated on a trail bike, metres above the ground. */
const EYE_HEIGHT = 1.5;

export interface BikeModel {
  /** Bike facing +z, wheels on y = 0, seat at x = z = 0. Add to the scene as-is. */
  root: THREE.Group;
  eyeHeight: number;
}

/**
 * Load the trail bike ("Honda NXR Bros 2003" by andersonfo, CC BY 4.0; see
 * static/models/README.md) and normalise it for the rider's view. It's already
 * in metres; it only needs turning round and the seat moving to the origin.
 */
export async function loadBike(url: string): Promise<BikeModel> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;
  model.rotation.y = Math.PI;
  model.position.z = SEAT_Z;
  const root = new THREE.Group();
  root.add(model);
  root.traverse((o) => {
    // Always right under the camera, so never cull it.
    if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
  });
  return { root, eyeHeight: EYE_HEIGHT };
}
