import { useState } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  MessagesSquare,
  ArrowRight,
} from "lucide-react";
import { Button } from "../ui/button";
import { Dialog } from "../common";
import { write } from "@/lib/api";
import {
  channels,
  localTime,
  stamp,
  services,
  sources,
  stages,
  outcomes,
  valid,
  money,
  useLead,
  useCatalog,
} from "@/lib/sales";
import { Form, Choice, Waiting, TaskActions, iso, Tick } from "./forms";
export function Opportunity({
  id,
  back,
  catalog,
}: {
  id: string;
  back: () => void;
  catalog: () => void;
}) {
  const [pane, set] = useState("");
  const [stage, choose] = useState("");
  const detail = useLead(id);
  const products = useCatalog();
  const close = () => set("");
  const lead = detail.data;
  if (!lead || detail.error)
    return (
      <>
        <Button onClick={back}>Quay lại</Button>
        <Waiting error={detail.error} />
      </>
    );
  const { contact, version, serviceInterest, followUps } = lead;
  const channel = contact.contactMethod;
  const canCall =
    !contact.doNotContact && !["LOST", "CANCELLED"].includes(lead.stage);
  const task = followUps.find((t) => t.id === pane && t.status === "OPEN");
  const options = (products.data?.products ?? [])
    .filter((p) => p.active && p.serviceType === serviceInterest)
    .flatMap((p) =>
      p.offers.filter(valid).map((o) => ({
        ...o,
        label:
          p.name +
          " · " +
          money(o.priceVnd) +
          " · " +
          (o.regionScope === "ALL" ? "Mọi vùng" : "Vùng " + o.regionScope),
      })),
    );
  const timeline = [
    ...lead.events.map((e) => ({
      time: e.occurredAt,
      label:
        (e.reasonCode === "CORRECTION" ? "Điều chỉnh · " : "") +
        stages[e.toStage],
    })),
    ...lead.interactions.map((e) => ({
      time: e.happenedAt,
      label: channels[e.kind] + " · " + outcomes[e.outcome],
    })),
  ].sort((a, b) => b.time.localeCompare(a.time));
  const lp = "/leads/" + id;
  const choices = Object.entries(stages).filter(
    ([k]) =>
      k !== lead.stage &&
      (k !== "INSTALLED" || lead.stage === "REGISTERED") &&
      (k !== "AFTER_SALES" || lead.stage === "INSTALLED"),
  );
  const correction =
    Object.keys(stages).indexOf(stage) <
    Object.keys(stages).indexOf(lead.stage);
  return (
    <div className="sales reveal">
      <Button variant="ghost" className="justify-self-start" onClick={back}>
        <ArrowLeft size={18} />
        Quay lại
      </Button>
      <section className="box summary">
        <p>
          {contact.fixtureName} · {sources[lead.sourceType]}
        </p>
        <div className="sales-bar">
          <h2>{services[serviceInterest]}</h2>
          <em>{stages[lead.stage]}</em>
        </div>
        {lead.sales[0] && lead.sales[0].status !== "CANCELLED" && (
          <p>Giá tại đăng ký · {money(lead.sales[0].priceVnd)}</p>
        )}
        {lead.score > 0 && (
          <p>
            Ưu tiên {lead.score}/100 · {lead.reasons.join(" · ")}
          </p>
        )}
        {contact.doNotContact ? (
          <p className="blocked">Đã rút đồng ý tư vấn</p>
        ) : (
          <div className="sales-actions">
            <Button
              onClick={() => {
                const flow = Object.keys(stages);
                const next = flow[flow.indexOf(lead.stage) + 1];
                choose(
                  next &&
                    !["LOST", "CANCELLED"].includes(next) &&
                    choices.some(([k]) => k === next)
                    ? next
                    : "",
                );
                set("stage");
              }}
            >
              Đổi giai đoạn
              <ArrowRight size={17} />
            </Button>
            {canCall && (
              <>
                <Button variant="soft" onClick={() => set("task")}>
                  <CalendarPlus size={18} />
                  Đặt hẹn
                </Button>
                <Button variant="soft" onClick={() => set("log")}>
                  <MessagesSquare size={18} />
                  Ghi trao đổi
                </Button>
                <Button variant="ghost" onClick={() => set("edit")}>
                  Sửa nhu cầu
                </Button>
              </>
            )}
          </div>
        )}
      </section>
      <section className="box">
        <h2>Lịch chăm sóc</h2>
        {!followUps.length && <p>Chưa có lịch hẹn.</p>}
        {followUps.map((t) => (
          <button
            key={t.id}
            className="sale-row"
            disabled={!canCall || t.status !== "OPEN"}
            onClick={() => set(t.id)}
          >
            <span>
              <b>{stamp(t.dueAt)}</b>
              <small>{channels[t.channel]}</small>
            </span>
            <em>
              {t.status === "OPEN"
                ? Date.parse(t.dueAt) < Date.now()
                  ? "Quá hạn"
                  : "Xử lý"
                : t.status === "DONE"
                  ? "Đã xong"
                  : "Đã hủy"}
            </em>
          </button>
        ))}
      </section>
      <section className="box">
        <h2>Lịch sử</h2>
        {timeline.map((e, i) => (
          <div key={i} className="sale-row">
            <span>
              <b>{e.label}</b>
              <small>{stamp(e.time)}</small>
            </span>
          </div>
        ))}
      </section>
      {task && (
        <Dialog title={stamp(task.dueAt)} close={close}>
          <TaskActions task={task} close={close} />
        </Dialog>
      )}
      {pane === "task" && (
        <Form
          title="Đặt lịch hẹn"
          close={close}
          save={(f) =>
            write("/follow-ups", { leadId: id, channel, dueAt: iso(f("when")) })
          }
        >
          <p>
            {contact.fixtureName} · {channels[channel]}
          </p>
          <label>
            Ngày giờ Việt Nam
            <input
              name="when"
              type="datetime-local"
              required
              defaultValue={localTime(Date.now() + 3600000)}
            />
          </label>
        </Form>
      )}
      {pane === "log" && (
        <Form
          title="Ghi trao đổi"
          close={close}
          save={(f) =>
            write(lp + "/interactions", {
              kind: channel,
              outcome: f("outcome"),
              baseVersion: version,
            })
          }
        >
          <p>{channels[channel]} · Chỉ lưu kết quả trao đổi.</p>
          <Choice name="outcome" title="Kết quả" items={outcomes} />
        </Form>
      )}
      {pane === "edit" && (
        <Form
          title="Sửa nhu cầu"
          close={close}
          save={(f) =>
            write(
              lp,
              {
                serviceInterest: f("service"),
                urgent: !!f("urgent"),
                requested: !!f("requested"),
                baseVersion: version,
              },
              "PATCH",
            )
          }
        >
          <Choice
            name="service"
            title="Dịch vụ"
            items={services}
            value={serviceInterest}
          />
          <Tick name="urgent" title="Cần sử dụng ngay" checked={lead.urgent} />
          <Tick
            name="requested"
            title="Yêu cầu tư vấn"
            checked={lead.requested}
          />
        </Form>
      )}
      {pane === "stage" && (
        <Form
          title="Đổi giai đoạn"
          close={close}
          submit="Xác nhận"
          save={(f) => {
            const offer = options.find((o) => o.id === f("offer"));
            return write(lp + "/stage", {
              baseVersion: version,
              stage,
              reasonCode: correction ? "CORRECTION" : "PROGRESS",
              offerId: offer?.id,
              offerVersion: offer?.version,
            });
          }}
        >
          <label>
            Giai đoạn mới
            <select
              required
              value={stage}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="" disabled>
                Chọn giai đoạn
              </option>
              {choices.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {stage === "REGISTERED" && (
            <>
              {!options.length && (
                <>
                  <p>
                    Chưa có gói {services[serviceInterest]} đã xác minh còn hạn.
                  </p>
                  <Button type="button" variant="soft" onClick={catalog}>
                    Mở kho kiến thức
                  </Button>
                </>
              )}
              <Choice
                name="offer"
                title="Gói áp dụng"
                items={Object.fromEntries(options.map((o) => [o.id, o.label]))}
              />
            </>
          )}
          {["REGISTERED", "INSTALLED"].includes(stage) && (
            <Tick
              name="verified"
              required
              title="Tôi đã đối chiếu và xác nhận kết quả thực tế."
            />
          )}
          {correction && (
            <p>
              Thay đổi được lưu là điều chỉnh. Lùi khỏi giai đoạn chốt sẽ hủy
              kết quả hiện tại.
            </p>
          )}
          {["CANCELLED", "LOST"].includes(stage) && (
            <p>Các lịch hẹn đang mở sẽ bị hủy.</p>
          )}
        </Form>
      )}
    </div>
  );
}
