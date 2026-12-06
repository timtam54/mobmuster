import { createBike } from "./bike";
import { createHorse } from "./horse";
import type { RiderModel } from "./types";

/** All rider kinds. Add new ones (e.g. a dog, or on foot for pen work) here. */
export const RIDERS = {
  horse: { label: "Horse", create: createHorse, eyeHeight: 2.4 },
  bike: { label: "Motorbike", create: createBike, eyeHeight: 1.6 },
} satisfies Record<string, { label: string; create: () => RiderModel; eyeHeight: number }>;

export type RiderKind = keyof typeof RIDERS;
export const DEFAULT_RIDER: RiderKind = "horse";
