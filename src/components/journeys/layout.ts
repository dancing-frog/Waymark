import type { Channel, Step } from "../../lib/model";
import { triggers } from "../../lib/journeys";

export const SEND_STEP_CHANNELS: Record<string, Channel> = {
  "Send WhatsApp": "WhatsApp",
  "Send email": "Email",
  "Send SMS": "SMS",
};

const HORIZONTAL_STEP_SPACING = 280;
const VERTICAL_STEP_SPACING = 124;
const LAYOUT_CENTER_X = 320;

export function autoLayoutSteps(steps: Step[]): Step[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const root = steps.find((step) => triggers.includes(step.type)) ?? steps[0];
  if (!root) return steps;
  const depth = new Map<string, number>();
  const queue: string[] = [root.id];
  depth.set(root.id, 0);
  while (queue.length) {
    const currentId = queue.shift()!;
    const current = byId.get(currentId);
    const currentDepth = depth.get(currentId) ?? 0;
    if (!current) continue;
    for (const targetId of [current.next, current.no]) {
      if (!targetId || !byId.has(targetId)) continue;
      if ((depth.get(targetId) ?? -1) < currentDepth + 1) {
        depth.set(targetId, currentDepth + 1);
        queue.push(targetId);
      }
    }
  }
  const maxDepth = Math.max(0, ...depth.values());
  for (const step of steps) {
    if (!depth.has(step.id)) depth.set(step.id, maxDepth + 1);
  }
  const layers = new Map<number, Step[]>();
  for (const step of steps) {
    const level = depth.get(step.id) ?? 0;
    const list = layers.get(level);
    if (list) list.push(step);
    else layers.set(level, [step]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [level, layer] of layers) {
    const width = (layer.length - 1) * HORIZONTAL_STEP_SPACING;
    layer.forEach((step, idx) => {
      positions.set(step.id, {
        x: Math.round(LAYOUT_CENTER_X - width / 2 + idx * HORIZONTAL_STEP_SPACING),
        y: level * VERTICAL_STEP_SPACING,
      });
    });
  }
  return steps.map((step) => ({
    ...step,
    ...(positions.get(step.id) ?? { x: step.x, y: step.y }),
  }));
}
