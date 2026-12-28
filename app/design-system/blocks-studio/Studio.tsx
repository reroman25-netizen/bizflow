"use client";

import { useEffect, useMemo, useState } from "react";
import Storefront from "./Storefront";
import { demoBlocks, demoCatalog, type DemoKind } from "./demo";
import { labels, storeDefaults, type StudioPlan } from "./model";

const STORAGE_KEY = "tiyin:blocks-studio:v1";
const demos: DemoKind[] = ["food", "fashion", "beauty"];
type Plans = Record<DemoKind, StudioPlan>;

function initialPlans(): Plans {
  return Object.fromEntries(
    demos.map((kind) => [
      kind,
      {
        blocks: demoBlocks(demoCatalog(kind), kind),
        settings: { ...storeDefaults },
      },
    ]),
  ) as Plans;
}

function readPlans(raw: string, fallback: Plans) {
  const saved = JSON.parse(raw);
  return Object.fromEntries(
    demos.map((kind) => {
      const plan = saved?.[kind];
      const blocks = plan?.blocks;
      const settings = plan?.settings;
      if (
        !Array.isArray(blocks) ||
        !settings ||
        typeof settings !== "object" ||
        !blocks.every(
          (block) =>
            block &&
            Object.hasOwn(labels, block.kind) &&
            typeof block.id === "string" &&
            typeof block.title === "string" &&
            typeof block.ratio === "string" &&
            Array.isArray(block.ids),
        )
      )
        return [kind, fallback[kind]];
      return [kind, { blocks, settings: { ...storeDefaults, ...settings } }];
    }),
  ) as Plans;
}

export default function BlocksStudio() {
  const [kind, setKind] = useState<DemoKind>("food");
  const [plans, setPlans] = useState<Plans>(initialPlans);
  const [saveError, setSaveError] = useState(false);
  const catalog = useMemo(() => demoCatalog(kind), [kind]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setPlans(readPlans(raw, initialPlans()));
    } catch {
      setSaveError(true);
    }
  }, []);
  function write(next: Plans) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }
  return <Storefront key={kind} connected={{
    plan: plans[kind], catalog, buyer: catalog, demo: true,
    previewCatalog: (blockKind) => demoCatalog(blockKind === "service" ? "beauty" : "fashion"),
    save: (plan) => {
      const next = { ...plans, [kind]: plan };
      setPlans(next);
      write(next);
    },
    saveFeedback: saveError ? (
      <div className="studio-save" role="alert">
        Изменения пока хранятся только в открытой вкладке.
        <button type="button" onClick={() => write(plans)}>Повторить сохранение</button>
      </div>
    ) : null,
    tools: <select aria-label="Демонстрационная витрина" value={kind}
      onChange={(e) => setKind(e.target.value as DemoKind)}>
      <option value="food">Кафе</option>
      <option value="fashion">Магазин одежды</option>
      <option value="beauty">Салон красоты</option>
    </select>,
  }} />;
}
