# Models

- `brahman.glb` — "Brahman Cow" by kunyong_Chen on Sketchfab
  (https://sketchfab.com/3d-models/brahman-cow-d77b862414c048728e02d66671808d13),
  licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Unmodified file;
  extra gaits (trot, canter, gallop, graze) are generated in code on its skeleton.
  Attribution must stay in the app credits.
- `horse.glb` — "HORSE - Realistic 3D Model (DEMO FREE)" by WildMesh 3D on Sketchfab
  (https://sketchfab.com/3d-models/horse-realistic-3d-model-demo-free-65d6a70a6721495f938c93e80a5998e4),
  licensed **CC BY-NC 4.0 (non-commercial)**: fine for private demos, but must be replaced
  (e.g. by the paid WildMesh pack) before any commercial use. Converted to metal/rough
  materials, textures resized to 1K WebP, animations resampled.
- `bike.glb` — "Honda NXR Bros 2003" by andersonfo on Sketchfab
  (https://sketchfab.com/3d-models/honda-nxr-bros-2003-2e88ff65e98e4d0c802242bdeccaf28d),
  licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Textures converted to
  1K WebP (18 MB → 3.8 MB) and the lights' glass (transmission) effect removed for speed.
  Attribution must stay in the app credits.
- `tree.glb` — "Jacaranda Tree" from Poly Haven (https://polyhaven.com/a/jacaranda_tree), CC0.
  Simplified from 3.9M to ~40k triangles, textures 512 px WebP, 214 MB → 3.5 MB. Leaves are drawn
  as a hard cut-out; distant trees use a picture of it rendered at load (see src/scene/Trees.tsx).
- `rock.glb` — "Namaqualand Boulder 04" from Poly Haven (https://polyhaven.com/a/namaqualand_boulder_04), CC0.
  Simplified to ~5.4k triangles, textures 512 px WebP, 3.7 MB → 268 KB. Drawn instanced (src/scene/Rocks.tsx).
- `rock2.glb`, `rock3.glb` — "Namaqualand Boulder 02" and "Namaqualand Boulder 05", Poly Haven, CC0.
- `log.glb` — "Dead Tree Trunk 02", Poly Haven, CC0. `stump.glb` — "Tree Stump 01", Poly Haven, CC0.
  All simplified to 3–6k triangles with 512 px WebP textures (~300 KB each); drawn instanced (src/scene/Rocks.tsx).
- `gumtree.glb` — the green tree from "Highly Detailed Gum Tree 3D Models" (free on CGTrader,
  https://www.cgtrader.com/free-3d-models/plant/leaf/highly-detailed-gum-tree-3d-models, royalty-free licence).
  FBX converted to glTF in Blender; textures extracted from the FBX and re-attached (leaf and branch
  cards as alpha cut-outs), resized to WebP, bark simplified, geometry quantized: 41 MB → 6.5 MB, ~88k triangles.
  Replaces tree.glb (Poly Haven jacaranda), which stays as a fallback.
