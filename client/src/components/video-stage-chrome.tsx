import type { ReactNode } from "react";
import { Eye, EyeOff, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n";

/**
 * THE STAGE: THE PICTURE FILLS THE SCREEN AND EVERY TOOL IS LAID OVER IT (Scott, 2026-12-23:
 * "one video have it be full screen with tools overlaid and then when there's two videos have
 * them be side by side with tools overlaid"). The saved-review editor and the saved-review
 * player both draw through these pieces when `useStageLayout()` says so, which is why they are
 * one file: a control that sat in a different corner on each screen would have to be learned twice.
 *
 * Three bands sit over the picture, and nothing sits beside or under it:
 *   - the top band: whatever the screen puts there (the editor's tool strip), then the two
 *     buttons that are always on screen, hide/show the tools and close;
 *   - the middle, where the Tools panel opens and scrolls inside itself;
 *   - the bottom bar, with the controls used constantly.
 * The bands keep inside the phone's safe area. The picture does not: it runs edge to edge.
 */

/** The dialog itself: the whole screen, black, with no padding, border or scroll of its own.
 * `top-0` and `max-h-none` are also what tell the dialog not to centre itself in the safe area. */
export const STAGE_DIALOG_CLASS =
  "left-0 top-0 block h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 bg-black p-0 text-white shadow-none backdrop-blur-none";

/** A round-cornered icon button drawn on the picture. */
export const STAGE_ICON_BUTTON =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white hover:bg-white/15 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

const GLASS = "bg-black/60 backdrop-blur";

export function VideoStageChrome({
  hidden,
  onHiddenChange,
  onClose,
  top,
  notice,
  panel,
  panelOpen,
  onPanelOpenChange,
  bar,
}: {
  /** Every overlay is put away so the whole picture can be seen. */
  hidden: boolean;
  onHiddenChange: (hidden: boolean) => void;
  onClose: () => void;
  /** The left of the top band (the editor's tool strip). */
  top?: ReactNode;
  /** A short line the reader should see without opening anything (a skeleton being read). */
  notice?: ReactNode;
  /** The rest of the tools. */
  panel?: ReactNode;
  panelOpen: boolean;
  onPanelOpenChange: (open: boolean) => void;
  /** The controls used constantly: transport, scrub, time, speed. */
  bar: ReactNode;
}) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col" data-testid="stage-chrome">
      <div
        className="flex items-start gap-2 pb-0 pt-[max(0.375rem,env(safe-area-inset-top))] pl-[max(0.375rem,env(safe-area-inset-left))] pr-[max(0.375rem,env(safe-area-inset-right))]"
      >
        <div className="min-w-0 flex-1">{!hidden && top}</div>
        <div className={cn("pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-lg p-0.5", GLASS)}>
          <button
            type="button"
            className={STAGE_ICON_BUTTON}
            onClick={() => onHiddenChange(!hidden)}
            aria-pressed={hidden}
            aria-label={hidden ? t("Show the tools") : t("Hide the tools")}
            title={hidden ? t("Show the tools") : t("Hide the tools")}
            data-testid="stage-hide-tools"
          >
            {hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
          <button type="button" className={STAGE_ICON_BUTTON} onClick={onClose} aria-label={t("Close")} title={t("Close")} data-testid="stage-close">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {!hidden && notice && (
          <div className={cn("absolute left-1/2 top-1 max-w-[70%] -translate-x-1/2 rounded-md px-2 py-1 text-white [&_p]:text-white", GLASS)} data-testid="stage-notice">
            {notice}
          </div>
        )}
        {!hidden && panel && panelOpen && (
          <div
            className="pointer-events-auto absolute bottom-1 top-1 flex w-[min(21rem,48vw)] flex-col justify-start right-[max(0.375rem,env(safe-area-inset-right))]"
          >
            <div
              className="flex max-h-[min(100%,70dvh)] flex-col overflow-hidden rounded-lg border border-border bg-background/85 text-foreground shadow-xl backdrop-blur-md"
              data-testid="stage-tools-panel"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5">
                <span className="text-sm font-medium">{t("Tools")}</span>
                <button
                  type="button"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-accent"
                  onClick={() => onPanelOpenChange(false)}
                  aria-label={t("Close the tools")}
                  data-testid="stage-tools-close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3" data-testid="stage-tools-scroll">
                {panel}
              </div>
            </div>
          </div>
        )}
      </div>

      {!hidden && (
        <div
          className={cn(
            "pointer-events-auto pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]",
            GLASS,
          )}
          data-testid="stage-bar"
        >
          {bar}
        </div>
      )}
    </div>
  );
}

/** The button in the bottom bar that opens and closes the rest of the tools. */
export function StageToolsButton({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/25 px-2.5 text-xs font-medium text-white hover:bg-white/15",
        open && "border-primary bg-primary/25",
      )}
      onClick={() => onOpenChange(!open)}
      aria-pressed={open}
      aria-expanded={open}
      data-testid="stage-tools-button"
    >
      <SlidersHorizontal className="h-4 w-4" />
      {t("Tools")}
    </button>
  );
}

/** One clip's cell on the stage: the frame is centred in it and never runs past it. */
export function StageCell({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-0 min-w-0 items-center justify-center overflow-hidden">{children}</div>;
}
