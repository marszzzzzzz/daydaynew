type ScrollGeometry = { itemLeft: number; itemWidth: number; viewWidth: number; contentWidth: number };

/** 橫向分頁列要捲去邊，先可以令揀咗嗰個分頁企喺中間（頭尾唔會捲過界） */
export function centeredScrollLeft({ itemLeft, itemWidth, viewWidth, contentWidth }: ScrollGeometry): number {
  const maxScroll = Math.max(0, contentWidth - viewWidth);
  const centered = itemLeft - (viewWidth - itemWidth) / 2;
  return Math.min(maxScroll, Math.max(0, centered));
}
