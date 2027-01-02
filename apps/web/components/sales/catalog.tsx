import { ImportNotes } from "./import-notes";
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
export function Catalog() {
  const { data, error } = useCatalog();
  const [edit, set] = useState<Edit>();
  const [importing, showImport] = useState(false);
  const [notice, report] = useState("");
  const [term, search] = useState("");
  const close = () => set(undefined);
  if (!data || error) return <Waiting error={error} />;
  const p = edit?.product,
    o = edit?.offer,
    a = edit?.article;
  return (
    <div className="sales reveal">
      <div className="sales-bar">
        <p>
          Gói cước và ưu đãi công khai cần nguồn xác minh. Kiến thức riêng có
          thể nhập từ tệp.
        </p>
        <Button onClick={() => set({ kind: "product" })}>
          <Plus size={17} />
          Thêm gói
        </Button>
      </div>
      {!data.products.length && (
        <section className="box quiet">
          <Package size={32} />
          <h2>Chưa có gói dịch vụ</h2>
          <p>Thêm gói, sau đó nhập giá và xác minh thời hạn áp dụng.</p>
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
                  : "Chưa xác minh"}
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
          <Button
            onClick={() => {
              search("");
              report("");
              showImport(true);
            }}
          >
            Nhập tệp
          </Button>
          <Button variant="soft" onClick={() => set({ kind: "article" })}>
            <BookOpen size={18} />
            Thêm mục
          </Button>
        </div>
        {importing && (
          <ImportNotes close={() => showImport(false)} report={report} />
        )}
        {notice && <p role="status">{notice}</p>}
        <input
          className="my-3 w-full rounded-2xl border p-3"
          type="search"
          placeholder="Tìm trong kho kiến thức"
          aria-label="Tìm trong kho kiến thức"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
        {data.knowledge
          .filter((a) =>
            (articles[a.title] + " " + a.approvedExcerpt)
              .toLowerCase()
              .includes(term.trim().toLowerCase()),
          )
          .map((article) => (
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
                    ? "Riêng tư"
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
          title={p ? "Sửa gói" : "Thêm gói dịch vụ"}
          close={close}
          save={(f) =>
            write(
              p ? "/products/" + p.id : "/products",
              {
                baseVersion: p?.version,
                name: f("code").trim(),
                serviceType: p?.serviceType ?? f("kind"),
                active: !!f("active"),
              },
              p ? "PATCH" : "POST",
            )
          }
        >
          <label>
            Tên gói dịch vụ
            <input name="code" required maxLength={80} defaultValue={p?.name} />
          </label>
          {p && (
            <p>Đổi tên gói sẽ yêu cầu xác minh lại các ưu đãi liên quan.</p>
          )}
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
                sourceUrl: f("source").trim(),
              },
              o ? "PATCH" : "POST",
            )
          }
        >
          <label>
            Giá gói (VND)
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
              defaultValue={o?.setupFeeVnd}
            />
          </label>
          <Choice
            name="terms"
            title="Điều kiện"
            items={{ MONTHLY: "Theo tháng", PREPAID: "Trả trước" }}
            value={o?.terms}
          />
          <label>
            Khu vực áp dụng
            <input
              name="area"
              required
              maxLength={80}
              placeholder="Ghi ALL nếu áp dụng mọi vùng"
              defaultValue={o?.regionScope}
            />
          </label>
          <label>
            Bắt đầu (giờ Việt Nam)
            <input
              type="datetime-local"
              name="from"
              required
              defaultValue={localTime(o ? Date.parse(o.validFrom) : Date.now())}
            />
          </label>
          <Tick
            name="publicSafe"
            title="Cho phép dùng ưu đãi đã xác minh trong bài viết và trang tư vấn"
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
                approvedExcerpt: f("excerpt").trim(),
                validUntil: iso(f("to")),
                classification: f("class"),
                verified: !!f("verified"),
                sourceUrl: f("source").trim(),
              },
              a ? "PATCH" : "POST",
            )
          }
        >
          <Choice
            title="Chủ đề"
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
          <label>
            Nội dung đã đối chiếu
            <textarea
              required
              name="excerpt"
              rows={4}
              minLength={3}
              maxLength={800}
              defaultValue={a?.approvedExcerpt}
            />
          </label>
          <p>
            Mục nội bộ chưa xác minh có thể để trống nguồn. Không ghi thông tin
            khách hoặc tài liệu mật.
          </p>
          <Verify personal item={a} until={a?.validUntil} />
        </Form>
      )}
    </div>
  );
}
function Verify({
  item,
  until,
  personal,
}: {
  item?: Article | Offer;
  until?: string;
  personal?: boolean;
}) {
  return (
    <>
      <label>
        Kết thúc (giờ Việt Nam)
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
        Nguồn công khai trên fpt.vn
        <input
          name="source"
          type="url"
          required={!personal}
          maxLength={360}
          placeholder="https://fpt.vn/…"
          defaultValue={item?.sourceUrl}
        />
      </label>
      <Tick
        name="verified"
        title="Tôi đã đối chiếu nguồn, nội dung và thời hạn áp dụng"
        checked={false}
      />
    </>
  );
}
