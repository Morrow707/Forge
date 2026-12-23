import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { resolveApiUrl } from "@/lib/queryClient";
import { displayAspect } from "@/lib/review-geometry";
import type { ReviewView } from "@shared/video-review";
import { cn } from "@/lib/utils";

/**
 * ONE CLIP ON SCREEN, WITH ITS DRAWING SURFACE (2026-12-22). The editor and the player both mount
 * this, so a clip flipped, turned or zoomed in one is laid out by the same code in the other.
 *
 * The frame has the SHOWN picture's shape. Inside it one layer carries zoom and pan and holds the
 * video (flipped and turned by CSS) and the canvas, which is in the shown picture's coordinates.
 * Because the canvas rides in the zoomed layer, its on-screen rectangle already includes zoom and
 * pan, so a pointer position divided into that rectangle is a point of the shown picture.
 */
export function ReviewStage({
  src,
  label,
  labelClassName,
  view,
  videoRef,
  canvasRef,
  maxHeight = "70vh",
  muted,
  className,
  style,
  canvasProps,
  onEnded,
  onWheel,
  children,
}: {
  src: string;
  label?: string;
  /** Where the label sits when the default corner is taken (the stage puts its tools there). */
  labelClassName?: string;
  view: ReviewView;
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** The frame never grows past this, so a portrait clip does not push the tools off a laptop screen. */
  maxHeight?: string;
  muted?: boolean;
  className?: string;
  style?: CSSProperties;
  canvasProps?: React.CanvasHTMLAttributes<HTMLCanvasElement>;
  onEnded?: () => void;
  /** The wheel over the clip. Attached natively and not passive, because React's own wheel
   * handler cannot stop the page scrolling under the clip while it zooms. */
  onWheel?: (e: WheelEvent) => void;
  children?: ReactNode;
}) {
  // The clip's own width over height, known once its metadata is in. 9:16 until then: most clips
  // are filmed upright on a phone.
  const [clipAspect, setClipAspect] = useState(9 / 16);
  const own = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = own.current;
    if (!v) return;
    const read = () => {
      if (v.videoWidth > 0 && v.videoHeight > 0) setClipAspect(v.videoWidth / v.videoHeight);
    };
    read();
    v.addEventListener("loadedmetadata", read);
    return () => v.removeEventListener("loadedmetadata", read);
  }, [src]);

  const wheel = useRef(onWheel);
  wheel.current = onWheel;
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const on = (e: WheelEvent) => wheel.current?.(e);
    c.addEventListener("wheel", on, { passive: false });
    return () => c.removeEventListener("wheel", on);
  }, [canvasRef]);

  const shown = displayAspect(clipAspect, view);
  const quarter = view.rotate === 90 || view.rotate === 270;
  const turn = `rotate(${view.rotate}deg) scaleX(${view.flip ? -1 : 1})`;
  const videoStyle: CSSProperties = quarter
    ? {
        position: "absolute",
        left: "50%",
        top: "50%",
        width: `${clipAspect * 100}%`,
        height: `${100 / clipAspect}%`,
        maxWidth: "none",
        transform: `translate(-50%, -50%) ${turn}`,
      }
    : { position: "absolute", inset: 0, width: "100%", height: "100%", transform: turn };

  return (
    <div
      className={cn("relative mx-auto overflow-hidden rounded-lg bg-black", className)}
      style={{ aspectRatio: String(shown), width: "100%", maxWidth: `calc(${maxHeight} * ${shown})`, ...style }}
      data-testid="review-stage"
    >
      <div
        className="absolute inset-0"
        style={{
          transform: `translate(${view.panX * 100}%, ${view.panY * 100}%) scale(${view.zoom})`,
          transformOrigin: "center",
        }}
      >
        <video
          ref={(el) => {
            own.current = el;
            (videoRef as { current: HTMLVideoElement | null }).current = el;
          }}
          src={resolveApiUrl(src)}
          // The pen's eyedropper, the skeleton reader and the export read this video's frames
          // into a canvas, which needs CORS on the native app's cross-origin uploads (signed
          // URLs, so no credential is withheld).
          crossOrigin="anonymous"
          style={videoStyle}
          playsInline
          preload="metadata"
          muted={muted}
          onEnded={onEnded}
        />
        <canvas
          ref={canvasRef as RefObject<HTMLCanvasElement>}
          {...canvasProps}
          className={cn("absolute inset-0 h-full w-full", canvasProps?.className)}
        />
      </div>
      {label && (
        <span className={cn("pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white", labelClassName)}>
          {label}
        </span>
      )}
      {children}
    </div>
  );
}

/** Sizes a canvas to its box at the screen's own sharpness (and the zoom's, to a limit) and
 * returns a context scaled so painting is done in CSS pixels. Null when the canvas has no size. */
export function stageContext(canvas: HTMLCanvasElement | null, zoom = 1) {
  if (!canvas) return null;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return null;
  const k = Math.min(3, (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) * Math.min(zoom, 2));
  const w = Math.round(width * k);
  const h = Math.round(height * k);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}
