import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "../ui/button";
import { Form, Choice, Tick, iso } from "../sales/forms";
import { feedback, write } from "@/lib/api";
import { localTime, useCatalog, valid, money, services } from "@/lib/sales";
import {
  platforms,
  tones,
  audiences,
  rules,
  topics,
  upload,
  type Publication,
  type Account,
  type Group,
  type Campaign,
  type Studio,
} from "@/lib/marketing";
export type Sheet =
  | { type: "channel"; row?: Account }
  | { type: "group"; row?: Group }
  | { type: "campaign"; row?: Campaign }
  | { type: "image" }
  | { type: "compose"; row?: Publication }
  | { type: "move"; row: Publication };
type Props = { sheet: Sheet; data: Studio; close: () => void };
function Name({ start, label }: { start?: string; label: string }) {
  return (
    <label>
      Tên {label}
      <input name="code" defaultValue={start} required maxLength={80} />
    </label>
  );
}
function Limit({ value }: { value?: number }) {
  return (
    <Choice
      title="Giới hạn mỗi ngày"
      name="limit"
      items={{ 1: "Một bài", 2: "Hai bài" }}
      value={String(value ?? 2)}
    />
  );
}
function When({
  time,
  name,
  title,
}: {
  time?: string;
  name: string;
  title: string;
}) {
  return (
    <label>
      {title}
      <input name={name} type="datetime-local" required defaultValue={time} />
    </label>
  );
}
export function StudioSheet({ sheet, data, close }: Props) {
  const [file, pick] = useState<File>();
  if (sheet.type === "channel") {
    const a = sheet.row;
    return (
      <Form
        title={a ? "Sửa kênh" : "Thêm kênh"}
        close={close}
        save={(f) => {
          const platform = a?.platform ?? f("platform");
          return write(
            "/social-accounts" + (a ? "/" + a.id : ""),
            {
              baseVersion: a?.version,
              platform,
              nickname: f("code").trim(),
              profileUrl: f("url").trim(),
              postingLimit: Number(f("limit")),
              audience: f("audience"),
              tone: f("tone"),
            },
            a ? "PATCH" : "POST",
          );
        }}
      >
        <p>
          Hồ sơ thủ công. Chỉ lưu liên kết công khai. Không nhập mật khẩu,
          cookie hoặc thông tin khách.
        </p>
        <Name start={a?.nickname} label="kênh" />
        <label>
          Liên kết hồ sơ hoặc trang kênh
          <input
            required
            type="url"
            name="url"
            maxLength={240}
            defaultValue={a?.profileUrl}
            placeholder="https://…"
          />
        </label>
        <small>
          Dùng URL HTTPS của nền tảng, bỏ tham số theo dõi sau dấu hỏi.
        </small>
        {a ? (
          <b>{platforms[a.platform]}</b>
        ) : (
          <Choice name="platform" title="Nơi đăng" items={platforms} />
        )}
        <Choice
          name="audience"
          title="Đối tượng"
          items={audiences}
          value={a?.audience}
        />
        <Choice name="tone" title="Giọng văn" items={tones} value={a?.tone} />
        <Limit value={a?.postingLimit} />
      </Form>
    );
  }
  if (sheet.type === "group") {
    const g = sheet.row;
    return (
      <Form
        title={g ? "Sửa nhóm" : "Thêm nhóm"}
        close={close}
        save={(f) =>
          write(
            "/social-groups" + (g ? "/" + g.id : ""),
            {
              baseVersion: g?.version,
              accountId: f("account"),
              groupName: f("code").trim(),
              groupUrl: f("url").trim(),
              postingLimit: Number(f("limit")),
              rules: f("rules"),
            },
            g ? "PATCH" : "POST",
          )
        }
      >
        <Name label="nhóm" start={g?.groupName} />
        <label>
          Liên kết nhóm Facebook
          <input
            name="url"
            type="url"
            required
            maxLength={240}
            defaultValue={g?.groupUrl}
            placeholder="https://www.facebook.com/groups/…"
          />
        </label>
        <Choice
          name="account"
          title="Kênh nhóm"
          items={Object.fromEntries(
            data.accounts
              .filter((a) => a.platform === "FACEBOOK_GROUP")
              .map((x) => [x.id, x.nickname]),
          )}
          value={g?.accountId}
        />
        <Choice name="rules" title="Nội quy" items={rules} value={g?.rules} />
        <Limit value={g?.postingLimit} />
      </Form>
    );
  }
  if (sheet.type === "campaign") {
    const c = sheet.row;
    return (
      <Form
        title={c ? "Sửa chiến dịch" : "Tạo chiến dịch"}
        close={close}
        save={(f) =>
          write(
            "/campaigns" + (c ? "/" + c.id : ""),
            {
              baseVersion: c?.version,
              name: f("code").trim(),
              objective: f("objective"),
              startAt: iso(f("from")),
              endAt: iso(f("to")),
              active: !!f("active"),
            },
            c ? "PATCH" : "POST",
          )
        }
      >
        <Name label="chiến dịch" start={c?.name} />
        <Choice
          title="Mục tiêu"
          name="objective"
          value={c?.objective}
          items={{
            INTRO: "Giới thiệu dịch vụ",
            AWARENESS: "Tăng nhận biết",
            CONSULT: "Tư vấn",
          }}
        />
        <When
          name="from"
          title="Bắt đầu · giờ Việt Nam"
          time={localTime(c ? Date.parse(c.startAt) : Date.now())}
        />
        <When
          name="to"
          title="Kết thúc"
          time={localTime(c ? Date.parse(c.endAt) : Date.now() + 7 * 86400000)}
        />
        <Tick
          name="active"
          checked={c?.active ?? true}
          title="Đang hoạt động"
        />
      </Form>
    );
  }
  if (sheet.type === "image")
    return (
      <Form
        title="Thêm ảnh"
        close={close}
        save={(f) => upload(file!, f("tag"), !!f("public"))}
      >
        <label>
          PNG, JPEG, WebP · tối đa 1 MB
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            required
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>
        {file && file.size > 1048576 && (
          <p role="alert">Chọn tệp nhỏ hơn 1 MB.</p>
        )}
        <Choice title="Nhãn" name="tag" items={services} />
        <Tick
          name="rights"
          title="Tôi có quyền dùng ảnh này, không có người, địa chỉ hay dữ liệu riêng."
          required
        />
        <Tick name="public" title="Cho phép dùng trong nội dung công khai" />
        <p>
          Ảnh được chuyển sang WebP và bỏ siêu dữ liệu trước khi lưu riêng. Thư
          viện tối đa 10 MB.
        </p>
      </Form>
    );
  return (
    <Compose
      data={data}
      move={sheet.type === "move"}
      row={sheet.row}
      close={close}
    />
  );
}
function Compose({
  data,
  move,
  row,
  close,
}: {
  data: Studio;
  move: boolean;
  row?: Publication;
  close: () => void;
}) {
  const v = row?.postVersion,
    catalog = useCatalog();
  const [channel, setChannel] = useState(
    row?.account.id ?? data.accounts[0]?.id ?? "",
  );
  const [text, edit] = useState(v?.normalizedContent ?? "");
  const [goal, setGoal] = useState("WIFI");
  const [offerId, offer] = useState(v?.factSnapshot.id ?? "");
  const [mediaId, image] = useState(v?.mediaManifest.id ?? "");
  const [notice, notify] = useState("");
  const [waiting, set] = useState(false);
  const account = data.accounts.find((a) => a.id === channel);
  const sources = {
    offerId: offerId || undefined,
    mediaId: mediaId || undefined,
  };
  async function generate() {
    set(true);
    try {
      const result = await write("/ai/content", {
        ...sources,
        accountId: channel,
        goal,
        publicOnly: true,
      });
      const draft = result.drafts[0];
      edit([draft.caption, draft.cta, draft.hashtags.join(" ")].join("\n"));
      notify(draft.warnings.join(" "));
    } catch (e) {
      notify(feedback(e));
    } finally {
      set(false);
    }
  }
  return (
    <Form
      title={move ? "Đổi lịch hoặc đích" : v ? "Sửa bài" : "Soạn bài"}
      close={close}
      submit={move ? "Cập nhật" : "Lưu nháp"}
      save={(f) => {
        const destination = {
          accountId: channel,
          groupId: f("group") || undefined,
          plannedAt: f("when") ? iso(f("when")) : undefined,
        };
        if (row && move)
          return write(
            "/publications/" + row.id,
            { ...destination, baseVersion: row.version },
            "PATCH",
          );
        if (v)
          return write("/posts/" + v.postId + "/versions", {
            ...sources,
            caption: text,
            baseVersion: v.versionNo,
          });
        return write("/posts", {
          ...sources,
          ...destination,
          caption: text,
          campaignId: f("campaign") || undefined,
        });
      }}
    >
      {row && <p>Lưu thay đổi sẽ hủy hiệu lực duyệt cũ.</p>}
      {(!row || move) && (
        <>
          <label>
            Kênh đăng
            <select
              name="account"
              value={channel}
              required
              onChange={(e) => setChannel(e.target.value)}
            >
              {data.accounts
                .filter((a) => !row || a.platform === row.account.platform)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nickname} · {platforms[a.platform]}
                  </option>
                ))}
            </select>
          </label>
          {account?.platform === "FACEBOOK_GROUP" && (
            <label>
              Nhóm
              <select name="group" required defaultValue={row?.group?.id}>
                <option value="">Chọn nhóm đã tạo</option>
                {data.groups
                  .filter((g) => g.accountId === channel)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.groupName}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!row && (
            <label>
              Chiến dịch
              <select name="campaign">
                <option value="">Bài riêng</option>
                {data.campaigns
                  .filter((c) => c.active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Hẹn giờ Việt Nam · tùy chọn
            <input
              type="datetime-local"
              name="when"
              defaultValue={
                row?.plannedAt ? localTime(Date.parse(row.plannedAt)) : ""
              }
            />
          </label>
          <small>Đến lịch, anh tự mở bài và thực hiện từng bước.</small>
        </>
      )}
      {!move && (
        <>
          <label>
            Ưu đãi đã duyệt công khai
            <select value={offerId} onChange={(e) => offer(e.target.value)}>
              <option value="">Không gắn ưu đãi</option>
              {catalog.data?.products
                .filter((p) => p.active)
                .flatMap((p) =>
                  p.offers
                    .filter((o) => valid(o) && o.publicSafe)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {p.name} · {money(o.priceVnd)}
                      </option>
                    )),
                )}
            </select>
          </label>
          <label>
            Ảnh công khai
            <select value={mediaId} onChange={(e) => image(e.target.value)}>
              <option value="">Không đính kèm</option>
              {data.images
                .filter((i) => i.classification === "AI_PUBLIC_OK")
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.tag} · {i.sha256.slice(0, 8)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Chủ đề
            <select value={goal} onChange={(e) => setGoal(e.target.value)}>
              {Object.entries(topics).map(([k, val]) => (
                <option key={k} value={k}>
                  {val}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="soft"
            disabled={waiting}
            onClick={() => void generate()}
          >
            <Sparkles size={18} />
            {waiting ? "Đang soạn…" : "Gợi ý nội dung"}
          </Button>
          <small role="status">
            {notice || "Gợi ý soạn tại máy chủ. Gemini đang tắt."}
          </small>
          <label>
            Nội dung bài viết
            <textarea
              required
              minLength={8}
              maxLength={800}
              rows={6}
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <small>
            Không nhập số, địa chỉ, liên kết hoặc thông tin riêng. Chỉ gắn giá
            từ ưu đãi đã xác minh.
          </small>
        </>
      )}
    </Form>
  );
}
