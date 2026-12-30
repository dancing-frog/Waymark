import { defaults, preferences, type Settings } from "./model";

export type ScenarioId =
  | "balanced"
  | "high-fatigue"
  | "tight-margin"
  | "peak-season";

export type ScenarioPreset = {
  id: ScenarioId;
  name: string;
  summary: string;
  patch: Partial<Settings>;
};

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "balanced",
    name: "Balanced baseline",
    summary:
      "Default Loom & Kiln assumptions: 50% COGS, 70% read, 30% click, 1% opt-out, 3/week cap.",
    patch: {
      discount: defaults.discount,
      cap: defaults.cap,
      fatigue: defaults.fatigue,
      cost: { ...defaults.cost },
      cogs: defaults.cogs,
      delivery: defaults.delivery,
      read: defaults.read,
      click: defaults.click,
      purchase: defaults.purchase,
      unsubscribe: defaults.unsubscribe,
      baseline: defaults.baseline,
      effect: defaults.effect,
      average: defaults.average,
    },
  },
  {
    id: "high-fatigue",
    name: "High contact fatigue",
    summary:
      "Saturated audience: 48% read, 18% click, 3.2% opt-out, stricter 2/week cap, fatigue after 2 unopened.",
    patch: {
      cap: 2,
      fatigue: 2,
      delivery: 92,
      read: 48,
      click: 18,
      purchase: 11,
      unsubscribe: 3.2,
      baseline: 2.5,
      effect: 0.4,
    },
  },
  {
    id: "tight-margin",
    name: "Tight margin & discount risk",
    summary:
      "72% COGS, 10% max discount, higher WhatsApp cost (120), 4% organic baseline to stress-test ROI.",
    patch: {
      discount: 10,
      cogs: 72,
      cost: { WhatsApp: 120, Email: 12, SMS: 45 },
      baseline: 4,
      effect: 0.6,
      purchase: 14,
    },
  },
  {
    id: "peak-season",
    name: "Peak festive demand",
    summary:
      "High intent: 6.5% baseline, +2.2pp treatment effect, 78% read, 36% click, higher AOV.",
    patch: {
      delivery: 96,
      read: 78,
      click: 36,
      purchase: 22,
      unsubscribe: 0.8,
      baseline: 6.5,
      effect: 2.2,
      average: 320000,
    },
  },
];

export function applyScenarioPreset(
  current: Settings,
  presetId: ScenarioId,
): Settings {
  const preset = SCENARIO_PRESETS.find((item) => item.id === presetId);
  if (!preset) throw Error("Unknown scenario preset");
  return preferences.parse({
    ...current,
    ...preset.patch,
    cost: preset.patch.cost ? { ...preset.patch.cost } : { ...current.cost },
  });
}
