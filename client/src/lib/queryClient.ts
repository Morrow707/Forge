import { QueryCache, QueryClient, QueryFunction, type Query } from "@tanstack/react-query";
import { PUBLIC_ORIGIN } from "@shared/public-origin";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { Capacitor } from "@capacitor/core";
import { getDeviceId } from "@/lib/device-id";

// The web deployment serves the frontend and backend from the same origin,
// so a relative "/api/..." path resolves correctly there on its own. A
// native build has no such origin: the WKWebView/WebView loads the bundled
// app shell from capacitor://localhost (iOS) or https://localhost
// (Android), never the real server, so the exact same relative path
// silently resolves against that local origin instead -- fetch still
// "succeeds" against Capacitor's own scheme handler, just against the
// wrong thing, and the caller ends up trying to JSON-parse whatever that
// handler returned. This was the actual cause of every "The string did not
// match the expected pattern." failure on native, not anything
// form/validation-related -- see login.tsx's noValidate comment, which
// was chasing the wrong theory before this was found.
const NATIVE_API_BASE_URL = PUBLIC_ORIGIN;

/** Resolves a same-origin-relative path ("/api/...", "/uploads/...") to an
 * absolute URL on native platforms; passes web/already-absolute URLs
 * through untouched. Every fetch()/sendBeacon() call against this app's own
 * backend -- not just the ones routed through apiRequest/getQueryFn below --
 * needs to go through this, including the keepalive tab-close saves in
 * workout.tsx/class-builder.tsx and share-file.ts's export fetch. */
export function resolveApiUrl(url: string): string {
  if (!Capacitor.isNativePlatform()) return url;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  // A clip the phone just recorded is a blob: (or data:) URL on the device itself; it has no
  // "//" after its scheme, so the line above would not catch it and it would be sent to the API.
  if (/^(blob|data):/i.test(url)) return url;
  return `${NATIVE_API_BASE_URL}${url}`;
}

// Fallback auth for native: iOS's WKWebView drops the cross-origin session
// cookie (Apple ITP treats the real backend as third-party relative to
// capacitor://localhost), so login/signup also hand back a signed bearer
// token (see server/auth.ts) that's replayed as an Authorization header on
// every subsequent native request instead. No-op on web, which never gets a
// token in the first place and keeps using the cookie exactly as before.
const NATIVE_TOKEN_KEY = "forge-native-token";

export function getNativeToken(): string | null {
  if (!Capacitor.isNativePlatform()) return null;
  return window.localStorage.getItem(NATIVE_TOKEN_KEY);
}

export function setNativeToken(token: string | null | undefined): void {
  if (!Capacitor.isNativePlatform()) return;
  if (token) window.localStorage.setItem(NATIVE_TOKEN_KEY, token);
  else window.localStorage.removeItem(NATIVE_TOKEN_KEY);
}

export function authHeaders(): Record<string, string> {
  const token = getNativeToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    // Which device this is, for new-device approval -- see lib/device-id.ts.
    // On every request, not only login: logout uses it to forget this
    // device, and the trusted-devices list uses it to mark "this one".
    "X-Forge-Device-Id": getDeviceId(),
    // Tells the server this request came from inside the native app.
    //
    // Apple requires digital purchases made in the app to go through
    // StoreKit, not an outside payment page, so the Stripe checkout routes
    // refuse a request carrying this header (see requireWebCheckout). The
    // client refuses to render those entry points on native for the same
    // reason -- this header is the server-side half, so a native build can
    // never reach web checkout even if a screen were linked by mistake.
    ...(Capacitor.isNativePlatform() ? { "X-Forge-Platform": Capacitor.getPlatform() } : {}),
    // The page this request was made from, so the usage report can count what was saved or changed
    // on which page. The server matches it to the page's pattern and stores only that (never the
    // path, which can carry an id) -- see server/feature-usage.ts.
    ...(typeof window !== "undefined" ? { "X-Forge-Page": window.location.pathname } : {}),
  };
}

export class ApiError extends Error {
  status: number;
  /** The machine-readable `code` some routes send alongside `message`.
   *
   * Kept because status alone is not enough to decide whether a failure is
   * worth retrying: the guardian gate refuses every athlete route with a 403
   * that stops applying the moment a parent finishes signing up, which is the
   * opposite of what a 403 usually means. See isPermanentUploadRejection. */
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    let message = res.statusText;
    let code: string | undefined;
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
      if (typeof data?.code === "string") code = data.code;
    } catch {
      // ignore body parse failure
    }
    throw new ApiError(res.status, message, code);
  }
}

/** A fetch() that never reached the server at all.
 *
 * fetch() rejects with a bare TypeError for every transport-level failure --
 * WebKit's wording is "Load failed", Chrome's is "Failed to fetch" -- and
 * neither says anything an athlete can act on. It reached a user as
 * "Request failed (POST /api/account/biometric-release): TypeError: Load
 * failed" on the one dialog standing between them and tracking a set.
 *
 * DELIBERATELY NOT AN ApiError, AND THAT IS THE WHOLE POINT OF THIS CLASS.
 *
 * It was one, briefly, carrying status 0 on the reasoning that 0 reads as
 * "no HTTP response" and every status check would fall through harmlessly.
 * They did not. The workout autosave classifies a failure as permanent with
 * `err instanceof ApiError && err.status !== 401 && err.status < 500` -- and
 * 0 satisfies both halves. So every save that failed because the phone
 * briefly could not reach the server was classified as a payload the server
 * would keep refusing, thrown instead of queued, and never retried. The
 * offline rescue that exists precisely for this case could not run, and a
 * logged set was gone.
 *
 * A transport failure is the most retryable thing there is: the server never
 * saw the request. It must not be able to impersonate a rejection, and the
 * cheapest way to guarantee that is for it not to be an ApiError at all --
 * every `instanceof ApiError` branch in the app then behaves exactly as it
 * did before this function existed.
 *
 * The technical detail is kept, after the sentence rather than instead of
 * it. There is no console to check on an iPhone-only device (the same reason
 * alertOnFirstQueryFailure below exists), so the only place a diagnostic can
 * go is the screen.
 */
export class NetworkError extends Error {
  readonly code = "network_unreachable";
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

function transportError(method: string, url: string, err: unknown): NetworkError {
  const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return new NetworkError(
    `Can't reach Forge right now, check your connection and try again. (${method} ${url}: ${detail})`,
  );
}

export async function apiRequest(
  method: string,
  url: string,
  body?: unknown,
): Promise<Response> {
  // FormData (file uploads) must go through untouched -- JSON.stringify-ing
  // it just serializes an empty object, and the browser needs to set its
  // own multipart Content-Type (with boundary) rather than the JSON one.
  const isFormData = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(resolveApiUrl(url), {
      method,
      headers: {
        ...(body && !isFormData ? { "Content-Type": "application/json" } : {}),
        ...authHeaders(),
      },
      body: isFormData ? (body as FormData) : body ? JSON.stringify(body) : undefined,
      credentials: "include",
    });
  } catch (err) {
    throw transportError(method, url, err);
  }
  await throwIfResNotOk(res);
  return res;
}

/** Like apiRequest for a FormData POST, but reports upload progress via
 * onProgress(fraction) -- fetch() has no way to observe request-body
 * upload progress (streaming request bodies still isn't reliably
 * supported across target browsers/WebKit), only XMLHttpRequest's
 * upload.onprogress does, so this is a separate path rather than a
 * fetch()-based trick. Used by upload flows whose payload (a video clip)
 * is large enough on a slow connection that a bare "Saving..." with no
 * percentage reads as hung. */
export function uploadWithProgress(
  url: string,
  formData: FormData,
  onProgress?: (fraction: number) => void,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", resolveApiUrl(url));
    xhr.withCredentials = true;
    const token = getNativeToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    // NEVER REPORT 1 FROM upload.onprogress. It counts bytes handed to the network stack, so
    // it reaches loaded === total the moment the request body is flushed -- with the server
    // yet to receive the tail, write the clip to STORAGE_PATH, insert the row and answer.
    // On a 60MB take that gap is real: reported on-device 2026-09-22 as "it took 20 seconds
    // after the saving finished, 100% shown, before it actually uploaded the video". A bar
    // sitting at 100% for twenty seconds reads as hung, which is worse than no bar -- the
    // athlete has no way to tell it apart from a save that died. 1 comes from the RESPONSE
    // below and nowhere else, so the bar is full only when the server has the video.
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.min(e.loaded / e.total, 0.99));
    };
    xhr.onload = () => {
      let data: any = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        // Matches throwIfResNotOk's own "ignore body parse failure" --
        // an empty/non-JSON body on a non-2xx response just falls back
        // to statusText below.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve(data);
      } else {
        reject(new ApiError(xhr.status, data?.message || xhr.statusText || "Upload failed"));
      }
    };
    // Same class of failure as apiRequest's own catch, reported the same way.
    xhr.onerror = () => reject(transportError("POST", url, new Error("network error")));
    xhr.send(formData);
  });
}

// Shorthand for the "GET a URL, parse JSON" queryFn every manually-keyed
// query in the app was copy-pasting inline -- use this instead of writing
// out `async () => { const res = await apiRequest("GET", url); return
// res.json(); }` again. Not needed for queries that just pass a bare
// queryKey with no explicit queryFn; those already go through getQueryFn.
export async function getJson(url: string) {
  const res = await apiRequest("GET", url);
  return res.json();
}

export const getQueryFn: <T>(options?: {
  on401?: "returnNull";
}) => QueryFunction<T> =
  (options = {}) =>
  async ({ queryKey }) => {
    const url = queryKey.join("/") as string;
    let res: Response;
    try {
      res = await fetch(resolveApiUrl(url), { credentials: "include", headers: authHeaders() });
    } catch (err) {
      throw transportError("GET", url, err);
    }

    if (options.on401 === "returnNull" && res.status === 401) {
      return null as any;
    }

    await throwIfResNotOk(res);
    return res.json();
  };

// Only useAuth's own "/api/auth/me" check wants a 401 treated as the valid,
// expected answer "no one is logged in" -- every other query in the app is
// already gated behind ProtectedRoute and expects to be authenticated, so a
// 401 there means something's genuinely wrong (session expired, or a
// request raced ahead of a fresh login) and should surface as a query error
// like any other failure, not silently resolve to null. Returning null from
// the default queryFn broke that: callers destructuring `data: x = []` only
// get the default for `undefined`, not `null`, so a raced 401 crashed
// downstream code that assumed an array.
// Safety net for native specifically: if a query still fails after the
// token-auth fix above, data ?? [] fallbacks throughout the app render that
// identically to genuinely empty data -- there's no console to check on an
// iPhone-only device, so surface the FIRST such failure directly rather than
// let it hide silently again. Fires at most once per app launch, and skips
// auth/me's own 401 (the normal, expected "not logged in yet" case).
let hasAlertedQueryFailure = false;
function alertOnFirstQueryFailure(error: unknown, queryKey: readonly unknown[]) {
  if (!Capacitor.isNativePlatform() || hasAlertedQueryFailure) return;
  if (queryKey[0] === "/api/auth/me") return;
  hasAlertedQueryFailure = true;
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  window.alert(`Data request failed\n${JSON.stringify(queryKey)}\n${detail}`);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => alertOnFirstQueryFailure(error, query.queryKey),
  }),
  defaultOptions: {
    queries: {
      queryFn: getQueryFn(),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});

// Native-app twin of the day-cache/pending-log persistence offline-queue.ts
// already does for the workout page specifically -- this covers everything
// else React Query fetches (calendar, programs, exercise bank, roster, class
// content...) so reopening the app offline, or on a slow connection, paints
// the last-known screen immediately instead of a loading spinner or blank
// state, with a real fetch still kicked off underneath per each query's own
// staleTime. localStorage (not IndexedDB) is enough here: query results are
// JSON metadata, not the media itself, so the volume is small.
export const persister = createSyncStoragePersister({
  // Guarded because this module is also loaded by the build-time prerender of the public pages
  // (client/src/entry-prerender.tsx), where there is no window; the persister then persists
  // nothing, which is what a render with no browser should do.
  storage: typeof window === "undefined" ? undefined : window.localStorage,
  key: "forge-query-cache", // QUERY_CACHE_STORAGE_KEY
});

/** The workout screen's day read: `[<api base>/day, assignmentId, programDayId, date]`. */
export function isWorkoutDayQuery(queryKey: readonly unknown[]): boolean {
  const head = queryKey[0];
  return typeof head === "string" && head.endsWith("/day");
}

/** The key the saved query cache lives under; offline-queue.ts clears it when a set needs the room. */
export const QUERY_CACHE_STORAGE_KEY = "forge-query-cache";

export const persistOptions = {
  persister,
  // Beyond this, cached data is more likely to actively mislead (a
  // schedule/roster/program from yesterday shown as if current) than help --
  // better to fall back to a loading state and fetch fresh.
  maxAge: 24 * 60 * 60 * 1000,
  // Bump this string on any change to what a cached query's data actually
  // looks like -- restoring an old shape into new code is a worse bug than
  // just refetching, and this is the one signal that forces that instead of
  // silently trying to use it.
  buster: "v1",
  dehydrateOptions: {
    // "/api/auth/me" never gets written to localStorage in the first
    // place -- the flush this persister does on every query update is
    // throttled (~1s), so a hard reload/cold launch landing inside that
    // window restored whatever snapshot was last flushed, which could
    // still be the pre-login "not authenticated" one even though the
    // login that just succeeded is a moment old. useIsRestoring() (see
    // use-auth.tsx) only guards the restore itself, not whether the
    // thing being restored is stale, so within staleTime that wrong
    // snapshot read as confirmed-logged-out and bounced a genuinely
    // logged-in user to /login. Excluding this one query keeps every
    // reload/cold-launch asking the server fresh -- one cheap GET, and
    // the one query in the app where "instant paint from a maybe-stale
    // cache" is worse than the loading spinner it would otherwise skip.
    //
    // THE WORKOUT DAY IS NOT SAVED HERE EITHER (2026-12-22). A day's read carries every set's
    // camera record, 80 to 200KB a take, and offline-queue.ts already keeps its own copy of the day
    // (saveDayCache) for the workout screen to draw offline. Saving it here too put a second copy
    // of a 20-take day in a store that holds about 5MB in all, and when that store is full a set
    // that has to wait for the network cannot even park its pointer: Scott's phone showed "Ran
    // out of offline storage" in the middle of a filming session. See isWorkoutDayQuery.
    shouldDehydrateQuery: (query: Query) =>
      query.queryKey[0] !== "/api/auth/me" && !isWorkoutDayQuery(query.queryKey) && query.state.status === "success",
  },
};
