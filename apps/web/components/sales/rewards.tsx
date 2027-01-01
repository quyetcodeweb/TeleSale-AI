import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { BadgeCheck, Plus, Target } from "lucide-react";
import { call, write } from "@/lib/api";
import { localTime, money, stamp, useCatalog, useReport } from "@/lib/sales";
import { Button } from "../ui/button";
import { Choice, Form, Waiting } from "./forms";

const metrics = {
  LEADS: "Cơ hội mới",
  INSTALLED: "Đã lắp đặt",
  VISITS: "Lượt ghé",
  PUBLISHED: "Bài đăng",
};
const stages = { REGISTERED: "Đăng ký", INSTALLED: "Lắp đặt" };
const states = {
  ESTIMATED: "Dự kiến",
  CONFIRMED: "Đã xác nhận",
  PAID: "Đã nhận",
  VOID: "Đã hủy",
};
const target = z.object({
  metric: z.enum(["LEADS", "INSTALLED", "VISITS", "PUBLISHED"]),
  targetValue: z.number(),
  version: z.number(),
});
const rule = z.object({
  id: z.uuid(),
  product: z.object({ name: z.string() }),
  qualifyingStatus: z.enum(["REGISTERED", "INSTALLED"]),
  effectiveFrom: z.string(),
  effectiveTo: z.string(),
  fixedAmountVnd: z.number(),
});
const entry = z.object({
  id: z.uuid(),
  version: z.number(),
  status: z.enum(["ESTIMATED", "CONFIRMED", "PAID", "VOID"]),
  amountVnd: z.number(),
  adjustmentVnd: z.number(),
  reason: z.string().nullable(),
  earnedAt: z.string(),
  ruleSnapshot: z.object({
    product: z.string(),
    qualifyingStatus: rule.shape.qualifyingStatus,
    from: z.string(),
    to: z.string(),
  }),
});
const date = (v: string) => v.slice(0, 10).split("-").reverse().join("/");
export function Rewards() {
  const today = localTime().slice(0, 10);
  const [month, setMonth] = useState(today.slice(0, 7)),
    [dialog, show] = useState(""),
    [metric, choose] = useState<keyof typeof metrics>("LEADS");
  const last = month
    ? new Date(Date.parse(month + "-01") + 32 * 86400000)
    : new Date();
  last.setUTCDate(0);
  const stats = useReport(
    month + "-01",
    last.toISOString().slice(0, 10),
    "",
    "",
  );
  const catalog = useCatalog();
  const query = useQuery({
    queryKey: ["sales", "rewards", month],
    queryFn: async () => {
      const [targets, rules, entries] = await Promise.all([
        call("/kpi-targets?month=" + month),
        call("/commission-rules"),
        call("/commissions?month=" + month),
      ]);
      return {
        targets: target.array().parse(targets),
        rules: rule.array().parse(rules),
        entries: entry.array().parse(entries),
      };
    },
  });
  if (
    !query.data ||
    query.error ||
    stats.error ||
    !stats.data ||
    catalog.error ||
    !catalog.data
  )
    return <Waiting error={query.error ?? stats.error ?? catalog.error} />;
  const { targets, rules, entries } = query.data;
  const { leads, installed, visits, published } = stats.data;
  const values = {
    LEADS: leads,
    INSTALLED: installed,
    VISITS: visits,
    PUBLISHED: published,
  };
  const products = catalog.data.products.filter((p) => p.active);
  const current = targets.find((t) => t.metric === metric);
  const selected = entries.find((e) => e.id === dialog);
  const close = () => show("");
  return (
    <>
      <section className="box summary">
        <div className="sales-bar">
          <h2>Mục tiêu tháng</h2>
          <input
            type="month"
            className="m6-month"
            aria-label="Tháng đối soát"
            min="2000-01"
            max="2099-12"
            value={month}
            onChange={(e) => {
              if (/^20\d\d-(0[1-9]|1[0-2])$/.test(e.target.value))
                setMonth(e.target.value);
            }}
          />
        </div>
        <div className="m6-targets">
          {(Object.keys(metrics) as (keyof typeof metrics)[]).map((key) => {
            const goal = targets.find((p) => p.metric === key)?.targetValue;
            return (
              <button
                key={key}
                onClick={() => {
                  choose(key);
                  show("goal");
                }}
              >
                <span>
                  <Target size={16} />
                  {metrics[key]}
                </span>
                <strong>
                  {values[key]} <small>/ {goal ?? "Đặt mục tiêu"}</small>
                </strong>
                {goal ? (
                  <progress
                    max={goal}
                    value={Math.min(values[key], goal)}
                    aria-label={metrics[key]}
                  />
                ) : (
                  <small>
                    {goal === 0 ? "Mục tiêu bằng 0" : "Chạm để thiết lập"}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      </section>
      <section className="m6-hero">
        <div className="m6-kicker">
          <BadgeCheck size={18} /> ĐỐI SOÁT CÁ NHÂN
        </div>
        <h2>Hoa hồng tháng {month.slice(-2)}</h2>
        <div className="m6-totals">
          {(["ESTIMATED", "CONFIRMED", "PAID"] as const).map((status) => (
            <div key={status}>
              <small>{states[status]}</small>
              <b>
                {money(
                  entries
                    .filter((e) => e.status === status)
                    .reduce((sum, e) => sum + e.amountVnd + e.adjustmentVnd, 0),
                )}
              </b>
            </div>
          ))}
        </div>
        <p>
          Các khoản theo tháng phát sinh, tách riêng từng trạng thái. Chỉ để tự
          đối soát, không phải bảng lương FPT.
        </p>
      </section>
      <section className="box">
        <h2>Khoản phát sinh · {entries.length}</h2>
        {!entries.length && (
          <p>
            Chưa có khoản nào. Đặt quy tắc trước khi xác nhận đăng ký hoặc lắp
            đặt.
          </p>
        )}
        {entries.map((e) => (
          <div className="sale-row" key={e.id}>
            <span>
              <b>
                {e.ruleSnapshot.product} ·{" "}
                {money(e.amountVnd + e.adjustmentVnd)}
              </b>
              <small>
                {stages[e.ruleSnapshot.qualifyingStatus]} · {stamp(e.earnedAt)}{" "}
                · {states[e.status]}
              </small>
              <details>
                <summary>Quy tắc khi ghi nhận</summary>
                {date(e.ruleSnapshot.from)} – {date(e.ruleSnapshot.to)} ·{" "}
                {money(e.amountVnd)}
                {e.reason && (
                  <p>
                    {e.reason} · {money(e.adjustmentVnd)}
                  </p>
                )}
              </details>
            </span>
            {["ESTIMATED", "CONFIRMED"].includes(e.status) && (
              <Button variant="soft" onClick={() => show(e.id)}>
                Đối soát
              </Button>
            )}
          </div>
        ))}
      </section>
      <section className="box">
        <div className="sales-bar">
          <h2>Quy tắc</h2>
          <Button disabled={!products.length} onClick={() => show("rule")}>
            <Plus size={17} />
            Thêm quy tắc
          </Button>
        </div>
        {!products.length && (
          <p>Thêm gói đang kinh doanh vào Kho kiến thức trước.</p>
        )}
        {rules.map((r) => (
          <div key={r.id} className="sale-row">
            <span>
              <b>
                {r.product.name} · {stages[r.qualifyingStatus]}
              </b>
              <small>
                {date(r.effectiveFrom)} – {date(r.effectiveTo)}
              </small>
            </span>
            <b>{money(r.fixedAmountVnd)}</b>
          </div>
        ))}
      </section>
      {dialog === "goal" && (
        <Form
          title={metrics[metric] + " · " + month}
          close={close}
          save={(f) =>
            write("/kpi-targets", {
              month,
              metric,
              baseVersion: current?.version ?? 0,
              targetValue: Number(f("target")),
            })
          }
        >
          <label>
            Chỉ tiêu
            <input
              required
              type="number"
              name="target"
              defaultValue={current?.targetValue}
              min={0}
              max={1000000000}
              inputMode="numeric"
            />
          </label>
        </Form>
      )}
      {dialog === "rule" && (
        <Form
          title="Quy tắc hoa hồng"
          close={close}
          save={(f) =>
            write("/commission-rules", {
              productId: f("product"),
              qualifyingStatus: f("stage"),
              effectiveFrom: f("start"),
              effectiveTo: f("end"),
              fixedAmountVnd: Number(f("amount")),
            })
          }
        >
          <Choice
            name="product"
            title="Gói dịch vụ"
            items={Object.fromEntries(products.map((p) => [p.id, p.name]))}
          />
          <Choice
            title="Ghi nhận khi"
            name="stage"
            items={stages}
            value="INSTALLED"
          />
          <label>
            Từ ngày
            <input type="date" name="start" required defaultValue={today} />
          </label>
          <label>
            Đến hết ngày
            <input type="date" name="end" required />
          </label>
          <label>
            Mức cố định (VND)
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={2000000000}
              name="amount"
              required
            />
          </label>
          <small>
            Áp dụng cho kết quả mới. Cùng gói và mốc ghi nhận phải có thời gian
            riêng. Tạo quy tắc cho cả hai mốc sẽ tính hai khoản.
          </small>
        </Form>
      )}
      {selected && (
        <Form
          title="Đối soát hoa hồng"
          close={close}
          save={(f) =>
            write(
              "/commissions/" + selected.id,
              {
                baseVersion: selected.version,
                status: f("status"),
                reason: f("reason").trim() || undefined,
                adjustmentVnd:
                  f("status") === "CONFIRMED" ? Number(f("adjust")) : undefined,
              },
              "PATCH",
            )
          }
        >
          <p>
            {selected.ruleSnapshot.product} ·{" "}
            {money(selected.amountVnd + selected.adjustmentVnd)}
          </p>
          <Choice
            title="Thao tác"
            name="status"
            items={
              selected.status === "ESTIMATED"
                ? { CONFIRMED: "Xác nhận", VOID: "Hủy khoản" }
                : { PAID: "Đã nhận", VOID: "Hủy khoản" }
            }
          />
          {selected.status === "ESTIMATED" && (
            <label>
              Điều chỉnh tăng hoặc giảm (VND)
              <input
                type="number"
                name="adjust"
                min={-selected.amountVnd}
                max={2000000000}
                defaultValue={0}
              />
            </label>
          )}
          <label>
            Lý do khi điều chỉnh hoặc hủy
            <input
              name="reason"
              minLength={3}
              maxLength={120}
              placeholder="Không ghi thông tin khách"
            />
          </label>
        </Form>
      )}
    </>
  );
}
