import { useEffect, useState } from "react";

/** Whether to draw the "[ADD PROOF]" boxes for empty proof slots (shared/site-proof.ts).
 *
 * Off on the live site unless the address carries ?proof, and always on in development. Decided
 * after mount, never during the build-time render, so the prerendered HTML a crawler reads never
 * holds a placeholder. */
export function useShowProofPlaceholders(): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(import.meta.env.DEV || new URLSearchParams(window.location.search).has("proof"));
  }, []);
  return show;
}
