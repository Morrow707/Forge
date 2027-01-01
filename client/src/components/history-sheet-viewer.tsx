/* eslint-disable ts-patterns/no-magic-numbers -- JSX in this repo's own style */
/**
 * The sheet beside the numbers (2026-12-31): while a coach looks over what an import read, the
 * photos they uploaded stay on screen, so a weight is checked against the sheet without leaving
 * the list. Pictures only; a spreadsheet or PDF is named and not drawn. The pictures shown here
 * are the ones still held by this screen, before anything is saved.
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

export type SheetToShow = { name: string; blob: Blob };

export function HistorySheetViewer({ sheets, className = "" }: { sheets: SheetToShow[]; className?: string }) {
  const t = useT();
  const [at, setAt] = useState(0);
  const [large, setLarge] = useState(false);
  // On a phone the sheet is pinned above the list; it can be put away to see more of the list.
  const [hidden, setHidden] = useState(false);
  const pictures = useMemo(() => sheets.filter((s) => s.blob.type.startsWith("image/")), [sheets]);
  // One address per picture for as long as this screen holds it, released when it goes.
  const urls = useMemo(() => pictures.map((p) => URL.createObjectURL(p.blob)), [pictures]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  if (pictures.length === 0) return null;
  const shown = Math.min(at, pictures.length - 1);
  const step = (by: number) => setAt((shown + by + pictures.length) % pictures.length);
  const label = t("Sheet {n} of {total}", { n: shown + 1, total: pictures.length });

  const pager = pictures.length > 1 && (
    <div className="flex items-center gap-1">
      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Previous sheet")} onClick={() => step(-1)}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Next sheet")} onClick={() => step(1)}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <div className={`rounded-md border border-border bg-background p-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <div className="flex items-center gap-1">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs md:hidden" onClick={() => setHidden((v) => !v)}>
            {hidden ? t("Show the sheet") : t("Hide the sheet")}
          </Button>
          {pager}
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Make the sheet larger")} onClick={() => setLarge(true)}>
            <Maximize2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <button type="button" className={`mt-1 w-full ${hidden ? "hidden md:block" : "block"}`} aria-label={t("Make the sheet larger")} onClick={() => setLarge(true)}>
        <img src={urls[shown]} alt={label} className="mx-auto max-h-44 w-auto rounded object-contain md:max-h-[70dvh]" />
      </button>
      {large && createPortal(
        <div className="pointer-events-auto fixed inset-0 z-[300] flex flex-col bg-black" role="dialog" aria-label={label}>
          <div className="flex items-center justify-between gap-2 p-2 text-white">
            <p className="text-sm">{label}</p>
            <div className="flex items-center gap-1">
              {pager}
              <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-white" aria-label={t("Close the sheet")} onClick={() => setLarge(false)}>
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <img src={urls[shown]} alt={label} className="mx-auto w-full max-w-none object-contain" />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
