import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { call } from "@/lib/api";
import { useState } from "react";
import { Check, Copy, ArrowUpRight, Download } from "lucide-react";
import { Dialog } from "../common";
import { Button } from "../ui/button";
import { iso } from "../sales/forms";
import { localTime, stamp, money, useSave } from "@/lib/sales";
import { write, feedback, ApiFailure } from "@/lib/api";
import {
  platforms,
  states,
  rules,
  download,
  type Publication,
} from "@/lib/marketing";
import type { Sheet } from "./forms";
export function Review({
  row,
  enabled,
  close,
  show,
}: {
  row: Publication;
  enabled: boolean;
  close: () => void;
  show: (s: Sheet) => void;
}) {
  const mutation = useSave(true);
  const [message, tell] = useState("");
  const [confirmed, set] = useState(false);
  const [expiry, expires] = useState(
    localTime(
      Math.max(Date.now(), Date.parse(row.plannedAt ?? "") || 0) + 86400000,
    ),
  );
  const [link, save] = useState("");
  const v = row.postVersion,
    fact = v.factSnapshot,
    media = v.mediaManifest,
    a = row.approvals[0],
    state = row.state;
  const preview = useQuery({
    queryKey: ["sales", "preview", media.id],
    enabled: !!media.id,
    queryFn: async () => {
      const { url } = await call("/media/" + media.id + "/download-url");
      return String(url);
    },
  });
  const [broken, failed] = useState(false);
  const url = "/publications/" + row.id + "/";
  const ready = state === "NEEDS_MANUAL_ACTION",
    pending = state === "PENDING_APPROVAL";
  const active = !["PUBLISHED", "CANCELLED", "UNKNOWN"].includes(state);
  const due = !row.plannedAt || Date.parse(row.plannedAt) <= Date.now();
  const isExpired = row.stale || (!!a && Date.parse(a.expiresAt) <= Date.now());
  function step(action: string, extra: object = {}) {
    tell("");
    // Refresh can replace this version's dialog before the mutation callback runs.
    void mutation
      .mutateAsync(() =>
        write(url + action, { baseVersion: row.version, ...extra }),
      )
      .then(close, () => {});
  }
  const full =
    v.normalizedContent +
    (fact.product
      ? "\n" +
        fact.product +
        " · " +
        money(fact.priceVnd!) +
        " · " +
        (fact.terms === "MONTHLY" ? "Theo tháng" : "Trả trước") +
        " · Phí lắp " +
        money(fact.fee!) +
        " · " +
        (fact.scope === "ALL" ? "Mọi vùng" : fact.scope) +
        " · Đến " +
        stamp(fact.validTo!)
      : "");
  function verify() {
    return write(url + "check-handoff", { baseVersion: row.version });
  }
  async function copy() {
    try {
      const data = verify().then(
        () => new Blob([full], { type: "text/plain" }),
      );
      if (typeof ClipboardItem !== "undefined")
        await navigator.clipboard.write([
          new ClipboardItem({ "text/plain": data }),
        ]);
      else {
        await data;
        await navigator.clipboard.writeText(full);
      }
      tell("Đã sao chép. Bài vẫn chờ anh xác nhận.");
    } catch {
      tell("Chưa thể sao chép. Kiểm tra quyền, hạn duyệt và tải lại bài.");
    }
  }
  return (
    <Dialog title={states[state] ?? "Chi tiết bài"} close={close}>
      <div className="sales-form review-copy">
        <div>
          <b>
            {row.account.nickname} · {platforms[row.account.platform]}
          </b>
          <p className="break-all">
            {row.group?.groupUrl ?? row.account.profileUrl}
          </p>
          {row.group && (
            <p>
              {row.group.groupName} ·{" "}
              {rules[row.group.rules as keyof typeof rules]}
            </p>
          )}
          <p>
            {v.post.campaign?.name ?? "Bài riêng"} · Bản {v.versionNo} · Thủ
            công
          </p>
          <p>{row.plannedAt ? stamp(row.plannedAt) : "Không đặt lịch"}</p>
        </div>
        <article className="preview">{full}</article>
        {fact.source && <small>Nguồn · {fact.source}</small>}
        {media.id && (
          <>
            {preview.data && !broken && (
              <Image
                src={preview.data}
                alt="Ảnh đính kèm"
                unoptimized
                width={256}
                height={160}
                className="rounded-2xl max-h-40 object-contain bg-slate-50"
                onError={() => failed(true)}
              />
            )}
            {(preview.error || broken) && (
              <p role="alert">
                Không thể xem ảnh. Kiểm tra quyền hoặc thay ảnh trước khi duyệt.
              </p>
            )}
            <small>
              Ảnh {media.tag} · {media.sha256?.slice(0, 8)}
            </small>
            <Button
              variant="soft"
              onClick={() =>
                void (async () => {
                  try {
                    if (ready) await verify();
                    await download(media.id!);
                  } catch {
                    tell("Ảnh không còn khả dụng.");
                  }
                })()
              }
            >
              <Download size={16} />
              {ready ? "Tải ảnh" : "Kiểm tra ảnh"}
            </Button>
          </>
        )}
        {active && a && <small>Hạn duyệt · {stamp(a.expiresAt)}</small>}
        {active && isExpired && (
          <p role="alert">Bản duyệt hết hiệu lực. Hãy thu hồi và duyệt lại.</p>
        )}
        {active && !enabled && state !== "DRAFT" && (
          <p role="alert">
            Bàn giao đang khóa. Bật bàn giao thủ công trên màn hình Marketing để
            duyệt.
          </p>
        )}
        <fieldset className="sales-form" disabled={mutation.isPending}>
          {state === "DRAFT" && (
            <Button onClick={() => step("request-approval")}>
              Đưa vào chờ duyệt
            </Button>
          )}
          {pending && (
            <>
              <label>
                Hạn duyệt · giờ Việt Nam
                <input
                  type="datetime-local"
                  required
                  value={expiry}
                  onChange={(e) => expires(e.target.value)}
                />
              </label>
              <label className="tick">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => set(e.target.checked)}
                />
                Tôi đã kiểm tra đúng bản, ảnh, nguồn, kênh và lịch.
              </label>
              <Button
                disabled={
                  !enabled ||
                  !confirmed ||
                  !expiry ||
                  (!!media.id && (!preview.data || broken))
                }
                onClick={() =>
                  step("approve", {
                    expectedVersionHash: v.contentHash,
                    expectedApprovalDigest: row.approvalDigest,
                    expiresAt: iso(expiry),
                  })
                }
              >
                Duyệt bản này
              </Button>
            </>
          )}
          {["APPROVED", "SCHEDULED"].includes(state) && (
            <Button
              disabled={isExpired || !due || !enabled}
              onClick={() =>
                step("manual-handoff", { operationId: crypto.randomUUID() })
              }
            >
              {due ? "Nhận bài để đăng thủ công" : "Chưa đến lịch"}
            </Button>
          )}
          {ready && enabled && !isExpired && (
            <>
              <div className="sales-actions">
                <Button onClick={() => void copy()}>
                  <Copy size={16} />
                  Sao chép
                </Button>
                <Button
                  variant="soft"
                  onClick={() => {
                    void verify()
                      .then(() =>
                        window.location.assign(
                          row.group?.groupUrl ?? row.account.profileUrl,
                        ),
                      )
                      .catch(() => tell("Bản duyệt không còn hợp lệ."));
                  }}
                >
                  Mở kênh
                  <ArrowUpRight size={16} />
                </Button>
              </div>
              <p>
                Tự đăng đúng nội dung đã duyệt trên kênh đã chọn rồi trở lại để
                xác nhận.
              </p>
              <label>
                Liên kết bài đăng · tùy chọn
                <input
                  value={link}
                  onChange={(e) => save(e.target.value)}
                  type="url"
                  maxLength={360}
                  placeholder="https://…"
                />
              </label>
              <label className="tick">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => set(e.target.checked)}
                />
                Tôi đã đăng bài này trên đúng kênh đã duyệt.
              </label>
              <Button
                disabled={!confirmed}
                onClick={() =>
                  step("confirm-manual", {
                    confirmed: true,
                    operationId: crypto.randomUUID(),
                    externalUrl: link.trim() || undefined,
                  })
                }
              >
                <Check size={18} />
                Xác nhận thủ công
              </Button>
            </>
          )}
          {active && (
            <div className="sales-actions">
              <Button
                variant="soft"
                onClick={() => show({ type: "compose", row })}
              >
                Sửa bài
              </Button>
              <Button
                variant="soft"
                onClick={() => show({ type: "move", row })}
              >
                Đổi lịch hoặc đích
              </Button>
              {state !== "DRAFT" && (
                <Button variant="ghost" onClick={() => step("revoke")}>
                  Thu hồi
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => {
                  if (window.confirm("Hủy bài này?")) step("cancel");
                }}
              >
                Hủy bài
              </Button>
            </div>
          )}
        </fieldset>
        {row.confirmedAt && (
          <p>Chủ tài khoản xác nhận đã đăng lúc {stamp(row.confirmedAt)}.</p>
        )}
        {message && <p role="status">{message}</p>}
        {mutation.error && (
          <p role="alert">
            {mutation.error instanceof ApiFailure &&
            mutation.error.status === 409
              ? "Phiên bản, lịch, hạn mức hoặc nguồn đã thay đổi. Đóng và kiểm tra lại."
              : feedback(mutation.error)}
          </p>
        )}
      </div>
    </Dialog>
  );
}
