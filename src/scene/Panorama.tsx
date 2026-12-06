import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { loadPanorama, type PanoramaInfo } from "./models";

/**
 * 360 photo as the scene background and as image-based lighting, so every
 * PBR surface is lit by the same sky the player sees. On load it reports the
 * horizon colour and sun direction read from the image so fog and the sun
 * light can match. If the file is missing the plain sky stays.
 */
export function Panorama({ onLoaded }: { onLoaded: (info: PanoramaInfo) => void }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    let cancelled = false;
    let texture: THREE.Texture | null = null;
    let envMap: THREE.Texture | null = null;
    loadPanorama()
      .then((info) => {
        if (cancelled) {
          info.texture.dispose();
          return;
        }
        texture = info.texture;
        const pmrem = new THREE.PMREMGenerator(gl);
        envMap = pmrem.fromEquirectangular(info.texture).texture;
        pmrem.dispose();
        scene.background = info.texture;
        scene.environment = envMap;
        // A tonemapped photo under-represents the sun relative to the blue sky, so
        // full-strength sky light turns tan ground grey-blue. The sun light makes up the rest.
        scene.environmentIntensity = 0.45;
        onLoaded(info);
      })
      .catch(() => {
        // No panorama: keep the plain sky.
      });
    return () => {
      cancelled = true;
      texture?.dispose();
      envMap?.dispose();
    };
  }, [scene, gl, onLoaded]);

  return null;
}
