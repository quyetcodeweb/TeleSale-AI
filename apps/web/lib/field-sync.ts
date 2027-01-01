import { useCallback, useEffect, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { liveQuery } from "dexie";
import { ApiFailure } from "./api";
import {
  db,
  openField,
  sync,
  lockField,
  snapshot,
  type Snapshot,
} from "./field";
export function useSnapshot() {
  const [state, update] = useState<Snapshot>();
  const [error, fail] = useState(false);
  useEffect(() => {
    const sub = liveQuery(snapshot).subscribe({
      next: update,
      error: () => fail(true),
    });
    return () => sub.unsubscribe();
  }, []);
  return { state, error };
}
export function useFieldSync(allowSync: boolean) {
  const client = useQueryClient();
  const [status, set] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const run = useCallback(async () => {
    if (!navigator.onLine) return;
    set("Đang đồng bộ…");
    try {
      await sync();
      await client.invalidateQueries({ queryKey: ["dashboard"] });
      set("Đã kiểm tra đồng bộ");
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        await lockField().catch(() => {});
        client.setQueryData(["session"], null);
      } else set("Chưa đồng bộ được. Bản chờ vẫn ở máy.");
      throw e;
    }
  }, [client]);
  useEffect(() => {
    if (!allowSync) return;
    let active = true,
      enabled = false,
      tries = 0,
      waitUntil = 0;
    function refresh() {
      if (
        !enabled ||
        !active ||
        !navigator.onLine ||
        document.hidden ||
        Date.now() < waitUntil
      )
        return;
      clearTimeout(timer.current);
      void run()
        .then(() => {
          tries = 0;
        })
        .catch((error) => {
          if (
            !active ||
            (error instanceof ApiFailure &&
              [400, 401, 403, 409].includes(error.status))
          )
            return;
          const wait =
            error instanceof ApiFailure && error.status === 429
              ? error.retryAfter * 1000
              : Math.min(60000, 1000 * 2 ** Math.min(++tries, 6)) +
                Math.random() * 600;
          waitUntil = Date.now() + wait;
          timer.current = setTimeout(refresh, Math.ceil(wait) + 10);
        });
    }
    const sub = liveQuery(() =>
      db.outbox.filter((x) => !x.problem).count(),
    ).subscribe({
      next(n) {
        if (n) refresh();
      },
      error() {
        set("Bộ nhớ ngoại tuyến không khả dụng.");
      },
    });
    void openField()
      .then(() => {
        enabled = true;
        refresh();
      })
      .catch(() => set("Không thể bật bộ nhớ ngoại tuyến."));
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      sub.unsubscribe();
      clearTimeout(timer.current);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [run, allowSync]);
  return { status, refresh: () => void run().catch(() => {}) };
}
