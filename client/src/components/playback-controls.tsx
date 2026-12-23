import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n";
import {
  HOLD_SLOW_SPEED,
  sliderForSpeed,
  speedForSlider,
  speedLabel,
  wheelFrames,
  WHEEL_PIXELS_PER_FRAME,
} from "@/lib/video-sync";

/**
 * THE SPEED SLIDER AND THE FRAME WHEEL (2026-12-23). Scott: "Can we slow down time? Maybe an
 * easy slider to make it frame by frame or faster? Fast click to make it return to normal speed
 * but anyway to really slow it down". Speed was a dropdown of five choices.
 *
 * One pair of controls for the compare screen and the saved-review editor, so a change to one
 * is a change to both. `tone` is the only difference: the compare screen is always dark.
 */
export function SpeedControl({
  speed,
  onChange,
  tone = "light",
  disabled,
}: {
  speed: number;
  onChange: (speed: number) => void;
  tone?: "light" | "dark";
  disabled?: boolean;
}) {
  const t = useT();
  /** The speed to go back to when "Hold to slow" is let go. Null while it is not held. */
  const heldFrom = useRef<number | null>(null);
  const [holding, setHolding] = useState(false);
  // The thumb keeps its own position. Speeds are rounded to two places, so at the slow end two
  // neighbouring positions are the same speed; a thumb drawn from the speed alone would snap
  // back and the arrow keys could never pass that spot.
  const [position, setPosition] = useState(() => sliderForSpeed(speed));
  useEffect(() => {
    setPosition((p) => (speedForSlider(p) === speed ? p : sliderForSpeed(speed)));
  }, [speed]);
  const dark = tone === "dark";
  const chip = cn(
    "h-7 shrink-0 rounded-md border px-2 text-xs font-medium tabular-nums disabled:opacity-50",
    dark ? "border-white/20 text-white hover:bg-white/10" : "border-input bg-background hover:bg-accent",
  );

  function hold() {
    if (heldFrom.current != null) return;
    heldFrom.current = speed;
    setHolding(true);
    onChange(HOLD_SLOW_SPEED);
  }
  function release() {
    if (heldFrom.current == null) return;
    const back = heldFrom.current;
    heldFrom.current = null;
    setHolding(false);
    onChange(back);
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5" data-testid="speed-control">
      <span className={cn("w-11 shrink-0 text-right text-xs tabular-nums", dark ? "text-white" : "text-foreground")} data-testid="speed-now">
        {speedLabel(speed)}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={position}
        disabled={disabled}
        onChange={(e) => {
          const next = Number(e.target.value);
          setPosition(next);
          onChange(speedForSlider(next));
        }}
        className="h-1.5 w-28 min-w-0 flex-1 accent-primary sm:w-40"
        aria-label={t("Playback speed")}
        aria-valuetext={speedLabel(speed)}
        data-testid="speed-slider"
      />
      {/* Back to normal in one tap, wherever the slider is. */}
      <button
        type="button"
        className={cn(chip, speed === 1 && "border-primary text-primary")}
        disabled={disabled}
        onClick={() => onChange(1)}
        aria-label={t("Normal speed")}
        data-testid="speed-normal"
      >
        1x
      </button>
      {/* Slow only while it is held, then back to where the slider was. */}
      <button
        type="button"
        className={cn(chip, "touch-none select-none", holding && "border-primary bg-primary/20")}
        disabled={disabled}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          hold();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") hold();
        }}
        onKeyUp={release}
        onBlur={release}
        data-testid="speed-hold"
      >
        {t("Hold to slow")}
      </button>
    </div>
  );
}

const TICKS = 25;

/**
 * Drag it and the clip moves one frame for every notch, forward to the right. The arrow keys
 * do the same. It never plays anything: the caller pauses and seeks.
 */
export function FrameWheel({
  onFrames,
  tone = "light",
  disabled,
  label,
}: {
  onFrames: (frames: number) => void;
  tone?: "light" | "dark";
  disabled?: boolean;
  label?: string;
}) {
  const t = useT();
  const drag = useRef<{ x: number; carried: number } | null>(null);
  /** Only how far the notches are drawn shifted, so the wheel is seen to turn. */
  const [offset, setOffset] = useState(0);
  const dark = tone === "dark";

  function move(clientX: number) {
    const d = drag.current;
    if (!d) return;
    const moved = clientX - d.x;
    d.x = clientX;
    const step = wheelFrames(d.carried, moved);
    d.carried = step.carriedPx;
    setOffset((o) => (o + moved) % WHEEL_PIXELS_PER_FRAME);
    if (step.frames !== 0) onFrames(step.frames);
  }

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label ?? t("Frame by frame: drag, or use the arrow keys")}
      aria-valuenow={0}
      aria-valuetext={t("Drag to move frame by frame")}
      aria-disabled={disabled}
      data-testid="frame-wheel"
      className={cn(
        // Wide enough to drag with a thumb: beside the speed slider on a phone it takes the next
        // line whole (it was squeezed to a sliver there).
        "relative h-9 min-w-[12rem] flex-1 cursor-ew-resize touch-none select-none overflow-hidden rounded-md border",
        dark ? "border-white/20 bg-white/5" : "border-input bg-muted/50",
        disabled && "pointer-events-none opacity-50",
      )}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, carried: 0 };
      }}
      onPointerMove={(e) => move(e.clientX)}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onFrames(e.shiftKey ? 10 : 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onFrames(e.shiftKey ? -10 : -1);
        }
      }}
    >
      <div className="pointer-events-none absolute inset-0 flex items-center" style={{ transform: `translateX(${offset}px)` }} aria-hidden>
        {Array.from({ length: TICKS * 4 }, (_, i) => (
          <span
            key={i}
            className={cn("shrink-0", dark ? "bg-white/40" : "bg-foreground/40")}
            style={{ width: 1, height: i % 5 === 0 ? 16 : 8, marginRight: WHEEL_PIXELS_PER_FRAME - 1, marginLeft: i === 0 ? -WHEEL_PIXELS_PER_FRAME * TICKS : 0 }}
          />
        ))}
      </div>
      <span className={cn("pointer-events-none absolute inset-x-0 bottom-0 text-center text-[9px] leading-3", dark ? "text-white/60" : "text-muted-foreground")}>
        {t("frame by frame")}
      </span>
    </div>
  );
}
