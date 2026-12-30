import { get, update } from "idb-keyval";
import { z } from "zod";
import { preferences, id, type Store, type Settings } from "./model";
const WORKSPACE_STORAGE_KEY = "waymark:loom-and-kiln:v1";
const snapshotSchema = z.object({
  workspace: id,
  revision: z.number().int().nonnegative(),
  now: z.number().int().positive(),
  seed: z.number().int(),
  settings: preferences,
  customers: z.array(z.any()),
  consents: z.array(z.any()),
  products: z.array(z.any()),
  orders: z.array(z.any()),
  carts: z.array(z.any()),
  segments: z.array(z.any()),
  templates: z.array(z.any()),
  campaigns: z.array(z.any()),
  recipients: z.array(z.any()),
  events: z.array(z.any()),
  jobs: z.array(z.any()),
  workflows: z.array(z.any()),
  enrollments: z.array(z.any()),
  insights: z.record(z.string(), z.string()),
  paused: z.boolean(),
  reminders: z.array(z.any()).optional(),
  inventoryEvents: z.array(z.any()).optional(),
});
export function parseSnapshot(raw: unknown): Store {
  return snapshotSchema.parse(raw) as Store;
}
export async function local(seedValue: number, settings: Settings) {
  return (
    (await get<Store>(WORKSPACE_STORAGE_KEY)) ?? {
      ...(await import("./seed")).seed(seedValue),
      settings,
    }
  );
}
export function persist(db: Store) {
  return update<Store>(WORKSPACE_STORAGE_KEY, (old) => {
    if ((old?.revision ?? 0) !== db.revision - 1)
      throw Error("Workspace changed in another tab. Reload to continue.");
    return db;
  });
}
