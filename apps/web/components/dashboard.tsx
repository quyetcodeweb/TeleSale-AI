import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Headphones,
  LayoutDashboard,
  Map,
  UsersRound,
  Megaphone,
  Ellipsis,
  BookOpen,
  ChartNoAxesCombined,
  MessagesSquare,
  QrCode,
  Settings,
  LogOut,
  CalendarClock,
  ArrowUpRight,
  ChevronRight,
  Check,
  Phone,
  MapPin,
  Footprints,
  Clock3,
  BadgeCheck,
  ShieldCheck,
  WifiOff,
  Plus,
  ArrowRight,
} from "lucide-react";
import { Advice, PushCheck } from "./advice";
import { Brand, Dialog } from "./common";
import { Button } from "./ui/button";
import { ApiFailure, dashboard, feedback, signOut } from "@/lib/api";

import { CustomerAtlas } from "./sales/customer-atlas";
import { Customers } from "./sales/customers";
import { Catalog } from "./sales/catalog";
import { Report } from "./sales/report";
import { TaskActions } from "./sales/forms";
import { Marketing, Inbox } from "./marketing/studio";
import { Field } from "./field/field";
import { useFieldSync } from "@/lib/field-sync";
import { lockField } from "@/lib/field";
import { Privacy, PendingDrafts } from "./privacy";
const nav = [
  { title: "Hôm nay", icon: LayoutDashboard },
  { title: "Bản đồ", icon: Map },
  { title: "Khách hàng", icon: UsersRound },
  { title: "Marketing", icon: Megaphone },
  { title: "Thêm", icon: Ellipsis },
  { title: "Tư vấn", icon: Headphones },
  { title: "Hộp thư", icon: MessagesSquare },
  { title: "Kho kiến thức", icon: BookOpen },
  { title: "KPI", icon: ChartNoAxesCombined },
  { title: "Landing / QR", icon: QrCode },
  { title: "Cài đặt", icon: Settings },
];
import { Capture } from "./sales/capture";
export function Dashboard({ fieldTrial }: { fieldTrial: boolean }) {
  const client = useQueryClient();
  const [screen, show] = useState(() =>
    window.location.hash === "#map" ? "Bản đồ" : "Hôm nay",
  );
  const [start, setStart] = useState("");
  function navigate(title: string, initial = "") {
    if (
      [
        "Hôm nay",
        "Khách hàng",
        "Kho kiến thức",
        "KPI",
        "Landing / QR",
        "Bản đồ",
        "Marketing",
        "Tư vấn",
        "Hộp thư",
      ].includes(title)
    ) {
      setSheet("");
      show(title);
      setStart(initial);
      window.scrollTo({ top: 0 });
    } else setSheet(title);
  }
  const [sheet, setSheet] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [filter, setFilter] = useState("Tất cả");
  const [cacheError, setCacheError] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: dashboard,
    refetchInterval: 60000,
  });
  const trial = fieldTrial && data?.privateCrm === false;
  const sync = useFieldSync(trial);
  useEffect(() => {
    if (error instanceof ApiFailure && error.status === 401)
      client.setQueryData(["session"], null);
  }, [error, client]);
  useEffect(() => {
    const check = () =>
      setCacheError(document.documentElement.dataset.offline === "unavailable");
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-offline"],
    });
    check();
    return () => observer.disconnect();
  }, []);
  async function logout() {
    setPending(true);
    try {
      await signOut();
    } catch (e) {
      if (!(e instanceof ApiFailure && e.status === 401)) {
        setProblem(feedback(e));
        setPending(false);
        return;
      }
    }
    await lockField().catch(() => {});
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
    client.getMutationCache().clear();
    client.setQueryData(["session"], null);
  }
  const date = new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());
  const meetings = data?.appointments ?? [];
  const retention = data?.privateCrm
    ? (data.crmRetentionDays ?? "MANUAL")
    : null;
  const done = meetings.filter((item) => item.done).length;
  const chosen = meetings.find((entry) => entry.id === sheet);
  const stats = [
    {
      name: "Khách mới cần tư vấn",
      amount: data?.leads,
      icon: UsersRound,
      target: "Khách hàng",
    },
    {
      name: data?.privateCrm ? "Lượt gặp" : "Lượt khảo sát",
      amount: data?.visits,
      icon: Footprints,
      target: "Bản đồ",
    },
    {
      name: "Bài chờ duyệt",
      amount: data?.pending,
      icon: Megaphone,
      target: "Marketing",
    },
  ];
  const menu =
    data?.privateCrm === false
      ? nav
      : nav.filter((item) => item.title !== "Landing / QR");
  const navItem = ({ title, icon: Icon }: (typeof nav)[number]) => (
    <button
      key={title}
      aria-current={
        title === screen ||
        (title === "Thêm" &&
          [
            "Kho kiến thức",
            "KPI",
            "Tư vấn",
            "Hộp thư",
            "Landing / QR",
          ].includes(screen))
          ? "page"
          : undefined
      }
      onClick={() => navigate(title)}
    >
      <Icon size={21} />
      {title}
    </button>
  );
  const exit = (
    <button
      className="exit"
      onClick={() => {
        setProblem("");
        setSheet("Đăng xuất");
      }}
    >
      <LogOut size={20} />
      Đăng xuất
    </button>
  );
  return (
    <div className="workspace">
      <aside className="rail glass">
        <Brand />
        <nav aria-label="Menu chính">
          {menu.filter((item) => item.title !== "Thêm").map(navItem)}
        </nav>
        {exit}
      </aside>
      <main className="desk reveal">
        <header className="desk-header">
          <div>
            <p className="date">{date}</p>
            <h1>{screen}</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="sample" role="status">
              {screen === "Bản đồ" && !trial
                ? "OpenStreetMap"
                : !data
                  ? error
                    ? "Chưa kết nối"
                    : "Đang tải"
                  : data.privateCrm
                    ? "Đã kết nối"
                    : "Dữ liệu mẫu"}
            </span>
            <button
              aria-label="Tài khoản"
              className="avatar"
              onClick={() => setSheet("Cài đặt")}
            >
              <Settings size={22} />
            </button>
          </div>
        </header>
        {cacheError && (
          <p className="flex items-center gap-2" role="alert">
            <WifiOff size={18} />
            Chưa lưu được giao diện ngoại tuyến. Hãy kiểm tra chứng chỉ HTTPS.
          </p>
        )}
        {screen === "Khách hàng" && data ? (
          <Customers
            key={start + String(retention)}
            retention={retention}
            start={start}
            goCatalog={() => navigate("Kho kiến thức")}
          />
        ) : screen === "Bản đồ" && trial ? (
          <Field
            sync={sync}
            convert={(id) => navigate("Khách hàng", "visit/" + id)}
          />
        ) : screen === "Bản đồ" ? (
          <CustomerAtlas
            retention={retention}
            canRead={data?.privateCrm === true && !error}
            open={(id) => navigate("Khách hàng", "contact/" + id)}
          />
        ) : screen === "Marketing" ? (
          <Marketing />
        ) : screen === "Hộp thư" ? (
          <>
            <Button variant="soft" onClick={() => navigate("Tư vấn")}>
              <Headphones size={17} />
              Soạn tư vấn
            </Button>
            <Inbox />
          </>
        ) : screen === "Tư vấn" ? (
          <Advice />
        ) : screen === "Kho kiến thức" ? (
          <Catalog />
        ) : screen === "Landing / QR" ? (
          <Capture open={(id) => navigate("Khách hàng", "lead/" + id)} />
        ) : screen === "KPI" ? (
          <Report privateCrm={!!data?.privateCrm} />
        ) : error ? (
          <section className="box">
            <p role="alert">{feedback(error)}</p>
            <Button onClick={() => refetch()}>Thử lại</Button>
          </section>
        ) : !data ? (
          <p role="status">Đang tải lịch làm việc…</p>
        ) : (
          <>
            <section className="ribbon">
              <div className="ribbon-copy">
                <p>
                  <CalendarClock size={18} />
                  Lịch chăm sóc
                </p>
                <h2>Còn {meetings.length - done} cuộc hẹn</h2>
                <button
                  className="see"
                  onClick={() => {
                    setFilter("Chờ xử lý");
                    document
                      .getElementById("schedule")
                      ?.scrollIntoView({ block: "start" });
                  }}
                >
                  Xem lịch hẹn
                  <ArrowRight size={18} />
                </button>
              </div>
              <div
                className="progress-glass"
                aria-label={
                  done + " trên " + meetings.length + " đã hoàn thành"
                }
              >
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="51" />
                  <circle
                    pathLength="100"
                    cx="60"
                    cy="60"
                    r="51"
                    strokeDasharray={
                      (100 * done) / (meetings.length || 1) + " 100"
                    }
                  />
                </svg>
                <strong>
                  {done}/{meetings.length}
                </strong>
                <span>Đã xong</span>
              </div>
            </section>
            <section aria-label="Tổng quan" className="stats">
              {stats.map(({ name, amount, icon: Icon, target }) => (
                <button
                  className="stat box"
                  key={name}
                  onClick={() => navigate(target)}
                >
                  <span className="chip-icon">
                    <Icon size={21} />
                  </span>
                  <ArrowUpRight className="corner" size={18} />
                  <span className="metric">
                    <b>{amount}</b>
                    <span>{name}</span>
                  </span>
                </button>
              ))}
            </section>
            <div className="lower">
              <section id="schedule" className="box schedule">
                <div className="schedule-heading">
                  <h2>Lịch hẹn</h2>
                  <div className="switcher">
                    {["Tất cả", "Chờ xử lý", "Đã xong"].map((title) => (
                      <button
                        key={title}
                        aria-pressed={filter === title}
                        onClick={() => setFilter(title)}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                </div>
                {!meetings.some(
                  (m) =>
                    filter === "Tất cả" || m.done === (filter === "Đã xong"),
                ) && (
                  <div className="quiet">
                    <CalendarClock size={27} />
                    <p>Chưa có lịch trong mục này.</p>
                    <Button
                      variant="soft"
                      onClick={() => navigate("Khách hàng")}
                    >
                      Xem khách hàng
                    </Button>
                  </div>
                )}
                {meetings
                  .filter(
                    (item) =>
                      filter === "Tất cả" ||
                      item.done === (filter === "Đã xong"),
                  )
                  .map((item) => {
                    const Icon = item.done
                      ? Check
                      : item.title.includes("Gọi")
                        ? Phone
                        : item.title.includes("Khảo")
                          ? MapPin
                          : Clock3;
                    return (
                      <button
                        className="meeting"
                        key={item.id}
                        onClick={() => setSheet(item.id)}
                      >
                        <time>{item.time}</time>
                        <span
                          className={
                            "chip-icon " + (item.done ? "complete" : "")
                          }
                        >
                          <Icon size={19} />
                        </span>
                        <span className="info">
                          <b>{item.title}</b>
                          <small>{item.detail}</small>
                        </span>
                        <span className="sr-only">
                          {item.done ? "Đã xong" : "Chờ xử lý"}
                        </span>
                        <ChevronRight size={17} />
                      </button>
                    );
                  })}
              </section>
              <section className="box quick">
                <h2>Thao tác nhanh</h2>
                <p>
                  {data.privateCrm
                    ? "Quản lý khách hàng, lịch hẹn và các điểm cần ghé."
                    : "Sử dụng dữ liệu mô phỏng"}
                </p>
                {["Thêm khách hàng", "Bản đồ", "Kho kiến thức", "KPI"].map(
                  (text, i) => (
                    <Button
                      key={text}
                      variant="soft"
                      onClick={() =>
                        i === 0 ? navigate("Khách hàng", "add") : navigate(text)
                      }
                    >
                      <Plus size={17} />
                      {text}
                    </Button>
                  ),
                )}
                <div className="lock-note">
                  <ShieldCheck size={18} /> Chế độ riêng tư
                </div>
              </section>
            </div>
          </>
        )}
      </main>
      <nav className="dock glass" aria-label="Điều hướng">
        {nav.slice(0, 5).map(navItem)}
      </nav>
      {sheet && (
        <Dialog
          title={chosen ? chosen.time + " · " + chosen.title : sheet}
          close={() => setSheet("")}
        >
          {chosen ? (
            <>
              <p>{chosen.detail}</p>
              {!chosen.done && (
                <TaskActions task={chosen} close={() => setSheet("")} />
              )}
              <Button
                variant="soft"
                onClick={() => navigate("Khách hàng", "lead/" + chosen.leadId)}
              >
                Xem cơ hội
              </Button>
              <span className="flex items-center gap-2 font-bold">
                <BadgeCheck size={19} />
                {chosen.done ? "Đã xong" : "Chờ xử lý"} ·{" "}
                {data?.privateCrm ? "Đã kết nối" : "Dữ liệu mẫu"}
              </span>
            </>
          ) : sheet === "Đăng xuất" ? (
            <>
              <p>Phiên làm việc trên thiết bị này sẽ kết thúc.</p>
              <PendingDrafts />
              {problem && <p role="alert">{problem}</p>}
              <Button disabled={pending} onClick={logout}>
                {pending ? "Đang đăng xuất" : "Xác nhận đăng xuất"}
              </Button>
            </>
          ) : sheet === "Cài đặt" ? (
            <>
              {data ? (
                <Privacy retention={retention} />
              ) : error ? (
                <p role="alert">Chưa xác minh được chế độ lưu hồ sơ.</p>
              ) : (
                <p role="status">Đang kiểm tra chế độ lưu hồ sơ…</p>
              )}
              <PushCheck />
              {exit}
            </>
          ) : sheet === "Thêm" ? (
            <nav className="more">
              {menu.slice(5).map(navItem)}
              {exit}
            </nav>
          ) : (
            <>
              <p>Không tìm thấy mục này.</p>
              <Button variant="soft" onClick={() => setSheet("")}>
                Trở lại Hôm nay
              </Button>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
