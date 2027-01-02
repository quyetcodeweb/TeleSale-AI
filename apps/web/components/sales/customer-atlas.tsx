import { RoutePlanner } from "./route-planner";
import { confirmedDirections, localRoute } from "@/lib/route";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronRight,
  MapPin,
  Search,
  Navigation,
  Star,
  X,
} from "lucide-react";
import { call, feedback } from "@/lib/api";
import { contact, localTime, visitResults, potential } from "@/lib/sales";
import { CustomerMap, marker, type Position, type Pin } from "./customer-map";
import { ContactForm } from "./customers";
import { Button } from "../ui/button";
import { Dialog } from "../common";

function fold(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .trim();
}
function distanceLabel(m: number) {
  return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km";
}
function label(pin: Pin) {
  return pin.visitOn
    ? "Ghé " + pin.visitOn.split("-").reverse().join("/")
    : pin.potential === "YES"
      ? "Tiềm năng"
      : pin.result
        ? visitResults[pin.result]
        : "Đã lưu";
}
function Direction({ pin }: { pin: Pin }) {
  const [confirm, set] = useState(false);
  return (
    <>
      <Button variant="soft" onClick={() => set(true)}>
        <Navigation size={17} />
        Chỉ đường
      </Button>
      {confirm && (
        <Dialog title="Chỉ đường đến ghim" close={() => set(false)}>
          <p>
            Google Maps sẽ nhận tọa độ điểm đến và có thể hỏi vị trí xuất phát.
            Chỉ mở khi được phép chia sẻ điểm này. Tên, số điện thoại và địa chỉ
            không được gửi kèm.
          </p>
          <Button asChild>
            <a
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              href={confirmedDirections.directions(pin)}
              onClick={() => set(false)}
            >
              Mở Google Maps
            </a>
          </Button>
        </Dialog>
      )}
    </>
  );
}
export function CustomerAtlas({
  open,
  canRead,
  retention,
}: {
  open: (id: string) => void;
  canRead: boolean;
  retention: number | "MANUAL" | null;
}) {
  const pins = useQuery({
    enabled: canRead,
    queryKey: ["sales", "pins"],
    queryFn: async () => marker.array().parse(await call("/contacts/pins")),
    gcTime: 0,
  });
  const [fix, locate] = useState<Position>();
  const [route, setRoute] = useState<string[]>([]);
  const [term, search] = useState("");
  const [nearest, sortNearby] = useState(false);
  const [filter, setFilter] = useState("all");
  const [day, selectDay] = useState("");
  const [chosen, choose] = useState("");
  const [point, pick] = useState<Position>();
  const [draft, create] = useState<Position>();
  const [edit, editing] = useState(false);
  const rows = canRead && !pins.error ? (pins.data ?? []) : [];
  const today = localTime().slice(0, 10);
  const query = fold(term);
  const filtered = rows
    .filter((p) => !query || fold(p.label).includes(query))
    .filter(
      (p) =>
        filter === "all" ||
        (filter === "planned" && p.visitOn && (!day || p.visitOn === day)) ||
        (filter === "warm" && p.potential === "YES"),
    )
    .sort((a, b) =>
      nearest && fix
        ? localRoute.distance(fix, a) - localRoute.distance(fix, b)
        : (a.visitOn ?? "z").localeCompare(b.visitOn ?? "z"),
    );
  const focus = filtered.find((p) => p.id === chosen);
  const details = useQuery({
    enabled: !!focus,
    queryKey: ["sales", "contact", chosen],
    queryFn: async () => contact.parse(await call("/contacts/" + chosen)),
    gcTime: 0,
    retry: false,
  });
  const customer =
    focus &&
    !details.error &&
    (!details.data?.doNotContact || details.data.personalOnly)
      ? details.data
      : undefined;
  function select(id: string) {
    choose(id);
    pick(undefined);
    editing(false);
    if (id)
      document
        .querySelector(".customer-atlas")
        ?.scrollIntoView({ block: "start" });
  }
  const saved = (id: string) => {
    setRoute([]);
    search("");
    setFilter("all");
    selectDay("");
    select(id);
  };
  return (
    <div className="sales reveal customer-atlas">
      <div className="sales-bar">
        <label className="finder">
          <Search size={18} />
          <input
            type="search"
            aria-label="Tìm ghim theo tên"
            placeholder="Tìm khách trên bản đồ"
            value={term}
            autoComplete="off"
            onChange={(e) => {
              search(e.target.value);
              select("");
              setRoute([]);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered.length === 1) {
                e.preventDefault();
                select(filtered[0]!.id);
              }
            }}
          />
        </label>
        {fix && (
          <Button
            variant="soft"
            aria-pressed={nearest}
            onClick={() => sortNearby(!nearest)}
          >
            {nearest ? "Theo ngày" : "Gần tôi"}
          </Button>
        )}
      </div>
      {query && (
        <div className="sales-bar" role="status">
          <span>{filtered.length} ghim phù hợp</span>
          {filtered.length === 1 && (
            <Button variant="soft" onClick={() => select(filtered[0]!.id)}>
              Đến ghim
            </Button>
          )}
        </div>
      )}
      <div className="atlas-filters">
        {(
          [
            ["all", "Tất cả", rows.length],
            ["planned", "Kế hoạch", rows.filter((p) => p.visitOn).length],
            [
              "warm",
              "Tiềm năng",
              rows.filter((p) => p.potential === "YES").length,
            ],
          ] as const
        ).map(([key, title, count]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              setRoute([]);
              setFilter(key);
              select("");
              selectDay("");
            }}
          >
            {title} <b>{count}</b>
          </button>
        ))}
      </div>
      {filter === "planned" && (
        <div className="atlas-day">
          <input
            aria-label="Lọc ngày ghé"
            type="date"
            value={day}
            onChange={(e) => {
              setRoute([]);
              selectDay(e.target.value);
              select("");
            }}
          />
          <Button
            variant="soft"
            onClick={() => {
              setRoute([]);
              selectDay(day ? "" : today);
              select("");
            }}
          >
            {day ? "Mọi ngày" : "Hôm nay"}
          </Button>
        </div>
      )}
      <section className="atlas-body">
        <div className="atlas-surface">
          <CustomerMap
            itinerary={route}
            reportFix={locate}
            pins={filtered}
            atlas
            point={point}
            focus={focus}
            create={canRead ? create : undefined}
            clear={() => select("")}
            pick={
              canRead
                ? (p) => {
                    choose("");
                    pick(p);
                  }
                : undefined
            }
            open={select}
          />
          {focus && (
            <section className="atlas-card reveal">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <strong>{customer?.name ?? focus.label}</strong>
                  <p>
                    {label(focus)}
                    {focus.visitOn && focus.potential
                      ? " · " + potential[focus.potential]
                      : ""}
                  </p>
                </div>
                <button
                  aria-label="Bỏ chọn ghim"
                  className="icon-button"
                  onClick={() => select("")}
                >
                  <X size={18} />
                </button>
              </div>
              {customer?.location?.point && (
                <small>
                  {focus.lat}, {focus.lng}
                </small>
              )}
              {customer?.location?.address && (
                <p>{customer.location.address}</p>
              )}
              {details.error && (
                <p role="alert">
                  Không thể mở hồ sơ. Hãy tải lại danh sách ghim.
                </p>
              )}
              <div className="sales-actions">
                {customer?.location?.point && (
                  <Direction
                    key={chosen}
                    pin={{ ...focus, ...customer.location.point }}
                  />
                )}
                <Button
                  variant="soft"
                  disabled={!customer}
                  onClick={() => editing(true)}
                >
                  Sửa kế hoạch
                </Button>
                <Button variant="ghost" onClick={() => open(focus.id)}>
                  Hồ sơ
                </Button>
              </div>
            </section>
          )}
        </div>
        <section className="box atlas-list">
          <h2>
            {filter === "planned" ? "Lịch đi thị trường" : "Điểm khách hàng"}
          </h2>
          {!!filtered.length && (
            <RoutePlanner
              key={filter + day + query}
              pins={filtered}
              fix={fix}
              open={select}
              ids={route}
              setIds={setRoute}
            />
          )}
          {!canRead ? (
            <p>Chưa xác nhận quyền xem ghim. Bản đồ vẫn dùng được.</p>
          ) : pins.error ? (
            <div role="alert">
              <p>{feedback(pins.error)}</p>
              <Button onClick={() => void pins.refetch()}>Tải lại ghim</Button>
            </div>
          ) : !pins.data ? (
            <p role="status">Đang tải ghim khách…</p>
          ) : (
            !filtered.length && (
              <p>
                {rows.length
                  ? "Không có điểm khớp bộ lọc."
                  : "Chọn vị trí và thêm khách để bắt đầu. Đặt ngày ghé trong phần Khảo sát để tạo kế hoạch."}
              </p>
            )
          )}
          {filtered.map((p) => (
            <button
              key={p.id}
              aria-pressed={chosen === p.id}
              className="sale-row"
              onClick={() => select(p.id)}
            >
              {p.visitOn ? (
                <CalendarDays className="planned" size={20} />
              ) : p.potential === "YES" ? (
                <Star className="warm" size={20} />
              ) : (
                <MapPin size={20} />
              )}
              <span>
                <b>{p.label.replace(/^CRM-/, "Khách · ")}</b>
                <small>
                  {label(p)}
                  {fix &&
                    " · " +
                      distanceLabel(localRoute.distance(fix, p)) +
                      " đường thẳng"}
                  {p.visitOn === today ? " · Hôm nay" : ""}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      </section>
      <small>
        Ghim tím ghi ngày ghé, sao cam là khách tiềm năng. GPS không tự lưu.
        Nguồn bản đồ có thể nhận biết vùng đang xem.
      </small>
      {canRead && retention && (draft || (edit && customer)) && (
        <ContactForm
          retention={retention}
          person={edit ? customer : undefined}
          initialPoint={draft}
          planning={edit}
          close={() => {
            create(undefined);
            editing(false);
          }}
          pick={saved}
        />
      )}
    </div>
  );
}
