import { useState, useRef } from "react";
import { write } from "@/lib/api";
import { articles } from "@/lib/sales";
import { Form, Choice } from "./forms";

function splitNotes(text: string) {
  const notes: string[] = [];
  for (const block of text.trim().split(/\n\s*\n/)) {
    let rest = block.trim();
    while (rest.length > 800) {
      const cut = rest.slice(0, 798).search(/\s+\S*$/);
      const end = cut > 400 ? cut : 797;
      notes.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }
    if (rest) notes.push(rest);
  }
  return notes;
}
export function ImportNotes({
  close,
  report,
}: {
  close: () => void;
  report: (message: string) => void;
}) {
  const [text, set] = useState("");
  const [error, warn] = useState("");
  const revision = useRef(0);
  const notes = splitNotes(text);
  const invalid =
    notes.length > 20 ||
    notes.some((t) => t.length < 3 || /[<>@]|\d{8,}|[\u0000-\u0008]/.test(t)) ||
    new Blob([JSON.stringify(notes)]).size > 14500;
  return (
    <Form
      title="Nhập kiến thức riêng"
      close={close}
      submit="Lưu vào kho riêng"
      save={async (f) => {
        if (!notes.length || invalid) return false;
        const result = (await write("/knowledge/import", {
          notes,
          title: f("topic"),
        })) as { added: number; skipped: number };
        report(
          "Đã lưu " +
            result.added +
            " mục · Bỏ qua " +
            result.skipped +
            " mục trùng.",
        );
        return true;
      }}
    >
      <p>
        Chọn tệp TXT hoặc Markdown UTF-8 tối đa 12 KB. Mỗi đoạn cách nhau một
        dòng trống tạo một mục. Nội dung dài được chia nhỏ.
      </p>
      <input
        aria-label="Tệp kiến thức"
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        onChange={async (e) => {
          const file = e.target.files?.[0],
            id = ++revision.current;
          set("");
          warn("");
          if (!file) return;
          if (
            !/\.(txt|md)$/i.test(file.name) ||
            !file.size ||
            file.size > 12288
          ) {
            warn("Chọn tệp .txt hoặc .md có nội dung, tối đa 12 KB.");
            return;
          }
          try {
            const raw = new TextDecoder("utf-8", { fatal: true })
              .decode(await file.arrayBuffer())
              .replace(/\r\n?/g, "\n");
            if (id === revision.current) set(raw);
          } catch {
            if (id === revision.current)
              warn("Không đọc được tệp. Hãy lưu lại dưới dạng UTF-8.");
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      <Choice title="Chủ đề" name="topic" items={articles} />
      <label>
        Xem lại và chỉnh sửa
        <textarea
          required
          rows={8}
          maxLength={12288}
          value={text}
          onChange={(e) => {
            revision.current++;
            set(e.target.value);
          }}
        />
      </label>
      {invalid ? (
        <p role="alert">
          Tối đa 20 mục. Mỗi đoạn cần ít nhất 3 ký tự. Bỏ dấu góc, @, dãy từ 8
          chữ số hoặc giảm dung lượng.
        </p>
      ) : (
        <small>
          {notes.length} mục · Chỉ lưu phần văn bản. Không gửi tệp gốc, không
          đưa vào AI hoặc nội dung công khai.
        </small>
      )}
      <small>
        Chỉ nhập tài liệu được phép lưu trên máy chủ. Loại bỏ thông tin khách và
        nội dung mật.
      </small>
    </Form>
  );
}
