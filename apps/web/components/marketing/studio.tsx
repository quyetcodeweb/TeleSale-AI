import { useState } from "react";
import {
  ImagePlus,
  Plus,
  CalendarDays,
  Feather,
  ArrowUpRight,
  ChevronRight,
  ShieldCheck,
  UsersRound,
  Download,
  Trash2,
  MessageCircle,
} from "lucide-react";
import { Button } from "../ui/button";
import { Choice, Form, iso } from "../sales/forms";
import { write, feedback } from "@/lib/api";
import { useSave, stamp, localTime, useCustomers } from "@/lib/sales";
import { platforms, states, download, notes, useStudio } from "@/lib/marketing";
import { StudioSheet, type Sheet } from "./forms";
import { ChannelStatus } from "./channel-status";
import { Review } from "./review";
const tabs = ["Bài viết", "Lịch", "Kênh", "Chiến dịch", "Ảnh"];
export function Marketing() {
  const { data, error, isPending } = useStudio();
  const [tab, change] = useState(tabs[0]);
  const [sheet, show] = useState<Sheet>();
  const [inspect, open] = useState("");
  const [filter, select] = useState("");
  const save = useSave();
  if (isPending) return <p role="status">Đang mở Marketing…</p>;
  if (!data || error) return <p role="alert">{feedback(error)}</p>;
  const current = data.posts.find((p) => p.id === inspect);
  const posts = data.posts.filter((p) => !filter || p.state === filter);
  const calendar = posts
    .filter((p) => p.plannedAt && p.state !== "CANCELLED")
    .sort((a, b) => a.plannedAt!.localeCompare(b.plannedAt!));
  const due = data.posts.filter((p) => p.state === "PENDING_APPROVAL").length;
  const first = !data.accounts.length;
  function remove(path: string, id: string, version: number) {
    if (window.confirm("Xóa mục này? Các bài liên quan sẽ cần kiểm tra lại."))
      save.mutate(() =>
        write(path + "/" + id, { baseVersion: version }, "DELETE"),
      );
  }
  return (
    <div className="sales studio reveal">
      <section className="studio-banner">
        <div className="studio-badge">
          <Feather size={16} /> Soạn bài
        </div>
        <h2>
          {first
            ? "Tạo kênh đầu tiên"
            : due
              ? due + " bài chờ duyệt"
              : "Soạn nội dung mới"}
        </h2>
        <p>
          {first
            ? "Chọn nền tảng và giọng văn để bắt đầu."
            : "Mỗi bài cần anh duyệt và tự đăng."}
        </p>
        <Button onClick={() => show({ type: first ? "channel" : "compose" })}>
          <Plus size={18} />
          {first ? "Thêm kênh" : "Soạn bài"}
        </Button>
        <div className="studio-art" aria-hidden="true">
          <div />
          <div>
            <Feather size={30} />
            <i />
            <i />
          </div>
        </div>
      </section>
      <div className="studio-tabs" aria-label="Quản lý nội dung">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              change(t);
              select("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <section className="box studio-body" key={tab}>
        {(tab === "Bài viết" || tab === "Lịch") && (
          <>
            <div className="sales-bar">
              <h2>{tab === "Lịch" ? "Lịch thủ công" : "Danh sách bài"}</h2>
              <select
                aria-label="Trạng thái bài"
                value={filter}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Tất cả</option>
                {Object.entries(states).map(([k, s]) => (
                  <option key={k} value={k}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            {tab === "Lịch" && (
              <p>
                Giờ Việt Nam · Mở ứng dụng để xem bài đến hạn. Không tự đăng.
              </p>
            )}
            {!(tab === "Lịch" ? calendar : posts).length && (
              <div className="studio-empty">
                <CalendarDays />
                <b>
                  {tab === "Lịch"
                    ? "Chưa có lịch hẹn đăng"
                    : "Chưa có bài phù hợp"}
                </b>
                <p>
                  {first
                    ? "Thêm kênh thủ công để tạo bài viết."
                    : "Bài đã lưu sẽ xuất hiện theo trạng thái đã chọn."}
                </p>
              </div>
            )}
            {(tab === "Lịch" ? calendar : posts).map((p) => (
              <button
                className="sale-row"
                key={p.id}
                onClick={() => open(p.id)}
              >
                <span>
                  <b>
                    {p.account.nickname} ·{" "}
                    {p.group?.groupName ?? platforms[p.account.platform]}
                  </b>
                  <span className="post-line">
                    {p.postVersion.normalizedContent}
                  </span>
                  <small>
                    {p.plannedAt ? stamp(p.plannedAt) : "Chưa hẹn giờ"} · Bản{" "}
                    {p.postVersion.versionNo}
                  </small>
                </span>
                <em
                  className={
                    p.state === "PUBLISHED"
                      ? "confirmed"
                      : p.stale
                        ? "blocked"
                        : ""
                  }
                >
                  {p.state === "PUBLISHED"
                    ? states[p.state]
                    : p.stale
                      ? "Duyệt lại"
                      : states[p.state]}
                </em>
              </button>
            ))}
          </>
        )}
        {tab === "Kênh" && (
          <>
            <div className="sales-bar">
              <h2>Hồ sơ thủ công</h2>
              <Button variant="soft" onClick={() => show({ type: "channel" })}>
                Thêm kênh
              </Button>
            </div>
            <p>Không liên kết OAuth hoặc đọc dữ liệu mạng xã hội.</p>
            <ChannelStatus />
            {data.accounts.map((a) => (
              <div className="studio-line" key={a.id}>
                <button
                  className="sale-row"
                  onClick={() => show({ type: "channel", row: a })}
                >
                  <UsersRound size={18} />
                  <span>
                    <b>{a.nickname}</b>
                    <small>
                      {platforms[a.platform]} · {a.postingLimit} bài/ngày
                    </small>
                  </span>
                  <ChevronRight size={17} />
                </button>
                <button
                  aria-label={"Xóa " + a.nickname}
                  className="icon-button"
                  onClick={() => remove("/social-accounts", a.id, a.version)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            {data.accounts.some((a) => a.platform === "FACEBOOK_GROUP") && (
              <Button variant="soft" onClick={() => show({ type: "group" })}>
                Thêm nhóm
              </Button>
            )}
            {data.groups.map((g) => (
              <div key={g.id} className="studio-line">
                <button
                  className="sale-row"
                  onClick={() => show({ type: "group", row: g })}
                >
                  <span>
                    <b>{g.groupName}</b>
                    <small>{g.postingLimit} bài/ngày</small>
                  </span>
                  <ChevronRight />
                </button>
                <button
                  aria-label={"Xóa " + g.groupName}
                  className="icon-button"
                  onClick={() => remove("/social-groups", g.id, g.version)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </>
        )}
        {tab === "Chiến dịch" && (
          <>
            <div className="sales-bar">
              <h2>Chiến dịch</h2>
              <Button variant="soft" onClick={() => show({ type: "campaign" })}>
                Tạo chiến dịch
              </Button>
            </div>
            <p>Gom các bài cùng mục tiêu trong một khoảng thời gian.</p>
            {data.campaigns.map((c) => (
              <button
                className="sale-row"
                key={c.id}
                onClick={() => show({ type: "campaign", row: c })}
              >
                <span>
                  <b>{c.name}</b>
                  <small>
                    {stamp(c.startAt)} – {stamp(c.endAt)}
                  </small>
                </span>
                <em>{c.active ? "Đang bật" : "Đã tắt"}</em>
              </button>
            ))}
          </>
        )}
        {tab === "Ảnh" && (
          <>
            <div className="sales-bar">
              <h2>Thư viện ảnh</h2>
              <Button variant="soft" onClick={() => show({ type: "image" })}>
                <ImagePlus size={17} />
                Thêm ảnh
              </Button>
            </div>
            <p>
              Đã dùng{" "}
              {(data.images.reduce((n, i) => n + i.bytes, 0) / 1048576).toFixed(
                2,
              )}{" "}
              / 10 MB · Liên kết tải hết hạn sau một phút.
            </p>
            {data.images.map((i) => (
              <div key={i.id} className="studio-line">
                <button
                  className="sale-row"
                  onClick={() => save.mutate(() => download(i.id))}
                >
                  <Download size={18} />
                  <span>
                    <b>
                      {i.tag} · {i.sha256.slice(0, 8)}
                    </b>
                    <small>
                      {i.classification === "PRIVATE"
                        ? "Riêng tư"
                        : "Dùng cho bài viết"}{" "}
                      · {Math.ceil(i.bytes / 1024)} KB
                    </small>
                  </span>
                </button>
                <button
                  aria-label="Xóa ảnh"
                  className="icon-button"
                  onClick={() => remove("/media", i.id, i.version)}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </>
        )}
      </section>
      <section className="box studio-control">
        <div>
          <b>
            <ShieldCheck size={18} /> Bàn giao thủ công
          </b>
          <p>
            {data.enabled
              ? "Chỉ cho phép bản đã duyệt. Khóa sẽ thu hồi các phê duyệt chưa hoàn tất."
              : "Đang khóa. Anh vẫn có thể soạn và đưa bài vào chờ duyệt."}
          </p>
        </div>
        <Button
          variant="soft"
          disabled={save.isPending}
          onClick={() => {
            if (
              window.confirm(
                data.enabled
                  ? "Khóa bàn giao và thu hồi các phê duyệt đang chờ?"
                  : "Cho phép nhận bài đã duyệt để đăng thủ công? Ứng dụng không tự đăng bài.",
              )
            )
              save.mutate(() =>
                write("/settings/manual", { enabled: !data.enabled }),
              );
          }}
        >
          {data.enabled ? "Khóa bàn giao" : "Bật bàn giao thủ công"}
        </Button>
      </section>
      {save.error && <p role="alert">{feedback(save.error)}</p>}
      {current && !sheet && (
        <Review
          key={current.id + "-" + current.version + current.approvalDigest}
          row={current}
          enabled={data.enabled}
          close={() => open((id) => (id === current.id ? "" : id))}
          show={(s) => {
            open("");
            show(s);
          }}
        />
      )}
      {sheet && (
        <StudioSheet data={data} sheet={sheet} close={() => show(undefined)} />
      )}
    </div>
  );
}
export function Inbox() {
  const { data, error } = useStudio(true),
    crm = useCustomers(),
    save = useSave();
  const [adding, show] = useState(false);
  if (error || crm.error)
    return <p role="alert">{feedback(error ?? crm.error)}</p>;
  if (!data || !crm.data) return <p>Đang mở hộp thư…</p>;
  const leads = crm.data.opportunities.filter(
    (x) =>
      x.contact.contactMethod === "CHAT" &&
      !x.contact.doNotContact &&
      !["CANCELLED", "LOST"].includes(x.stage),
  );
  const canAdd = data.accounts.length > 0 && leads.length > 0;
  return (
    <div className="sales studio reveal">
      <section className="box studio-body">
        <div className="sales-bar">
          <h2>Nhắc trả lời</h2>
          <Button variant="soft" disabled={!canAdd} onClick={() => show(true)}>
            <Plus size={16} />
            Tạo nhắc
          </Button>
        </div>
        <p>Chỉ ghi việc cần làm. Không đọc hội thoại hoặc gửi tin nhắn.</p>
        {!canAdd && (
          <p>Cần hồ sơ kênh và cơ hội có đồng ý liên hệ bằng tin nhắn.</p>
        )}
        {!data.replies.length && (
          <div className="studio-empty">
            <MessageCircle />
            <b>Không còn việc chờ trả lời</b>
          </div>
        )}
        {data.replies.map((r) => (
          <article className="preview" key={r.id}>
            <b>
              {r.lead.contact.fixtureName} · {r.account.nickname}
            </b>
            <p>
              {notes[r.note]} · {stamp(r.dueAt)}
            </p>
            <div className="sales-actions">
              <Button variant="soft" asChild>
                <a href={r.account.profileUrl} rel="noreferrer" target="_blank">
                  Mở kênh
                  <ArrowUpRight size={16} />
                </a>
              </Button>
              <Button
                disabled={save.isPending}
                onClick={() =>
                  save.mutate(() =>
                    write(
                      "/inbox/tasks/" + r.id,
                      { baseVersion: r.version, status: "DONE" },
                      "PATCH",
                    ),
                  )
                }
              >
                Hoàn tất
              </Button>
            </div>
          </article>
        ))}
        {save.error && <p role="alert">{feedback(save.error)}</p>}
      </section>
      {adding && (
        <Form
          title="Tạo nhắc"
          close={() => show(false)}
          save={(f) =>
            write("/inbox/tasks", {
              accountId: f("channel"),
              leadId: f("lead"),
              note: f("note"),
              dueAt: iso(f("time")),
            })
          }
        >
          <Choice
            name="channel"
            title="Kênh"
            items={Object.fromEntries(
              data.accounts.map((a) => [a.id, a.nickname]),
            )}
          />
          <Choice
            name="lead"
            title="Cơ hội"
            items={Object.fromEntries(
              leads.map((l) => [
                l.id,
                l.contact.fixtureName + " · " + l.serviceInterest,
              ]),
            )}
          />
          <Choice name="note" title="Lý do" items={notes} />
          <label>
            Thời gian · giờ Việt Nam
            <input
              name="time"
              type="datetime-local"
              required
              defaultValue={localTime(Date.now() + 3600000)}
            />
          </label>
        </Form>
      )}
    </div>
  );
}
