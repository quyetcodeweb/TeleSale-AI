import { useCallback, useEffect, useRef, useState } from "react";
import {
  LocateFixed,
  Plus,
  RefreshCw,
  ChevronRight,
  ArrowLeft,
  CloudOff,
} from "lucide-react";
import { Button } from "../ui/button";
import { Dialog } from "../common";
import { Choice } from "../sales/forms";
import { FieldMap, middle } from "./map";
import {
  capture,
  discard,
  notes,
  outcomes,
  providers,
  type Entry,
  type Position,
  type Snapshot,
  type Visit,
} from "@/lib/field";
import { useSnapshot } from "@/lib/field-sync";
import { services, stamp, localTime } from "@/lib/sales";

type Mode = { house?: string; edit?: Entry<"VISIT"> };
type Props = {
  sync?: { status: string; refresh: () => void };
  convert?: (id: string) => void;
  exit?: () => void;
};
export function Field({ sync, convert, exit }: Props) {
  const { state, error } = useSnapshot();
  const [area, choose] = useState("");
  const [position, pick] = useState<Position>(middle);
  const [notice, notify] = useState("");
  const [osm, showTiles] = useState(false);
  const [filter, filterBy] = useState("");
  const [day, setDay] = useState("");
  const [form, setForm] = useState<Mode>();
  const [details, inspect] = useState("");
  const open = useCallback((id: string) => inspect(id), []);
  const [offlineHint, hint] = useState(false);
  const [fix, setFix] = useState<string>();
  const request = useRef(0);
  useEffect(() => {
    function clear() {
      request.current++;
      setFix(undefined);
    }
    document.addEventListener("visibilitychange", clear);
    return () => {
      clear();
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);
  useEffect(() => {
    if (!fix) return;
    const timer = setTimeout(() => setFix(undefined), 60000);
    return () => clearTimeout(timer);
  }, [fix]);
  function locate() {
    const token = ++request.current;
    setFix(undefined);
    if (!navigator.geolocation) {
      notify("Thiết bị không hỗ trợ GPS. Chạm sơ đồ để đặt ghim.");
      return;
    }
    notify("Đang kiểm tra độ chính xác…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (token !== request.current || document.hidden) return;
        setFix(
          coords.latitude.toFixed(6) +
            ", " +
            coords.longitude.toFixed(6) +
            " · ±" +
            Math.ceil(coords.accuracy) +
            " m",
        );
        notify("Ghim khảo sát mẫu giữ nguyên. Chạm sơ đồ để đổi ghim.");
      },
      () => {
        if (token === request.current)
          notify("Không lấy được GPS. Chạm sơ đồ để đặt ghim thủ công.");
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 },
    );
  }
  if (error)
    return (
      <p role="alert">
        Bộ nhớ không khả dụng. Chưa thể lưu khảo sát.{" "}
        {exit && <Button onClick={exit}>Quay lại</Button>}
      </p>
    );
  if (!state) return <p role="status">Đang mở sổ khảo sát…</p>;
  const current = state.areas.find((x) => x.id === area) ?? state.areas[0];
  const interested = (v: Visit) =>
    (!filter || v.interests.includes(filter)) &&
    (!day || localTime(Date.parse(v.visitedAt)).startsWith(day));
  const rows = state.homes
    .filter((h) => h.data.territoryId === current?.id)
    .map((h) => {
      const all = state.visits.filter((v) => v.data.householdId === h.id);
      return {
        ...h,
        latest: all[0]?.data,
        all,
        visits: all.filter((v) => interested(v.data)),
      };
    })
    .filter((x) => x.visits.length || (!day && !filter && !x.latest));
  const active = rows.find((x) => x.id === details);
  const pending = state.queue.filter((x) => !x.problem);
  const issues = state.queue.filter((x) => x.problem);
  const total = rows.reduce((n, x) => n + x.visits.length, 0);
  return (
    <div className="sales field-screen reveal">
      {exit && (
        <Button variant="ghost" className="justify-self-start" onClick={exit}>
          <ArrowLeft size={18} />
          Quay lại
        </Button>
      )}
      <div className="sales-bar">
        <div role="status">
          <b>
            {issues.length
              ? issues.length + " lỗi · " + pending.length + " chờ gửi"
              : pending.length
                ? pending.length + " thao tác chờ gửi"
                : sync
                  ? "Không có thao tác chờ"
                  : "Chỉ lưu trên máy"}
          </b>
          <p>
            {sync?.status ||
              (!sync
                ? "Đăng nhập lại khi có mạng để đồng bộ."
                : "Chế độ mô phỏng")}
          </p>
        </div>
        {sync ? (
          <Button variant="soft" onClick={sync.refresh}>
            <RefreshCw size={16} />
            Đồng bộ
          </Button>
        ) : (
          <CloudOff />
        )}
      </div>
      {issues.map((op) => (
        <section key={op.operationId} className="box">
          <b>
            {op.problem === "VERSION"
              ? "Dữ liệu đã thay đổi trên thiết bị khác"
              : op.problem === "REMOVED" || op.problem === "PARENT_REMOVED"
                ? "Điểm đã bị xóa"
                : "Không thể gửi bản nháp"}
          </b>
          <p>
            {op.problem === "VERSION"
              ? "Giữ bản máy hoặc dùng bản đã đồng bộ."
              : "Kiểm tra khu vực trùng, giá trị hoặc bản ghi liên quan."}{" "}
            Bỏ bản nháp sẽ bỏ cả thay đổi phụ thuộc.
          </p>
          <div className="sales-actions">
            {op.problem === "VERSION" && (
              <Button onClick={() => void discard(op, true)}>
                Giữ bản máy
              </Button>
            )}
            <Button
              variant="soft"
              onClick={() => {
                if (
                  window.confirm(
                    "Bỏ thay đổi trên máy và các bản nháp phụ thuộc?",
                  )
                )
                  void discard(op);
              }}
            >
              Bỏ bản nháp
            </Button>
          </div>
        </section>
      ))}
      <section className="box terrain">
        <div className="sales-bar">
          <label>
            Khu vực
            <select
              value={current?.id ?? ""}
              onChange={(e) => {
                choose(e.target.value);
                inspect("");
              }}
            >
              {!current && <option>Khu A</option>}
              {state.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.data.name}
                </option>
              ))}
            </select>
          </label>
          {sync && (
            <Button
              variant="soft"
              onClick={() => {
                showTiles(!osm);
                hint(true);
              }}
            >
              {osm ? "Sơ đồ mẫu" : "Nền OSM"}
            </Button>
          )}
        </div>
        <FieldMap
          key={String(osm)}
          markers={rows}
          position={position}
          onPick={pick}
          onOpen={open}
          osm={!!sync && osm}
        />
        <p className="hint">
          {notice ||
            "Chạm để đặt ghim hoặc kéo ghim màu xanh. Chỉ dùng điểm mẫu."}
        </p>
        {fix && (
          <div role="status" className="gps-fix">
            <b>Vị trí máy · chỉ hiện 60 giây</b>
            <p>{fix}</p>
            <small>
              Không lưu và không gửi tọa độ. Bản đồ chỉ hiển thị khu mẫu.
            </small>
            <button className="clear-field" onClick={() => setFix(undefined)}>
              Ẩn vị trí
            </button>
          </div>
        )}
        {offlineHint && osm && <p>Chỉ tải ô bản đồ đang xem khi có mạng.</p>}
        <div className="sales-actions">
          <Button variant="soft" onClick={locate}>
            <LocateFixed size={17} />
            Xem GPS
          </Button>
          <Button onClick={() => setForm({})}>
            <Plus size={17} />
            Ghi lượt ghé
          </Button>
        </div>
      </section>
      <section className="box">
        <div className="sales-bar">
          <h2>
            {rows.length} điểm · {total} lượt ghé
          </h2>
          <button
            className="clear-field"
            onClick={() => {
              filterBy("");
              setDay("");
            }}
          >
            Bỏ lọc
          </button>
        </div>
        <div className="period sales-form">
          <label>
            Ngày ghé
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <label>
            Nhu cầu
            <select value={filter} onChange={(e) => filterBy(e.target.value)}>
              <option value="">Tất cả</option>
              {Object.entries(services).map(([k, s]) => (
                <option value={k} key={k}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
        {rows.length === 0 && (
          <p className="hint">
            Chưa có điểm phù hợp. Chọn vị trí mẫu và ghi lượt ghé đầu tiên.
          </p>
        )}
        {rows.map((h, index) => (
          <button key={h.id} className="sale-row" onClick={() => inspect(h.id)}>
            <strong className="visit-index" data-outcome={h.latest?.outcome}>
              {index + 1}
            </strong>
            <span>
              <b>{h.data.label}</b>
              <small>
                {h.latest ? stamp(h.latest.visitedAt) : "Chưa có lượt ghé"}
              </small>
            </span>
            <em>{h.latest ? outcomes[h.latest.outcome] : "Mới"}</em>
            <ChevronRight size={17} />
          </button>
        ))}
      </section>
      {active && !form && (
        <Dialog
          title={active.data.label + " · " + active.all.length + " lượt"}
          close={() => inspect("")}
        >
          <Button onClick={() => setForm({ house: active.id })}>
            Ghi thêm lượt ghé
          </Button>
          {active.all.map((v) => (
            <section className="visit-card" key={v.id}>
              <b>{outcomes[v.data.outcome]}</b>
              <p>
                {stamp(v.data.visitedAt)} ·{" "}
                {v.data.interests
                  .map((x) => services[x as keyof typeof services])
                  .join(", ") || "Chưa rõ nhu cầu"}
              </p>
              <p>
                {v.data.fixtureNote}{" "}
                {v.data.appointmentAt &&
                  " · Dự kiến " + stamp(v.data.appointmentAt)}
              </p>
              <div className="sales-actions">
                <Button
                  variant="soft"
                  onClick={() => setForm({ house: active.id, edit: v })}
                >
                  Sửa lượt ghé
                </Button>
                {convert &&
                  ["INTERESTED", "FOLLOW_UP", "EXISTING_CUSTOMER"].includes(
                    v.data.outcome,
                  ) &&
                  !state.queue.some((o) => o.entityId === v.id) && (
                    <Button onClick={() => convert(v.id)}>Gắn cơ hội</Button>
                  )}
              </div>
            </section>
          ))}
        </Dialog>
      )}
      {form && (
        <Survey
          state={state}
          current={current}
          mode={form}
          position={position}
          close={() => setForm(undefined)}
          done={(id) => {
            choose(id);
            inspect("");
            setForm(undefined);
            setDay("");
            filterBy("");
            notify("Đã lưu trên máy. Xem trạng thái đồng bộ phía trên.");
          }}
        />
      )}
    </div>
  );
}
function Survey({
  state,
  current,
  mode,
  position,
  close,
  done,
}: {
  state: Snapshot;
  current?: Entry<"TERRITORY">;
  mode: Mode;
  position: Position;
  close: () => void;
  done: (id: string) => void;
}) {
  const [busy, set] = useState(false);
  const [error, fail] = useState("");
  const [area, select] = useState(current?.id ?? "");
  const visit = mode.edit?.data;
  const home = state.homes.find((x) => x.id === mode.house);
  const [note, change] = useState(visit?.fixtureNote ?? "");
  const [custom, customize] = useState(false);
  const [outcome, pick] = useState<string>(visit?.outcome ?? "INTERESTED");
  return (
    <Dialog
      title={visit ? "Sửa lượt ghé" : (home?.data.label ?? "Ghi lượt ghé")}
      close={close}
    >
      <form
        className="sales-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = new FormData(e.currentTarget);
          const val = (k: string) => String(f.get(k) ?? "");
          const place = state.areas.find((a) => a.id === area);
          const areaName = "Khu " + val("area").toUpperCase();
          if (!place && state.areas.some((a) => a.data.name === areaName)) {
            fail("Khu đã tồn tại. Hãy chọn khu có sẵn.");
            return;
          }
          const visitedAt = visit?.visitedAt ?? new Date().toISOString();
          const appointmentAt = val("when")
            ? new Date(val("when") + ":00+07:00").toISOString()
            : undefined;
          if (appointmentAt && appointmentAt < visitedAt) {
            fail("Chọn thời điểm sau lượt ghé.");
            return;
          }
          const fixtureNote = notes.find(
            (v) =>
              v.toLowerCase() ===
              note.trim().replace(/[.!]$/, "").toLowerCase(),
          );
          if (fixtureNote === undefined) {
            fail("Chỉ dùng một trong các câu ghi chú mẫu bên dưới.");
            return;
          }
          set(true);
          try {
            const id = await capture(
              place,
              areaName,
              home,
              position,
              "Điểm " + val("code"),
              {
                visitedAt,
                outcome: outcome as Visit["outcome"],
                interests: f.getAll("interest").map(String),
                providerSelfReported: val("provider"),
                fixtureNote,
                appointmentAt,
              },
              mode.edit,
            );
            done(id);
          } catch {
            fail("Chưa lưu. Kiểm tra bộ nhớ máy và đăng nhập lại khi có mạng.");
            set(false);
          }
        }}
      >
        {!home && (
          <>
            {!!state.areas.length && (
              <label>
                Khu vực
                <select value={area} onChange={(e) => select(e.target.value)}>
                  {state.areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.data.name}
                    </option>
                  ))}
                  <option value="">Tạo khu mới</option>
                </select>
              </label>
            )}
            {!area && (
              <label>
                Mã khu mẫu
                <input
                  required
                  name="area"
                  pattern="[A-Za-z][0-9]{0,2}"
                  maxLength={3}
                  defaultValue="A"
                />
              </label>
            )}
            <label>
              Mã điểm mẫu
              <input
                required
                name="code"
                inputMode="numeric"
                pattern="[0-9]{1,6}"
                maxLength={6}
                defaultValue={String(state.homes.length + 1)}
              />
            </label>
          </>
        )}
        <label>
          Kết quả
          <select value={outcome} onChange={(e) => pick(e.target.value)}>
            {Object.entries(outcomes).map(([key, value]) => (
              <option value={key} key={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Nhu cầu</legend>
          <div className="interest-pills">
            {Object.entries(services).map(([key, value]) => (
              <label key={key}>
                <input
                  name="interest"
                  type="checkbox"
                  value={key}
                  defaultChecked={visit?.interests.includes(key)}
                />
                {value}
              </label>
            ))}
          </div>
        </fieldset>
        {(outcome === "FOLLOW_UP" || visit?.appointmentAt) && (
          <label>
            Hẹn dự kiến · giờ Việt Nam
            <input
              type="datetime-local"
              name="when"
              defaultValue={
                visit?.appointmentAt
                  ? localTime(Date.parse(visit.appointmentAt))
                  : localTime(Date.now() + 3600000)
              }
            />
            <small>Chưa tạo nhắc liên hệ. Cần hồ sơ có đồng ý.</small>
          </label>
        )}
        <button
          className="clear-field"
          type="button"
          aria-expanded={custom}
          onClick={() => customize(!custom)}
        >
          {custom ? "Thu gọn" : "Nhà mạng và ghi chú"}
        </button>
        <div hidden={!custom}>
          <Choice
            title="Nhà mạng tự khai"
            value={visit?.providerSelfReported}
            items={providers}
            name="provider"
          />
          <label>
            Ghi chú mẫu
            <textarea
              value={note}
              rows={2}
              maxLength={40}
              onChange={(e) => change(e.target.value)}
              placeholder="Hẹn gọi lại"
            />
          </label>
          <p>
            Dùng micro bàn phím iPhone hoặc gõ một câu mẫu. Ứng dụng không ghi
            âm.
          </p>
          <div className="sales-actions">
            {notes.slice(1).map((n) => (
              <Button
                type="button"
                key={n}
                variant="soft"
                onClick={() => change(n)}
              >
                {n}
              </Button>
            ))}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <Button disabled={busy} type="submit">
          {busy ? "Đang lưu…" : "Lưu khảo sát"}
        </Button>
      </form>
    </Dialog>
  );
}
