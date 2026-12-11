import { useEffect, useRef } from "react";
import { centeredScrollLeft } from "@/lib/centeredScroll";

type Tab<Id extends string> = { readonly id: Id; readonly no: string; readonly label: string };

/** 後台分頁列：細畫面要橫向捲，轉分頁時自動將揀咗嗰個帶返入畫面中間 */
export default function TabNav<Id extends string>({ tabs, active, onSelect }: { tabs: readonly Tab<Id>[]; active: Id; onSelect: (id: Id) => void }) {
  const barRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    const item = activeRef.current;
    if (!bar || !item) return;
    const itemLeft = item.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bar.scrollTo({
      left: centeredScrollLeft({ itemLeft, itemWidth: item.offsetWidth, viewWidth: bar.clientWidth, contentWidth: bar.scrollWidth }),
      behavior: calm ? "auto" : "smooth",
    });
  }, [active]);

  return (
    <nav className="border-b border-ink/15" aria-label="後台分頁">
      <div ref={barRef} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-5">
        {tabs.map((t) => {
          const isActive = t.id === active;
          return (
            <button
              key={t.id}
              ref={isActive ? activeRef : undefined}
              onClick={() => onSelect(t.id)}
              aria-current={isActive ? "page" : undefined}
              className={`flex shrink-0 items-baseline gap-2 border-b-2 px-4 py-4 text-[13.5px] transition-colors ${
                isActive ? "border-ink font-semibold" : "border-transparent text-ink/65 hover:text-ink"
              }`}
            >
              <span className="font-mono text-[10px] text-ochre-ink">{t.no}</span>
              {t.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
