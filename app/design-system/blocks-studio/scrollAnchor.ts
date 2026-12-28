type Anchor = { id: string; top: number };
type Layout = { blocks: Array<{ id: string }> };

export function captureStorefrontAnchor(root: ParentNode, plan: Layout): Anchor | undefined {
  const ids = new Set(plan.blocks.map((block) => block.id));
  const anchor = Array.from(root.querySelectorAll<HTMLElement>("[data-block-id]"))
    .find((block) => ids.has(block.dataset.blockId ?? "") && block.getBoundingClientRect().bottom > 0);
  if (anchor?.dataset.blockId) return { id: anchor.dataset.blockId, top: anchor.getBoundingClientRect().top };
}

export function restoreStorefrontAnchor(root: ParentNode, anchor?: Anchor) {
  if (!anchor) return;
  const element = root.querySelector(`[data-block-id="${CSS.escape(anchor.id)}"]`);
  if (element) window.scrollBy({ top: element.getBoundingClientRect().top - anchor.top, behavior: "instant" });
}
