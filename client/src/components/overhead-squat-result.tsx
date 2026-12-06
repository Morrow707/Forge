import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import {
  SCREEN_CHECK_STATUS_LABEL,
  type OverheadSquatAssessment,
  type ScreenCheckStatus,
} from "@/lib/movement-screen-vision";
import { FILMING_VIEW_LABEL } from "@/lib/movement-screen-feet";
import { useT } from "@/i18n";

// A grade of 2 or 3 is a pass with or without one compensation; 1 is drawn as a warning.
const PASSING_GRADE = 2;

const STATUS_CLASS: Record<ScreenCheckStatus, string> = {
  fine: "text-emerald-500",
  faulty: "text-red-500",
  not_visible: "opacity-60",
  not_read: "opacity-60",
};

/** The suggested grade, the angle the take was filmed from (stated as a fact), and every check
 * marked seen and fine, seen and flagged, not visible from this angle, or not seen. Shared by the
 * phone's camera and the browser's so both say the same thing. */
export function OverheadSquatResult({
  result,
  readingFeet,
  feetUnread,
  muted,
}: {
  result: OverheadSquatAssessment;
  readingFeet?: boolean;
  feetUnread?: boolean;
  /** The class for secondary text: white on the phone's dark overlay, muted in a dialog. */
  muted: string;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{t("Suggested grade")}</p>
        <Badge variant={result.suggestedGrade >= PASSING_GRADE ? "default" : "destructive"} className="text-base">
          {result.suggestedGrade}/3
        </Badge>
      </div>
      <p className={`text-xs ${muted}`}>{t(FILMING_VIEW_LABEL[result.view])}</p>
      {result.faults.length > 0 ? (
        <ul className={`space-y-1 text-xs ${muted}`}>
          {result.faults.map((f) => (
            <li key={f.code}>{`• ${t(f.label)}`}</li>
          ))}
        </ul>
      ) : (
        <p className={`text-xs ${muted}`}>{t("No compensations detected.")}</p>
      )}
      <ul className="space-y-0.5 text-xs" data-testid="overhead-squat-checks">
        {result.checks.map((c) => (
          <li key={c.code} className="flex justify-between gap-3">
            <span className={muted}>{t(c.label)}</span>
            <span className={STATUS_CLASS[c.status]}>{t(SCREEN_CHECK_STATUS_LABEL[c.status])}</span>
          </li>
        ))}
      </ul>
      {readingFeet && (
        <p className={`flex items-center gap-1 text-xs ${muted}`}>
          <Loader2 className="h-3 w-3 animate-spin" /> {t("Reading the feet...")}
        </p>
      )}
      {feetUnread && <p className={`text-xs ${muted}`}>{t("The feet could not be read on this take.")}</p>}
    </div>
  );
}
