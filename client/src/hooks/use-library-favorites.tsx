/**
 * HEARTS ON THE REST OF THE LIBRARY (2026-12-28).
 *
 * Scott: "do the favorites tab for everything, all exercises skills and their programs,
 * everything should have it in that area". Programs and skill programs carry their own copy of
 * this; the Exercise Bank, the Skill Bank and both Classes pages share this one, so the heart,
 * the All / Favorites switch and the favorites-first order are the same thing on each.
 *
 * A heart is the signed-in person's own. The hearts are asked from the server on every open (the
 * device keeps old answers, which would draw a new heart empty after a reload), and the ORDER
 * follows the hearts as they stood when the list opened, so a card does not jump away under the
 * finger that tapped it.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiRequest, type ApiError } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n";

export type LibraryFavoriteKind = "exercise" | "skill-exercise" | "class";

/** The list each kind's rows also ride on (a coach's picker reads `isFavorite` off it), marked
 * stale after a change without being fetched again on every tap. */
const LIST_SUFFIX: Record<LibraryFavoriteKind, string | null> = {
  exercise: "/exercises",
  "skill-exercise": "/skill-exercises",
  class: null,
};

export function useLibraryFavorites(kind: LibraryFavoriteKind) {
  const t = useT();
  const qc = useQueryClient();
  const key = useMemo(() => [`/api/${kind}-favorites`], [kind]);
  const { data, isError, isFetchedAfterMount } = useQuery<{ ids: number[] }>({
    queryKey: key,
    refetchOnMount: "always",
  });
  const favoriteIds = useMemo(() => new Set(data?.ids ?? []), [data]);
  const [atOpen, setAtOpen] = useState<ReadonlySet<number> | null>(null);
  useEffect(() => {
    if (data && isFetchedAfterMount && atOpen === null) setAtOpen(new Set(data.ids));
  }, [data, isFetchedAfterMount, atOpen]);

  const mutation = useMutation({
    mutationFn: async (vars: { id: number; favorite: boolean }) => {
      const res = await apiRequest("PUT", `/api/${kind}-favorites/${vars.id}`, { favorite: vars.favorite });
      return (await res.json()) as { ids: number[] };
    },
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<{ ids: number[] }>(key);
      const ids = new Set(before?.ids ?? []);
      if (vars.favorite) ids.add(vars.id);
      else ids.delete(vars.id);
      qc.setQueryData(key, { ids: Array.from(ids) });
      return { before };
    },
    onError: (err: ApiError, _vars, context) => {
      qc.setQueryData(key, context?.before);
      toast.error(err.message ? t(err.message) : t("Could not change that favorite"));
    },
    onSuccess: (fresh) => {
      qc.setQueryData(key, fresh);
      const suffix = LIST_SUFFIX[kind];
      if (suffix) {
        void qc.invalidateQueries({
          predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].endsWith(suffix),
          refetchType: "none",
        });
      }
    },
  });

  return {
    favoriteIds,
    /** The hearts to ORDER by: as they stood when the list opened. */
    orderBy: atOpen ?? favoriteIds,
    failed: isError,
    toggle: (id: number) => mutation.mutate({ id, favorite: !favoriteIds.has(id) }),
  };
}

/** The heart on one card. It never opens the card it sits on. */
export function FavoriteHeart({
  name,
  on,
  onToggle,
  testId,
  className,
}: {
  name: string;
  on: boolean;
  onToggle: () => void;
  testId: string;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? t("Remove {name} from favorites", { name }) : t("Add {name} to favorites", { name })}
      data-testid={testId}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className={cn("shrink-0 rounded p-1 hover:bg-surface-elevated", className)}
    >
      <Heart className={cn("h-4 w-4", on ? "fill-primary text-primary" : "text-muted-foreground")} />
    </button>
  );
}

/** All / Favorites (n). */
export function FavoritesSwitch({
  favoritesOnly,
  onChange,
  count,
  label,
  testIdPrefix,
}: {
  favoritesOnly: boolean;
  onChange: (favoritesOnly: boolean) => void;
  count: number;
  /** What the group is for, already translated ("Which exercises to show"). */
  label: string;
  testIdPrefix: string;
}) {
  const t = useT();
  return (
    <div className="flex gap-2" role="group" aria-label={label}>
      <Button
        size="sm"
        variant={favoritesOnly ? "outline" : "secondary"}
        aria-pressed={!favoritesOnly}
        onClick={() => onChange(false)}
        data-testid={`${testIdPrefix}-all`}
      >
        {t("All")}
      </Button>
      <Button
        size="sm"
        variant={favoritesOnly ? "secondary" : "outline"}
        aria-pressed={favoritesOnly}
        onClick={() => onChange(true)}
        data-testid={`${testIdPrefix}-favorites`}
      >
        <Heart className={cn("h-3.5 w-3.5", favoritesOnly && "fill-current")} />
        {t("Favorites ({count})", { count })}
      </Button>
    </div>
  );
}
