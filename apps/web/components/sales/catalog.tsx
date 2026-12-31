import { useState } from "react";
import { Plus, BookOpen, Package } from "lucide-react";
import { Button } from "../ui/button";
import { write } from "@/lib/api";
import {
  useCatalog,
  services,
  money,
  stamp,
  localTime,
  articles,
  valid,
  type Article,
  type Offer,
  type Product,
} from "@/lib/sales";
import { Choice, Form, Tick, Waiting, iso } from "./forms";

type Edit = {
  kind: "product" | "offer" | "article";
  product?: Product;
  offer?: Offer;
  article?: Article;
};
const sample = "https://example.invalid/sample/";
export function Catalog() {
  const { data, error } = useCatalog();
  const [edit, set] = useState<Edit>();
  const close = () => set(undefined);
  if (!data || error) return <Waiting error={error} />;
  const p = edit?.product,
    o = edit?.offer,
    a = edit?.article;
  return (
    <div className="sales reveal">
      <div className="sales-bar">
        <p>Giá và nguồn mô phỏng · Không dùng để báo giá thật</p>
        <Button onClick={() => set({ kind: "product" })}>
          <Plus size={17} />
          Thêm gói
        </Button>
      </div>
      {!data.products.length && (
        <section className="box quiet">
          <Package size={32} />
          <h2>Chưa có gói dịch vụ</h2>
          <p>Thêm gói mẫu, sau đó tạo ưu đãi còn hạn để thử chốt đăng ký.</p>
        </section>
      )}
      {data.products.map((product) => (
        <section key={product.id} className="box">
          <div className="sales-bar">
            <div>
              <h2>{product.name}</h2>
              <p>
                {services[product.serviceType]} ·{" "}
                {product.active ? "Đang dùng" : "Đã ngừng"}
              </p>
            </div>
            <Button
              variant="ghost"
              onClick={() => set({ kind: "product", product })}
            >
              Sửa gói
            </Button>
          </div>
          {product.offers.map((offer) => (
            <button
              className="sale-row"
              key={offer.id}
              onClick={() => set({ kind: "offer", offer, product })}
            >
              <span>
                <b>
                  {money(offer.priceVnd)} · phí {money(offer.setupFeeVnd)}
                </b>
                <small>
                  Đến {stamp(offer.validTo)} ·{" "}
                  {offer.terms === "MONTHLY" ? "Theo tháng" : "Trả trước"} ·{" "}
                  {offer.regionScope === "ALL"
                    ? "Mọi vùng"
                    : "Vùng " + offer.regionScope}
                </small>
              </span>
              <em>
                {product.active && valid(offer)
                  ? "Có thể chọn"
                  : "Chưa khả dụng"}
              </em>
            </button>
          ))}
          <Button
            className="mt-3"
            variant="soft"
            onClick={() => set({ kind: "offer", product })}
          >
            <Plus size={16} />
            Thêm ưu đãi
          </Button>
        </section>
      ))}
      <section className="box">
        <div className="sales-bar">
          <h2>Kiến thức</h2>
          <Button variant="soft" onClick={() => set({ kind: "article" })}>
            <BookOpen size={18} />
            Thêm mục
          </Button>
        </div>
        {data.knowledge.map((article) => (
          <button
            key={article.id}
            className="sale-row"
            onClick={() => set({ kind: "article", article })}
          >
            <span>
              <b>{articles[article.title]}</b>
              <small>{article.approvedExcerpt}</small>
              <small>
                {article.classification === "INTERNAL"
                  ? "Nội bộ"
                  : "Duyệt công khai"}{" "}
                ·{" "}
                {article.verifiedAt &&
                Date.parse(article.validUntil) > Date.now()
                  ? "Đã xác minh"
                  : "Chưa khả dụng"}
              </small>
            </span>
          </button>
        ))}
      </section>
      {edit?.kind === "product" && (
        <Form
          title={p ? "Sửa gói" : "Thêm gói mẫu"}
          close={close}
          save={(f) =>
            write(
              p ? "/products/" + p.id : "/products",
              {
                baseVersion: p?.version,
                name: "Gói mẫu " + f("code"),
                serviceType: p?.serviceType ?? f("kind"),
                active: !!f("active"),
              },
              p ? "PATCH" : "POST",
            )
          }
        >
          <label>
            Mã gói (chữ in hoa hoặc số)
            <input
              name="code"
              required
              pattern="[A-Z0-9]{1,6}"
              maxLength={6}
              defaultValue={p?.name.split(" ").at(-1)}
              placeholder="A1"
            />
          </label>
          {!p && <Choice title="Dịch vụ" name="kind" items={services} />}
          <Tick
            name="active"
            title="Đang sử dụng"
            checked={p?.active ?? true}
          />
        </Form>
      )}
      {edit?.kind === "offer" && p && (
        <Form
          title={p.name}
          close={close}
          save={(f) =>
            write(
              o ? "/offers/" + o.id : "/products/" + p.id + "/offers",
              {
                baseVersion: o?.version,
                publicSafe: !!f("publicSafe"),
                priceVnd: Number(f("price")),
                setupFeeVnd: Number(f("fee")),
                terms: f("terms"),
                regionScope: f("area"),
                validFrom: iso(f("from")),
                validTo: iso(f("to")),
                verified: !!f("verified"),
                sourceUrl: sample + f("source"),
              },
              o ? "PATCH" : "POST",
            )
          }
        >
          <label>
            Giá mẫu (VND)
            <input
              name="price"
              required
              type="number"
              min="0"
              max="2000000000"
              defaultValue={o?.priceVnd}
            />
          </label>
          <label>
            Phí lắp (VND)
            <input
              name="fee"
              required
              type="number"
              min="0"
              max="2000000000"
              defaultValue={o?.setupFeeVnd ?? 0}
            />
          </label>
          <Choice
            name="terms"
            title="Điều kiện"
            items={{ MONTHLY: "Theo tháng", PREPAID: "Trả trước" }}
            value={o?.terms}
          />
          <Choice
            name="area"
            title="Khu vực"
            items={{ ALL: "Mọi vùng", A: "Vùng A", B: "Vùng B" }}
            value={o?.regionScope}
          />
          <label>
            Bắt đầu
            <input
              type="datetime-local"
              name="from"
              required
              defaultValue={localTime(o ? Date.parse(o.validFrom) : Date.now())}
            />
          </label>
          <Tick
            name="publicSafe"
            title="Cho phép dùng ưu đãi mẫu đã xác minh trong bài viết"
            checked={!!o?.publicSafe}
          />
          <Verify item={o} until={o?.validTo} />
        </Form>
      )}
      {edit?.kind === "article" && (
        <Form
          title="Mục kiến thức"
          close={close}
          save={(f) =>
            write(
              a ? "/knowledge/" + a.id : "/knowledge",
              {
                baseVersion: a?.version,
                title: f("topic"),
                validUntil: iso(f("to")),
                classification: f("class"),
                verified: !!f("verified"),
                sourceUrl: sample + f("source"),
              },
              a ? "PATCH" : "POST",
            )
          }
        >
          <Choice
            title="Chủ đề mẫu"
            name="topic"
            items={articles}
            value={a?.title}
          />
          <Choice
            title="Phân loại"
            name="class"
            value={a?.classification}
            items={{ INTERNAL: "Nội bộ", PUBLIC_APPROVED: "Duyệt công khai" }}
          />
          <Verify item={a} until={a?.validUntil} />
        </Form>
      )}
    </div>
  );
}
function Verify({ item, until }: { item?: Article | Offer; until?: string }) {
  return (
    <>
      <label>
        Kết thúc
        <input
          type="datetime-local"
          name="to"
          required
          defaultValue={localTime(
            until ? Date.parse(until) : Date.now() + 30 * 86400000,
          )}
        />
      </label>
      <label>
        Mã nguồn mẫu
        <input
          name="source"
          required
          pattern="[0-9]{1,6}"
          defaultValue={item?.sourceUrl.split("/").at(-1) ?? "01"}
        />
      </label>
      <Tick
        name="verified"
        title="Đã xác minh nguồn mẫu"
        checked={!!item?.verifiedAt}
      />
    </>
  );
}
