import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import {
  Plus,
  Search,
  ChevronRight,
  UserRoundPlus,
  ShieldCheck,
  CalendarClock,
  ArrowLeft,
} from "lucide-react";
import { Button } from "../ui/button";
import {
  channels,
  providers,
  potential,
  visitResults,
  currentServices,
  tags,
  stages,
  services,
  sources,
  contact,
  stamp,
  useCustomers,
  type Contact,
} from "@/lib/sales";
import { CustomerMap, type Position } from "./customer-map";
import { ApiFailure, downloadContacts, feedback } from "@/lib/api";
import { Dialog } from "../common";
import { call, write } from "@/lib/api";
import { Choice, Tick, Form, Waiting } from "./forms";
import { Opportunity } from "./opportunity";
import { StreetHint } from "./street-hint";
export function ContactForm({
  initialPoint,
  planning = false,
  retention,
  person,
  close,
  pick,
}: {
  retention: number | "MANUAL" | null;
  person?: Contact;
  initialPoint?: Position;
  planning?: boolean;
  close: () => void;
  pick: (id: string) => void;
}) {
  const [allowContact, permit] = useState(false);
  const [address, setAddress] = useState(person?.location?.address ?? "");
  const [point, pickPoint] = useState<Position | undefined>(
    person?.location?.point ?? initialPoint,
  );
  const [survey, enableSurvey] = useState(planning || !!person?.survey);
  const [lookup, enableLookup] = useState(!!initialPoint);
  const touched = useRef(!!person?.location?.address);
  const suggest = useCallback((street: string) => {
    if (!touched.current) setAddress(street);
  }, []);
  function choose(p?: Position) {
    pickPoint(p);
    enableLookup(!!p);
    if (!touched.current) setAddress("");
  }
  const [map, showMap] = useState(false);
  const [duplicate, setDuplicate] = useState<Contact>();
  return (
    <Form
      title={person ? "Sửa hồ sơ" : "Thêm khách hàng"}
      close={close}
      after={(r) => pick(contact.parse(r).id)}
      save={async (f) => {
        const body = {
          ...(retention
            ? {
                personalRecord: true,
                name: f("name").trim(),
                survey: survey
                  ? {
                      provider: f("provider"),
                      services: Object.keys(currentServices).filter((k) =>
                        f("using-" + k),
                      ),
                      potential: f("potential"),
                      result: f("result") || undefined,
                      visitOn: f("visitOn") || undefined,
                    }
                  : null,

                location:
                  point || address.trim()
                    ? { address: address.trim() || undefined, point }
                    : null,

                exportAllowed: !!f("export"),
              }
            : { fixtureName: "Khách mẫu " + f("code") }),
          tag: f("tag"),
          phone: retention
            ? (person?.phone ?? f("phone"))
            : (person?.phoneLookup ?? "0000" + f("digits")),
          contactMethod: person?.contactMethod ?? f("method"),
        };
        if (person)
          return write(
            "/contacts/" + person.id,
            { ...body, baseVersion: person.version },
            "PATCH",
          );
        const rows = contact
          .array()
          .parse(
            await write("/contacts/duplicate-check", { phone: body.phone }),
          );
        if (rows[0]) {
          setDuplicate(rows[0]);
          return false;
        }
        return write("/contacts", { ...body, consent: f("consent") === "on" });
      }}
    >
      {retention ? (
        <>
          <p>
            Chỉ lưu thông tin anh có quyền sử dụng. Hồ sơ riêng không tự bật
            liên hệ.{" "}
            {retention === "MANUAL"
              ? "Xóa khi hết mục đích tư vấn hoặc khách yêu cầu."
              : "Hạn lưu " + retention + " ngày từ khi tạo."}{" "}
          </p>
          <label>
            Họ tên
            <input
              name="name"
              required
              autoComplete="off"
              maxLength={128}
              defaultValue={person?.name}
              placeholder="Họ tên khách hàng"
            />
          </label>
          {!person && (
            <>
              <label>
                Số di động Việt Nam
                <input
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="Bắt đầu bằng 0 hoặc +84"
                  required
                  maxLength={24}
                  onChange={() => setDuplicate(undefined)}
                />
              </label>
              <Choice
                title="Kênh tư vấn dự kiến"
                name="method"
                items={channels}
              />
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Chỉ dùng mã giả để thử quy trình. Không nhập thông tin khách thật.
          </p>
          <label>
            Mã khách mẫu
            <input
              required
              name="code"
              inputMode="numeric"
              pattern="[0-9]{1,6}"
              maxLength={6}
              defaultValue={person?.fixtureName.split(" ").at(-1)}
              placeholder="Ví dụ 01"
            />
          </label>
          {!person && (
            <>
              <label>
                Số mô phỏng · 6 chữ số sau 0000
                <input
                  name="digits"
                  required
                  pattern="[0-9]{6}"
                  maxLength={6}
                  inputMode="numeric"
                  placeholder="000001"
                  onChange={() => setDuplicate(undefined)}
                />
              </label>
              <Choice title="Kênh được phép" name="method" items={channels} />
            </>
          )}
        </>
      )}
      <Choice title="Nhóm khách" name="tag" items={tags} value={person?.tag} />
      {retention && (
        <>
          <label>
            Địa chỉ lắp đặt · tùy chọn
            <input
              name="address"
              autoComplete="off"
              maxLength={160}
              value={address}
              placeholder="Số nhà, đường, phường/xã…"
              onChange={(e) => {
                touched.current = true;
                setAddress(e.target.value);
              }}
            />
          </label>
          {point && lookup && (
            <StreetHint
              key={point.lat + "," + point.lng}
              point={point}
              suggest={suggest}
              apply={(street) => {
                touched.current = true;
                setAddress(street);
              }}
            />
          )}
          {point && !lookup && (
            <Button
              type="button"
              variant="soft"
              onClick={() => enableLookup(true)}
            >
              Gợi ý tên đường
            </Button>
          )}
          <small>
            OpenStreetMap và OpenFreeMap nhận vùng xem. Gợi ý tên đường được
            tính trên máy.
          </small>
          <Button type="button" variant="soft" onClick={() => showMap(!map)}>
            {map ? "Đóng bản đồ" : "Chọn vị trí trên bản đồ"}
          </Button>
          {map && (
            <>
              <small>
                Nền OpenStreetMap tải theo khu vực đang xem. Ghim chỉ lưu khi
                xác nhận và lưu hồ sơ.
              </small>
              <CustomerMap point={point} pick={choose} />
            </>
          )}
          {point && (
            <div className="sales-bar">
              <span>
                Ghim · {point.lat}, {point.lng}
              </span>
              <Button
                type="button"
                variant="ghost"
                onClick={() => choose(undefined)}
              >
                Bỏ ghim
              </Button>
            </div>
          )}

          <section className="survey-panel">
            <label className="tick">
              <input
                type="checkbox"
                checked={survey}
                onChange={(e) => enableSurvey(e.target.checked)}
              />
              Khảo sát và kế hoạch ghé
            </label>
            {survey ? (
              <div className="grid gap-3">
                <Choice
                  title="Nhà mạng đang dùng"
                  name="provider"
                  items={providers}
                  value={person?.survey?.provider}
                />
                <fieldset>
                  <legend>Dịch vụ đang dùng</legend>
                  <div className="survey-options">
                    {Object.entries(currentServices).map(([k, v]) => (
                      <Tick
                        key={k}
                        title={v}
                        name={"using-" + k}
                        checked={person?.survey?.services.some((s) => s === k)}
                      />
                    ))}
                  </div>
                </fieldset>
                <Choice
                  title="Đánh giá tiềm năng"
                  name="potential"
                  items={potential}
                  value={person?.survey?.potential}
                />
                <label>
                  Kết quả gặp
                  <select
                    name="result"
                    defaultValue={person?.survey?.result ?? ""}
                  >
                    <option value="">Chưa ghi nhận</option>
                    {Object.entries(visitResults).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Ngày dự định ghé
                  <input
                    type="date"
                    name="visitOn"
                    defaultValue={person?.survey?.visitOn}
                  />
                </label>
                <small>
                  {point
                    ? "Ghim tím sẽ hiện ngày ghé. Xóa ngày để bỏ kế hoạch."
                    : "Chọn vị trí để hiện kế hoạch trên bản đồ."}
                </small>
              </div>
            ) : (
              <small>
                {person?.survey
                  ? "Khảo sát và ngày ghé sẽ được xóa khi lưu."
                  : "Ghi nhà mạng, dịch vụ, tiềm năng và ngày dự định ghé."}
              </small>
            )}
          </section>
          {!person && (
            <label className="tick">
              <input
                type="checkbox"
                name="consent"
                checked={allowContact}
                onChange={(e) => permit(e.target.checked)}
              />
              Khách đã đồng ý tư vấn qua kênh đã chọn (tùy chọn).
            </label>
          )}
          {(person ? !person.doNotContact : allowContact) && (
            <Tick
              name="export"
              title="Khách cho phép đưa hồ sơ này vào tệp Excel cá nhân."
              checked={person?.exportAllowed}
            />
          )}
        </>
      )}
      {!person && !retention && (
        <Tick
          name="consent"
          required
          title="Khách mẫu đã đồng ý tư vấn qua kênh đã chọn."
        />
      )}
      {duplicate && (
        <div role="alert">
          Số này đã có trong hồ sơ {duplicate.name ?? duplicate.fixtureName}.
          Giữ nguyên hồ sơ và gắn cơ hội vào đó?
          <Button
            type="button"
            variant="soft"
            onClick={() => {
              close();
              pick(duplicate.id);
            }}
          >
            Dùng hồ sơ hiện có
          </Button>
        </div>
      )}
    </Form>
  );
}
export function Customers({
  retention,
  start,
  goCatalog,
}: {
  retention: number | "MANUAL" | null;
  start: string;
  goCatalog: () => void;
}) {
  const [pane, setPane] = useState(start === "add" ? "add" : "");
  const visitId = start.startsWith("visit/") ? start.slice(6) : undefined;
  const [selected, pick] = useState(
    start.startsWith("contact/") ? start.slice(8) : "",
  );
  const [leadId, openLead] = useState(
    start.startsWith("lead/") ? start.slice(5) : "",
  );
  const [query, search] = useState("");
  const [filter, change] = useState("all");
  const data = useCustomers();
  const detail = useQuery({
    queryKey: ["sales", "contact", selected],
    enabled: !!selected && !!retention,
    queryFn: async () => contact.parse(await call("/contacts/" + selected)),
    gcTime: 0,
    retry: false,
  });
  const close = () => setPane("");
  if (leadId)
    return (
      <Opportunity id={leadId} back={() => openLead("")} catalog={goCatalog} />
    );
  if (!data.data || data.error) return <Waiting error={data.error} />;
  const { people, opportunities } = data.data;
  const selectedRow = people.find((c) => c.id === selected);
  const person =
    retention && selectedRow
      ? detail.data?.version === selectedRow.version
        ? detail.data
        : selectedRow
      : selectedRow;
  const term = query.trim().toLowerCase();
  const rows = people.filter(
    (c) =>
      ((c.name ?? c.fixtureName).toLowerCase().includes(term) ||
        c.fixtureName.toLowerCase().includes(term) ||
        (c.phone ?? c.phoneLookup ?? "").includes(term)) &&
      (filter === "all" || c.doNotContact === (filter === "blocked")),
  );
  const ops = opportunities.filter((l) => l.contact.id === selected);
  return (
    <div className="sales reveal">
      {!person ? (
        <>
          <div className="sales-bar">
            <label className="finder">
              <Search size={19} />
              <input
                type="search"
                aria-label="Tìm khách"
                autoComplete="off"
                placeholder={
                  retention ? "Tên, mã hoặc 4 số cuối" : "Tìm tên hoặc số mẫu"
                }
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <Button onClick={() => setPane("add")}>
              <UserRoundPlus size={19} />
              Thêm khách
            </Button>
          </div>
          {retention && people.length > 0 && <ExportContacts />}
          <div className="facets">
            {[
              ["all", "Tất cả"],
              ["ok", "Có thể tư vấn"],
              ["blocked", "Không liên hệ"],
            ].map(([k, v]) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => change(k!)}
              >
                {v}
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <section className="box quiet">
              <UserRoundPlus size={34} />
              <h2>
                {people.length
                  ? "Không có kết quả"
                  : retention
                    ? "Thêm khách hàng đầu tiên"
                    : "Bắt đầu với khách mẫu"}
              </h2>
              <p>
                {people.length
                  ? "Thử đổi bộ lọc hoặc từ khóa."
                  : retention
                    ? "Danh bạ đã sẵn sàng. Thêm khách khi được đồng ý tư vấn."
                    : "Tạo hồ sơ, ghi nhận đồng ý rồi thêm cơ hội tư vấn."}
              </p>
            </section>
          ) : (
            <section className="box">
              <h2>Danh bạ · {rows.length}</h2>
              {rows.map((c) => {
                const top = opportunities
                  .filter((l) => l.contact.id === c.id)
                  .sort((a, b) => b.score - a.score)[0];
                return (
                  <button
                    className="sale-row"
                    key={c.id}
                    onClick={() => pick(c.id)}
                  >
                    <span className="initial">
                      {c.name?.slice(0, 1) ?? c.fixtureName.slice(-2)}
                    </span>
                    <span>
                      <b>{c.name ?? c.fixtureName}</b>
                      <small>
                        {tags[c.tag]} · {c.phone ?? c.phoneLookup}
                      </small>
                    </span>
                    <em className={c.doNotContact ? "blocked" : ""}>
                      {c.personalOnly
                        ? "Hồ sơ riêng"
                        : c.doNotContact
                          ? "Đã từ chối"
                          : top
                            ? stages[top.stage]
                            : "Chưa có cơ hội"}
                    </em>
                    <ChevronRight size={16} />
                  </button>
                );
              })}
            </section>
          )}
          {opportunities.some((l) => l.score > 0) &&
            filter === "all" &&
            !term && (
              <section className="box">
                <h2>Ưu tiên chăm sóc</h2>
                {opportunities
                  .filter((l) => l.score > 0)
                  .sort((a, b) => b.score - a.score)
                  .slice(0, 5)
                  .map((l) => (
                    <button
                      className="sale-row"
                      key={l.id}
                      onClick={() => openLead(l.id)}
                    >
                      <span className="initial">{l.score}</span>
                      <span>
                        <b>
                          {l.contact.fixtureName} ·{" "}
                          {services[l.serviceInterest]}
                        </b>
                        <small>{l.reasons.join(" · ")}</small>
                      </span>
                      <ChevronRight size={18} />
                    </button>
                  ))}
              </section>
            )}
        </>
      ) : (
        <>
          <Button
            className="justify-self-start"
            variant="ghost"
            onClick={() => pick("")}
          >
            <ArrowLeft size={18} />
            Danh bạ
          </Button>
          <section className="box summary">
            <h2>{person.name ?? person.fixtureName}</h2>
            {person.name && !person.retireAt && (
              <small>{person.fixtureName} · Hồ sơ trực tuyến</small>
            )}
            {person.retireAt && (
              <small>
                {person.fixtureName} · Hạn lưu {stamp(person.retireAt)}
              </small>
            )}
            {person.survey && (
              <div className="survey-panel">
                <b>
                  {providers[person.survey.provider]} ·{" "}
                  {potential[person.survey.potential]}
                </b>
                <p>
                  {person.survey.services
                    .map((k) => currentServices[k])
                    .join(" · ") || "Chưa ghi dịch vụ"}
                </p>
                {person.survey.result && (
                  <p>{visitResults[person.survey.result]}</p>
                )}
                {person.survey.visitOn && (
                  <p>
                    Dự định ghé ·{" "}
                    {person.survey.visitOn.split("-").reverse().join("/")}
                  </p>
                )}
              </div>
            )}
            {person.location?.address && (
              <p>Địa chỉ · {person.location.address}</p>
            )}
            {person.location?.point && (
              <p>
                Ghim · {person.location.point.lat}, {person.location.point.lng}
              </p>
            )}
            {person.name && !person.doNotContact && detail.data && (
              <small>
                {person.exportAllowed
                  ? "Cho phép xuất Excel"
                  : "Không xuất Excel"}
              </small>
            )}
            {detail.error && (
              <p role="alert">Không thể mở chi tiết hồ sơ. Hãy tải lại.</p>
            )}
            <p>
              {tags[person.tag]} · {person.phone ?? person.phoneLookup}
            </p>
            <p className={person.doNotContact ? "blocked" : "consented"}>
              <ShieldCheck size={18} />
              {person.personalOnly
                ? "Hồ sơ riêng · Chưa cho phép liên hệ"
                : person.doNotContact
                  ? "Không liên hệ"
                  : "Đồng ý tư vấn · " + channels[person.contactMethod]}
            </p>
            <div className="sales-actions">
              {(!person.doNotContact || person.personalOnly) && (
                <Button
                  variant="soft"
                  disabled={!!retention && !person.phone?.startsWith("+84")}
                  onClick={() => setPane("edit")}
                >
                  Sửa hồ sơ
                </Button>
              )}
              <Button variant="soft" onClick={() => setPane("consent")}>
                {person.doNotContact ? "Ghi nhận đồng ý mới" : "Rút đồng ý"}
              </Button>
              <Button variant="ghost" onClick={() => setPane("erase")}>
                Xóa
              </Button>
            </div>
          </section>
          <section className="box">
            <div className="sales-bar">
              <h2>Cơ hội · {ops.length}</h2>
              {!person.doNotContact && (
                <Button onClick={() => setPane("lead")}>
                  <Plus size={17} />
                  Thêm cơ hội
                </Button>
              )}
            </div>
            {ops.map((l) => (
              <button
                key={l.id}
                onClick={() => openLead(l.id)}
                className="sale-row"
              >
                <CalendarClock size={20} />
                <span>
                  <b>{services[l.serviceInterest]}</b>
                  <small>
                    {sources[l.sourceType]} ·{" "}
                    {l.followUps[0]
                      ? stamp(l.followUps[0].dueAt)
                      : "Chưa có lịch"}
                  </small>
                </span>
                <em>{stages[l.stage]}</em>
                <ChevronRight size={16} />
              </button>
            ))}
          </section>
          {pane === "lead" && (
            <Form
              title="Thêm cơ hội"
              close={close}
              after={(r) => openLead((r as { id: string }).id)}
              save={(f) =>
                write("/leads", {
                  contactId: person.id,
                  serviceInterest: f("service"),
                  sourceType: visitId ? "FIELD" : f("source"),
                  fieldVisitId: visitId,
                  urgent: !!f("urgent"),
                  requested: !!f("requested"),
                })
              }
            >
              <Choice name="service" title="Nhu cầu" items={services} />
              {visitId ? (
                <p>Nguồn thị trường · Liên kết với lượt ghé đã chọn.</p>
              ) : (
                <Choice name="source" title="Nguồn khách" items={sources} />
              )}
              <Tick name="urgent" title="Cần sử dụng ngay" />
              <Tick name="requested" title="Yêu cầu tư vấn" />
            </Form>
          )}
          {pane === "consent" && (
            <Form
              title={
                person.personalOnly
                  ? "Cho phép tư vấn"
                  : person.doNotContact
                    ? "Đồng ý lại"
                    : "Rút đồng ý"
              }
              submit="Xác nhận"
              close={close}
              save={() =>
                write("/contacts/" + person.id + "/consents", {
                  action: person.doNotContact ? "GRANTED" : "WITHDRAWN",
                  baseVersion: person.version,
                })
              }
            >
              <Tick
                name="confirm"
                required
                title={
                  person.doNotContact
                    ? "Đã nhận đồng ý mới qua " +
                      channels[person.contactMethod] +
                      ". Các lịch cũ vẫn bị hủy."
                    : "Ngừng liên hệ và hủy tất cả lịch đang mở."
                }
              />
            </Form>
          )}
          {pane === "erase" && (
            <Form
              title="Xóa hồ sơ?"
              close={close}
              submit="Xác nhận xóa"
              save={() =>
                write(
                  "/contacts/" + person.id,
                  { baseVersion: person.version },
                  "DELETE",
                )
              }
              after={() => pick("")}
            >
              <p>
                Gỡ thông tin liên hệ và các cơ hội khỏi danh sách, hủy lịch đang
                mở. Thao tác không thể hoàn tác.
              </p>
            </Form>
          )}
        </>
      )}
      {(pane === "add" || pane === "edit") && (
        <ContactForm
          retention={retention}
          person={person}
          pick={pick}
          close={close}
        />
      )}
    </div>
  );
}
function ExportContacts() {
  const [opened, show] = useState(false),
    [busy, wait] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="flex justify-end">
      <Button
        variant="soft"
        onClick={() => {
          setError("");
          show(true);
        }}
      >
        Xuất Excel
      </Button>
      {opened && (
        <Dialog
          title="Xuất danh sách khách hàng"
          close={() => {
            if (!busy) show(false);
          }}
        >
          <p>
            Tệp gồm toàn bộ khách đã cho phép xuất và chưa rút đồng ý, kể cả
            ngoài bộ lọc. Mỗi cơ hội một dòng, bao gồm số điện thoại, địa chỉ,
            tọa độ và lịch hẹn còn mở.
          </p>
          <p>
            Chỉ xác nhận khi được phép xuất thông tin định danh. Tệp tải về
            không được mã hóa. Chỉ lưu trên thiết bị riêng và xóa khi hết mục
            đích sử dụng.
          </p>
          {error && <p role="alert">{error}</p>}
          <Button
            disabled={busy}
            onClick={async () => {
              wait(true);
              setError("");
              try {
                await downloadContacts();
                show(false);
              } catch (e) {
                setError(
                  e instanceof ApiFailure && e.status === 409
                    ? "Chưa có hồ sơ được phép xuất. Kiểm tra quyền trong Sửa hồ sơ."
                    : feedback(e),
                );
              } finally {
                wait(false);
              }
            }}
          >
            {busy ? "Đang tạo tệp…" : "Xác nhận tải Excel"}
          </Button>
        </Dialog>
      )}
    </div>
  );
}
