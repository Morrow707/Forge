/** Which read a review link uses, and where closing it goes. The athlete's own route for an
 *  athlete; the linked-child route for a parent or guardian. The server checks both. */
export function reviewLinkTarget(
  role: string,
  params: { id: string; athleteId?: string },
): { fetchUrl: string; back: string } {
  if (role === "guardian" && params.athleteId) {
    return {
      fetchUrl: `/api/guardian/athletes/${params.athleteId}/video-reviews/${params.id}`,
      back: "/guardian",
    };
  }
  return { fetchUrl: `/api/athlete/video-reviews/${params.id}`, back: "/athlete/progress" };
}
