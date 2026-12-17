import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { toFloat } from "./models";
import { IS_TOUCH } from "@/src/game/device";
import type { Tree } from "@/src/sim/world";
import { blobShadowTexture } from "./models";

/**
 * A green gum tree from the free "Highly Detailed Gum Tree 3D Models" pack on CGTrader
 * (royalty-free licence), converted from FBX through Blender, textures re-attached and
 * shrunk (see static/models/README.md).
 */
const TREE_URL = "/models/gumtree.glb";
/** A big paddock gum; the model is 26 m tall, so it's scaled down to this. */
const TARGET_HEIGHT = 17;
/** Trees nearer than this are drawn as the full model, the rest as a picture of it. */
const NEAR_DISTANCE = 70;
// Full-detail gums are heavy (~127k triangles each): a few near you, pictures further out.
const NEAR_MAX = IS_TOUCH ? 4 : 6;
const IMPOSTOR_SIZE = 512;

interface TreeModel {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  /** Side of the square the picture covers, at scale 1, m. */
  size: number;
}

let treePromise: Promise<TreeModel> | null = null;

/** Load the tree once: geometry baked to metres (scaled to TARGET_HEIGHT), base on the ground. */
function loadTree(): Promise<TreeModel> {
  return (treePromise ??= new GLTFLoader().loadAsync(TREE_URL).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const k = TARGET_HEIGHT / (box.max.y - box.min.y);
    const fit = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(0, -box.min.y, 0));
    const parts: TreeModel["parts"] = [];
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geometry = toFloat(mesh.geometry).applyMatrix4(new THREE.Matrix4().multiplyMatrices(fit, mesh.matrixWorld));
      const material = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (material.transparent) {
        // Leaves: a hard cut-out instead of blending, so overlapping trees never flicker.
        material.transparent = false;
        material.alphaTest = 0.5;
        material.depthWrite = true;
      }
      material.side = THREE.DoubleSide;
      parts.push({ geometry, material });
    });
    const size = Math.max((box.max.x - box.min.x) * k, (box.max.z - box.min.z) * k, TARGET_HEIGHT) * 1.02;
    return { parts, size };
  }));
}

/**
 * Render the tree from the side into a transparent picture, once. Distant
 * trees are drawn as this picture always turned to face the camera
 * ("impostors"), which costs two triangles each instead of 40,000.
 */
function makeImpostor(gl: THREE.WebGLRenderer, model: TreeModel): THREE.Texture {
  const scene = new THREE.Scene();
  for (const p of model.parts) scene.add(new THREE.Mesh(p.geometry, p.material));
  scene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.4);
  sun.position.set(0.6, 1, 1);
  scene.add(sun);
  const s = model.size;
  const cam = new THREE.OrthographicCamera(-s / 2, s / 2, s, 0, 0.1, 200);
  cam.position.set(0, 0, 80);
  cam.lookAt(0, 0, 0);
  // No multisampling: some Mac graphics drivers (Chrome on Apple silicon) crash on it here.
  const rt = new THREE.WebGLRenderTarget(IMPOSTOR_SIZE * 2, IMPOSTOR_SIZE * 2);
  const prevTarget = gl.getRenderTarget();
  const prevColor = gl.getClearColor(new THREE.Color());
  const prevAlpha = gl.getClearAlpha();
  gl.setRenderTarget(rt);
  gl.setClearColor(0x000000, 0);
  gl.clear();
  gl.render(scene, cam);
  gl.setRenderTarget(prevTarget);
  gl.setClearColor(prevColor, prevAlpha);
  return rt.texture;
}

/** The paddock's timber: full models close to the camera, pictures further off, and a shade patch under each. */
export function Trees({ trees, shadows = false }: { trees: Tree[]; shadows?: boolean }) {
  const gl = useThree((s) => s.gl);
  const [model, setModel] = useState<TreeModel | null>(null);

  useEffect(() => {
    if (trees.length === 0) return;
    let live = true;
    loadTree().then(
      (m) => live && setModel(m),
      (e) => console.warn("Tree model failed to load; no timber drawn.", e),
    );
    return () => {
      live = false;
    };
  }, [trees.length]);

  const view = useMemo(() => (model && trees.length > 0 ? new TreeView(gl, model, trees) : null), [gl, model, trees]);
  useEffect(() => () => view?.dispose(), [view]);
  useEffect(() => view?.setShadows(shadows), [view, shadows]);
  useFrame(({ camera }) => view?.update(camera));
  return view ? <primitive object={view.group} /> : null;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Owns the instanced meshes and re-sorts near and far trees as the camera moves. */
class TreeView {
  readonly group = new THREE.Group();
  private readonly near: THREE.InstancedMesh[];
  private readonly far: THREE.InstancedMesh;
  private readonly shade: THREE.InstancedMesh;
  private readonly impostor: THREE.Texture;
  private readonly order: number[];
  private nearSet = new Set<number>();
  private lastSort = new THREE.Vector3(Infinity, 0, Infinity);

  constructor(
    gl: THREE.WebGLRenderer,
    model: TreeModel,
    private readonly trees: Tree[],
  ) {
    this.impostor = makeImpostor(gl, model);
    this.near = model.parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, p.material, NEAR_MAX);
      m.count = 0;
      m.frustumCulled = false;
      return m;
    });
    const plane = new THREE.PlaneGeometry(model.size, model.size).translate(0, model.size / 2, 0);
    this.far = new THREE.InstancedMesh(
      plane,
      new THREE.MeshBasicMaterial({ map: this.impostor, alphaTest: 0.5, side: THREE.DoubleSide }),
      trees.length,
    );
    this.far.frustumCulled = false;
    // Shade under each tree, like the cattle's shadows.
    const shadeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shade = new THREE.InstancedMesh(
      shadeGeo,
      new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false, opacity: 0.55 }),
      trees.length,
    );
    trees.forEach((t, i) => {
      const d = t.canopy * 2.2;
      this.shade.setMatrixAt(i, _m.compose(_p.set(t.x, 0.03, t.z), _q.identity(), _s.set(d, 1, d)));
    });
    this.shade.instanceMatrix.needsUpdate = true;
    this.order = trees.map((_, i) => i);
    this.group.add(this.shade, this.far, ...this.near);
  }

  /** Near (full-detail) trees cast real shadows; the shade patch stays as soft ground shade. */
  setShadows(on: boolean) {
    for (const mesh of this.near) {
      mesh.castShadow = on;
      mesh.receiveShadow = on;
    }
    (this.shade.material as THREE.MeshBasicMaterial).opacity = on ? 0.3 : 0.55;
  }

  update(camera: THREE.Camera) {
    const c = camera.position;
    const { trees } = this;
    // Pick the nearest trees for full detail once the camera has moved a little.
    if (Math.hypot(c.x - this.lastSort.x, c.z - this.lastSort.z) > 3) {
      this.lastSort.copy(c);
      this.order.sort((a, b) => dist2(trees[a], c) - dist2(trees[b], c));
      this.nearSet = new Set();
      for (let k = 0; k < Math.min(NEAR_MAX, this.order.length); k++) {
        const i = this.order[k];
        if (dist2(trees[i], c) > NEAR_DISTANCE * NEAR_DISTANCE) break;
        this.nearSet.add(i);
      }
      let n = 0;
      for (const i of this.nearSet) {
        const t = trees[i];
        // A fixed turn per tree, so they don't all look identical.
        _q.setFromAxisAngle(_up, (i * 2.399) % (Math.PI * 2));
        _m.compose(_p.set(t.x, 0, t.z), _q, _s.setScalar(t.scale));
        for (const mesh of this.near) mesh.setMatrixAt(n, _m);
        n++;
      }
      for (const mesh of this.near) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    // Every far tree's picture turns to face the camera.
    let f = 0;
    for (let i = 0; i < trees.length; i++) {
      if (this.nearSet.has(i)) continue;
      const t = trees[i];
      _q.setFromAxisAngle(_up, Math.atan2(c.x - t.x, c.z - t.z));
      this.far.setMatrixAt(f++, _m.compose(_p.set(t.x, 0, t.z), _q, _s.setScalar(t.scale)));
    }
    this.far.count = f;
    this.far.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.impostor.dispose();
    for (const m of [...this.near, this.far, this.shade]) m.dispose();
  }
}

function dist2(t: Tree, c: THREE.Vector3): number {
  return (t.x - c.x) ** 2 + (t.z - c.z) ** 2;
}
