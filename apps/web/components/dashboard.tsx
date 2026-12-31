import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
import { Brand, Dialog } from "./common";
import { Button } from "./ui/button";
import { ApiFailure, dashboard, feedback, signOut } from "@/lib/api";

const nav = [
  { title: "Hôm nay", icon: LayoutDashboard },
  { title: "Bản đồ", icon: Map },
  { title: "Khách hàng", icon: UsersRound },
  { title: "Marketing", icon: Megaphone },
  { title: "Thêm", icon: Ellipsis },
  { title: "Hộp thư", icon: MessagesSquare },
  { title: "Kho kiến thức", icon: BookOpen },
  { title: "KPI", icon: ChartNoAxesCombined },
  { title: "Landing / QR", icon: QrCode },
  { title: "Cài đặt", icon: Settings },
];
const details: Record<string, string> = {
  "Bản đồ":
    "Khảo sát, ghim địa điểm và lưu lượt ghé ngoại tuyến sẽ có ở M3. Hiện tại ứng dụng chưa yêu cầu vị trí.",
  "Khách hàng":
    "Quản lý khách hàng, cơ hội và lịch chăm sóc sẽ có ở M2. Chưa nhập thông tin khách thật.",
  Marketing:
    "Hồ sơ kênh, soạn nội dung và duyệt bài thủ công sẽ có ở M4. Ứng dụng chưa kết nối mạng xã hội.",
  "Kho kiến thức":
    "Danh mục gói và thông tin sản phẩm có nguồn xác minh sẽ có ở M2.",
  "Hộp thư": "Ghi chú hội thoại được phép và nhắc trả lời sẽ có ở M4.",
  KPI: "Báo cáo theo nguồn và số lượt tiếp cận sẽ có từ M2.",
  "Landing / QR": "Trang tư vấn và QR theo chiến dịch sẽ có ở M6.",
};
export function Dashboard() {
  const client = useQueryClient();
  const [sheet, setSheet] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [filter, setFilter] = useState("Tất cả");
  const [cacheError, setCacheError] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: dashboard,
  });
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
    client.removeQueries({ queryKey: ["dashboard"] });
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
  const done = meetings.filter((item) => item.done).length;
  const chosen = meetings.find((entry) => entry.time === sheet);
  const stats = [
    {
      name: "Lead mới",
      amount: data?.leads,
      icon: UsersRound,
      target: "Khách hàng",
    },
    {
      name: "Lượt khảo sát",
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
  const navItem = ({ title, icon: Icon }: (typeof nav)[number]) => (
    <button
      key={title}
      aria-current={title === "Hôm nay" ? "page" : undefined}
      onClick={() =>
        title === "Hôm nay" ? window.scrollTo({ top: 0 }) : setSheet(title)
      }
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
          {nav.filter((item) => item.title !== "Thêm").map(navItem)}
        </nav>
        {exit}
      </aside>
      <main className="desk reveal">
        <header className="desk-header">
          <div>
            <p className="date">{date}</p>
            <h1>Hôm nay</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="sample">Dữ liệu mẫu</span>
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
        {error ? (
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
                    strokeDasharray={(100 * done) / meetings.length + " 100"}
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
                  onClick={() => setSheet(target)}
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
                        key={item.time}
                        onClick={() => setSheet(item.time)}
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
                <p>Chưa khả dụng trong bản thử</p>
                {["Thêm khách hàng", "Tạo lượt khảo sát", "Soạn bài đăng"].map(
                  (text) => (
                    <Button key={text} disabled variant="soft">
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
              <span className="flex items-center gap-2 font-bold">
                <BadgeCheck size={19} />
                {chosen.done ? "Đã xong" : "Chờ xử lý"} · Dữ liệu mẫu
              </span>
            </>
          ) : sheet === "Đăng xuất" ? (
            <>
              <p>Phiên làm việc trên thiết bị này sẽ kết thúc.</p>
              {problem && <p role="alert">{problem}</p>}
              <Button disabled={pending} onClick={logout}>
                {pending ? "Đang đăng xuất" : "Xác nhận đăng xuất"}
              </Button>
            </>
          ) : sheet === "Cài đặt" ? (
            <>
              <p>Không gian cá nhân · Giờ Việt Nam</p>
              <p>Dữ liệu thật, AI và kết nối mạng xã hội đang tắt.</p>
              {exit}
            </>
          ) : sheet === "Thêm" ? (
            <nav className="more">
              {nav.slice(5).map(navItem)}
              {exit}
            </nav>
          ) : (
            <>
              <p>{details[sheet]}</p>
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
