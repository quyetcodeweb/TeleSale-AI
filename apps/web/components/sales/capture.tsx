import Image from "next/image";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  Copy,
  Download,
  ExternalLink,
  Inbox,
  QrCode,
  RefreshCw,
  Share2,
} from "lucide-react";
import { call, write, feedback } from "@/lib/api";
import { list, services, stamp, useSave } from "@/lib/sales";
import { Button } from "../ui/button";
import { Dialog } from "../common";
import { Choice, Form, Waiting } from "./forms";
const channels = {
  LANDING: "Trang tư vấn",
  SOCIAL: "Mạng xã hội",
  FIELD: "Thị trường",
  REFERRAL: "Giới thiệu",
};
const regions = { NORTH: "Miền Bắc", CENTRAL: "Miền Trung", SOUTH: "Miền Nam" };
const campaign = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  startAt: z.string(),
  endAt: z.string(),
});
const origin = z.object({
  channel: z.enum(["LANDING", "SOCIAL", "FIELD", "REFERRAL"]),
  campaign: z.object({ name: z.string() }).nullable(),
  referral: z.object({ label: z.string() }).nullable(),
});
const link = origin.extend({
  id: z.uuid(),
  version: z.number(),
  active: z.boolean(),
  url: z.url({ protocol: /^https$/ }),
  _count: z.object({ submissions: z.number(), leads: z.number() }),
});
const pending = z.object({
  id: z.uuid(),
  version: z.number(),
  name: z.string(),
  phone: z.string(),
  service: z.enum(["INTERNET", "TV", "CAMERA"]),
  region: z.enum(["NORTH", "CENTRAL", "SOUTH"]),
  createdAt: z.string(),
  link: origin,
  duplicate: z
    .object({
      id: z.uuid(),
      fixtureName: z.string(),
      doNotContact: z.boolean(),
      contactMethod: z.string(),
    })
    .optional(),
});
function title(item: z.infer<typeof origin>) {
  return [channels[item.channel], item.campaign?.name, item.referral?.label]
    .filter(Boolean)
    .join(" · ");
}
export function Capture({ open }: { open: (id: string) => void }) {
  const [creating, set] = useState<"standard" | "referral">(),
    [selected, select] = useState(""),
    [tab, setTab] = useState("links"),
    [note, notify] = useState("");
  const mutation = useSave();
  const data = useQuery({
    queryKey: ["sales", "capture"],
    queryFn: async () => {
      const [links, requests, plans] = await Promise.all([
        call("/tracking-links").then((v) => link.array().parse(v)),
        call("/submissions").then((v) => pending.array().parse(v)),
        list("/campaigns", campaign),
      ]);
      return { links, requests, plans };
    },
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
  });
  if (data.error)
    return (
      <section className="box mt-6">
        <h2>Chưa mở nhận yêu cầu</h2>
        <p>Chạy chế độ thử M6 trên máy rồi tải lại trang.</p>
        <Button variant="soft" onClick={() => void data.refetch()}>
          Thử lại
        </Button>
      </section>
    );
  if (!data.data) return <Waiting error={data.error} />;
  const { links, requests, plans } = data.data;
  const chosen = links.find((l) => l.id === selected && l.active);
  const qr = "/api/v1/tracking-links/" + selected + "/qr";
  const created = (v: unknown) => {
    select(z.object({ id: z.uuid() }).parse(v).id);
    setTab("links");
    notify("");
  };
  return (
    <div className="sales reveal">
      <section className="m6-hero">
        <div className="m6-kicker">
          <QrCode size={19} /> THU HÚT KHÁCH HÀNG
        </div>
        <h2>Một mã cho từng nguồn</h2>
        <p>
          Người quan tâm tự đăng ký. Bạn duyệt từng yêu cầu trước khi tạo cơ
          hội.
        </p>
        <div className="sales-actions">
          <Button onClick={() => set("standard")}>
            <QrCode size={18} />
            Tạo mã QR
          </Button>
          <Button variant="soft" onClick={() => set("referral")}>
            <Share2 size={18} />
            Tạo liên kết giới thiệu
          </Button>
        </div>
      </section>
      <div className="m6-notice">
        Chỉ thử trên máy này. Mã QR trỏ đến localhost. Cần ưu đãi còn hạn đã xác
        minh và duyệt công khai trong Kho kiến thức.
      </div>
      <div className="sales-bar">
        <div className="facets">
          <button
            aria-pressed={tab === "links"}
            onClick={() => setTab("links")}
          >
            Liên kết · {links.length}
          </button>
          <button
            aria-pressed={tab === "review"}
            onClick={() => setTab("review")}
          >
            Chờ duyệt · {requests.length}
          </button>
        </div>
        <button
          className="icon-button"
          aria-label="Cập nhật yêu cầu"
          onClick={() => void data.refetch()}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {mutation.error && <p role="alert">{feedback(mutation.error)}</p>}
      {tab === "links" ? (
        <section className="box">
          {!links.length && (
            <div className="m6-empty">
              <QrCode size={34} />
              <b>Chưa có mã nào</b>Hãy tạo mã cho kênh đầu tiên.
            </div>
          )}
          {links.map((l) => (
            <div className="sale-row" key={l.id}>
              <span>
                <b>{title(l)}</b>
                <small>
                  {l._count.submissions} yêu cầu · {l._count.leads} cơ hội
                </small>
              </span>
              {l.active && (
                <Button
                  variant="soft"
                  onClick={() => {
                    select(l.id);
                    notify("");
                  }}
                >
                  QR
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate(() =>
                    write(
                      "/tracking-links/" + l.id,
                      { active: !l.active, baseVersion: l.version },
                      "PATCH",
                    ),
                  )
                }
              >
                {l.active ? "Tắt" : "Bật lại"}
              </Button>
            </div>
          ))}
        </section>
      ) : (
        <>
          {!requests.length && (
            <div className="box m6-empty">
              <Inbox />
              Đã xử lý hết yêu cầu.
            </div>
          )}
          {requests.map((p) => {
            const dup = p.duplicate,
              blocked =
                dup && (dup.doNotContact || dup.contactMethod !== "CALL");
            const decide = (accept: boolean) =>
              mutation.mutate(
                () =>
                  write(
                    "/submissions/" + p.id,
                    {
                      decision: accept ? (dup ? "LINK" : "ACCEPT") : "REJECT",
                      contactId: accept ? dup?.id : undefined,
                      baseVersion: p.version,
                    },
                    "PATCH",
                  ),
                {
                  onSuccess: (v) => {
                    if (accept)
                      open(z.object({ leadId: z.uuid() }).parse(v).leadId);
                  },
                },
              );
            return (
              <section key={p.id} className="box summary">
                <small>
                  {stamp(p.createdAt)} · {title(p.link)}
                </small>
                <h2>
                  {p.name} · {p.phone}
                </h2>
                <p>
                  {services[p.service]} · {regions[p.region]} · Đã đồng ý gọi tư
                  vấn
                </p>
                {dup && (
                  <div className="m6-notice">
                    {blocked
                      ? "Đã từ chối hoặc không cho phép gọi. Không thể tạo cơ hội."
                      : "Trùng số với " +
                        dup.fixtureName +
                        ". Giữ nguyên hồ sơ hiện có."}
                  </div>
                )}
                <div className="sales-actions">
                  <Button
                    disabled={mutation.isPending || !!blocked}
                    onClick={() => decide(true)}
                  >
                    {dup ? "Gắn vào hồ sơ" : "Nhận tư vấn"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={mutation.isPending}
                    onClick={() => decide(false)}
                  >
                    Từ chối
                  </Button>
                </div>
              </section>
            );
          })}
        </>
      )}
      {creating && (
        <Form
          title={creating === "referral" ? "Liên kết giới thiệu" : "Tạo mã QR"}
          close={() => set(undefined)}
          submit="Tạo liên kết"
          after={created}
          save={(f) =>
            creating === "referral"
              ? write("/referral-links", {
                  label: f("label"),
                  campaignId: f("campaign") || undefined,
                })
              : write("/tracking-links", {
                  channel: f("channel"),
                  campaignId: f("campaign") || undefined,
                })
          }
        >
          {creating === "referral" ? (
            <>
              <label>
                Mã nhóm giới thiệu
                <input
                  name="label"
                  required
                  pattern="GT-[A-Z0-9]{1,12}"
                  maxLength={15}
                  placeholder="GT-A01"
                />
              </label>
              <small>
                Chỉ đặt mã nhóm. Không nhập thông tin của người khác.
              </small>
            </>
          ) : (
            <Choice
              title="Nguồn"
              name="channel"
              items={{
                LANDING: channels.LANDING,
                SOCIAL: channels.SOCIAL,
                FIELD: channels.FIELD,
              }}
            />
          )}
          <label>
            Chiến dịch
            <select name="campaign">
              <option value="">Không gắn chiến dịch</option>
              {plans
                .filter((p) => p.active && Date.parse(p.endAt) > Date.now())
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <small>
            Liên kết theo chiến dịch chỉ nhận yêu cầu trong thời gian hoạt động.
          </small>
        </Form>
      )}
      {chosen && (
        <Dialog title={title(chosen)} close={() => select("")}>
          <div className="qr-view">
            <Image
              unoptimized
              src={qr}
              width={232}
              height={232}
              alt="Mã QR trang tư vấn"
            />
            <code>{chosen.url}</code>
          </div>
          <div className="sales-actions">
            <Button asChild>
              <a href={chosen.url} target="_blank" rel="noreferrer">
                <ExternalLink size={17} />
                Mở trang tư vấn
              </a>
            </Button>
            <Button
              variant="soft"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(chosen.url);
                  notify("Đã sao chép");
                } catch {
                  notify("Hãy chọn và sao chép liên kết phía trên.");
                }
              }}
            >
              <Copy size={16} />
              Sao chép
            </Button>
            <Button variant="soft" asChild>
              <a href={qr} download="tu-van.png">
                <Download size={16} />
                Tải QR
              </a>
            </Button>
          </div>
          <p role="status">{note}</p>
        </Dialog>
      )}
    </div>
  );
}
