import { createBike } from "./bike";
import { createFoot } from "./foot";
import { createHorse } from "./horse";
import type { RiderModel } from "./types";

/** All rider kinds. Add new ones (e.g. a dog) here. */
export const RIDERS = {
  horse: { label: "Horse", create: createHorse, eyeHeight: 2.4 },
  bike: { label: "Motorbike", create: createBike, eyeHeight: 1.6 },
  foot: { label: "On foot", create: createFoot, eyeHeight: 1.65 },
} satisfies Record<string, { label: string; create: () => RiderModel; eyeHeight: number }>;

export type RiderKind = keyof typeof RIDERS;
export const DEFAULT_RIDER: RiderKind = "horse";
