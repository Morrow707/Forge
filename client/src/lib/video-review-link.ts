/** Which read a review link uses, and where closing it goes. The athlete's own route for an
 *  athlete; the linked-child route for a parent or guardian. The server checks both.
 *
 *  The ADDRESS decides, not the reader's role: a parent who is also a coach or trains here
 *  themselves opens the guardian link on that account, and asking the athlete's own route for
 *  them answered "not found" for a review they are entitled to watch. */
export function reviewLinkTarget(
  _role: string,
  params: { id: string; athleteId?: string },
): { fetchUrl: string; back: string } {
  if (params.athleteId) {
    return {
      fetchUrl: `/api/guardian/athletes/${params.athleteId}/video-reviews/${params.id}`,
      back: "/guardian",
    };
  }
  return { fetchUrl: `/api/athlete/video-reviews/${params.id}`, back: "/athlete/progress" };
}
