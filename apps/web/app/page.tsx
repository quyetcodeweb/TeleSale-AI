"use client";
import { useEffect, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { WifiOff, ShieldAlert } from "lucide-react";
import { Login } from "@/components/login";
import { Dashboard } from "@/components/dashboard";
import { Button } from "@/components/ui/button";
import { current } from "@/lib/api";
import { allowed, lockField } from "@/lib/field";
import { Field } from "@/components/field/field";

// The synthetic survey workspace is opt-in for loopback regression tests only.
function fieldTrial() {
  return (
    typeof window !== "undefined" &&
    ["127.0.0.1", "localhost"].includes(location.hostname) &&
    new URLSearchParams(location.search).get("field-trial") === "1"
  );
}
function UpdateNotice() {
  const [available, notify] = useState(false);
  useEffect(() => {
    if (
      !("serviceWorker" in navigator) ||
      process.env.NODE_ENV !== "production"
    )
      return;
    const sw = navigator.serviceWorker;
    let previous = sw.controller;
    let registration: ServiceWorkerRegistration | undefined;
    let checked = Date.now();
    function changed() {
      if (previous && previous !== sw.controller) notify(true);
      previous = sw.controller;
    }
    function check() {
      if (
        !registration ||
        !navigator.onLine ||
        document.hidden ||
        Date.now() - checked < 60000
      )
        return;
      checked = Date.now();
      void registration.update().catch(() => {});
    }
    sw.addEventListener("controllerchange", changed);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    void sw
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
      })
      .catch(() => {
        document.documentElement.dataset.offline = "unavailable";
      });
    return () => {
      sw.removeEventListener("controllerchange", changed);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);
  return available ? (
    <aside className="app-update glass" role="status">
      <span>Đã có bản mới. Lưu nội dung đang nhập trước khi tải lại.</span>
      <Button onClick={() => location.reload()}>Tải lại</Button>
    </aside>
  ) : null;
}
function Session() {
  const client = useQueryClient();
  const [offline, setOffline] = useState(false);
  const [survey, show] = useState(false);
  const [locked, blocked] = useState(false);
  const session = useQuery({
    queryKey: ["session"],
    queryFn: async ({ signal }) => {
      const profile = await current();
      if (!profile && !signal.aborted && navigator.onLine)
        await lockField().catch(() => {});
      return profile;
    },
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 60000,
  });
  useEffect(() => {
    function hide() {
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
      client.getMutationCache().clear();
      client.setQueryData(["session"], null);
      setOffline(true);
    }
    function refresh() {
      if (navigator.onLine) show(false);
      setOffline(!navigator.onLine);
      if (navigator.onLine)
        void client.invalidateQueries({ queryKey: ["session"] });
    }
    function visibility() {
      if (document.visibilityState === "visible") refresh();
    }
    if (!navigator.onLine) hide();
    window.addEventListener("offline", hide);
    window.addEventListener("online", refresh);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("offline", hide);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [client]);
  const local = fieldTrial();
  if (local && (offline || session.isError) && survey)
    return (
      <main className="offline-field">
        <h1>Khảo sát ngoại tuyến</h1>
        <Field exit={() => show(false)} />
      </main>
    );
  if (offline || session.isError)
    return (
      <main
        className="welcome grid place-items-center"
        style={{ gridTemplateRows: "1fr" }}
      >
        <section className="login-panel glass text-center">
          <div className="headset">
            {offline ? <WifiOff /> : <ShieldAlert />}
          </div>
          <h1>{offline ? "Đang ngoại tuyến" : "Chưa kết nối được"}</h1>
          <p className="login-lead">
            {local
              ? "Khi mất mạng, chỉ ghi được lượt ghé trên máy đã đăng nhập."
              : "Cần kết nối mạng để mở hồ sơ và bản đồ khách hàng."}
          </p>
          {local && (
            <Button
              variant="soft"
              className="mb-4"
              onClick={async () => {
                if (await allowed().catch(() => false)) show(true);
                else blocked(true);
              }}
            >
              Khảo sát ngoại tuyến
            </Button>
          )}
          {locked && <p role="alert">Vui lòng kết nối và đăng nhập lại.</p>}
          <Button className="mb-4" onClick={() => window.location.reload()}>
            Thử lại
          </Button>
        </section>
      </main>
    );
  if (session.isPending)
    return (
      <main className="grid min-h-svh place-items-center">
        <span
          className="mark animate-pulse"
          role="status"
          aria-label="Đang kiểm tra phiên"
        />
      </main>
    );
  return session.data ? (
    <Dashboard fieldTrial={local} />
  ) : (
    <Login onSuccess={(profile) => client.setQueryData(["session"], profile)} />
  );
}
export default function Home() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <UpdateNotice />
      <Session />
    </QueryClientProvider>
  );
}
