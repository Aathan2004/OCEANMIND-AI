import { globalStationsServerFn, type GlobalStation } from "@/lib/noaa-global-server";

/** One shared request per page view for the NOAA station list (globe + map + counts). */
let pending: Promise<GlobalStation[] | null> | null = null;

export function getStationsOnce(): Promise<GlobalStation[] | null> {
  if (!pending) {
    pending = globalStationsServerFn()
      .then((l) => {
        const list = l as GlobalStation[];
        if (!list.length) pending = null;
        return list.length ? list : null;
      })
      .catch(() => {
        pending = null;
        return null;
      });
  }
  return pending;
}
