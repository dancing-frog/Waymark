import { get, update } from "idb-keyval";
import type { Store, Settings } from "./model";
const WORKSPACE_STORAGE_KEY = "waymark:loom-and-kiln:v1";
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
