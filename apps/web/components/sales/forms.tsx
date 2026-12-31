import { useState, type ReactNode } from "react";
import { Dialog } from "../common";
import { Button } from "../ui/button";
import { ApiFailure, feedback } from "@/lib/api";
import { useSave, changeTask, localTime } from "@/lib/sales";
export type Fields = (key: string) => string;
export const iso = (value: string) =>
  new Date(value + ":00+07:00").toISOString();
export function Choice({
  name,
  title,
  items,
  value,
}: {
  name: string;
  title: string;
  items: Record<string, string>;
  value?: string;
}) {
  return (
    <label>
      {title}
      <select required name={name} defaultValue={value}>
        {Object.entries(items).map(([id, text]) => (
          <option value={id} key={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Tick({
  name,
  title,
  checked = false,
  required = false,
}: {
  name: string;
  title: string;
  checked?: boolean;
  required?: boolean;
}) {
  return (
    <label className="tick">
      <input
        name={name}
        type="checkbox"
        defaultChecked={checked}
        required={required}
      />
      {title}
    </label>
  );
}
export function Form({
  title,
  close,
  save,
  children,
  submit = "Lưu",
  after,
}: {
  title: string;
  close: () => void;
  save: (f: Fields) => Promise<unknown>;
  children: ReactNode;
  submit?: string;
  after?: (result: unknown) => void;
}) {
  const mutation = useSave();
  const [busy, setBusy] = useState(false);
  const error = mutation.error;
  const conflict = error instanceof ApiFailure && error.status === 409;
  return (
    <Dialog title={title} close={close}>
      <form
        className="sales-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          setBusy(true);
          mutation.mutate(() => save((key) => String(form.get(key) ?? "")), {
            onSuccess: (result) => {
              if (result !== false) {
                close();
                after?.(result);
              }
            },
            onSettled: () => setBusy(false),
          });
        }}
      >
        {children}
        {error && (
          <p role="alert">
            {conflict
              ? "Dữ liệu đã đổi, trùng hoặc không còn hợp lệ. Đóng và kiểm tra lại trước khi lưu."
              : feedback(error)}
          </p>
        )}
        <Button disabled={busy} type="submit">
          {busy ? "Đang lưu…" : submit}
        </Button>
      </form>
    </Dialog>
  );
}
export function TaskActions({
  task,
  close,
}: {
  task: { id: string; version: number; dueAt: string };
  close: () => void;
}) {
  const [when, setWhen] = useState(
    localTime(Math.max(Date.now(), Date.parse(task.dueAt)) + 3600000),
  );
  const save = useSave();
  const commit = (status: string) =>
    save.mutate(
      () => changeTask(task, status, status === "OPEN" ? iso(when) : undefined),
      { onSuccess: close },
    );
  return (
    <div className="sales-form">
      <Button disabled={save.isPending} onClick={() => commit("DONE")}>
        Hoàn thành
      </Button>
      <label>
        Hoãn đến · giờ Việt Nam
        <input
          type="datetime-local"
          min={localTime(Date.parse(task.dueAt) + 60000)}
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </label>
      <Button
        variant="soft"
        disabled={
          !when || save.isPending || when <= localTime(Date.parse(task.dueAt))
        }
        onClick={() => commit("OPEN")}
      >
        Hoãn lịch
      </Button>
      <Button
        variant="ghost"
        disabled={save.isPending}
        onClick={() => commit("CANCELLED")}
      >
        Hủy lịch
      </Button>
      {save.error && <p role="alert">{feedback(save.error)}</p>}
    </div>
  );
}
export function Waiting({ error }: { error: unknown }) {
  return error ? (
    <p className="box" role="alert">
      {feedback(error)}
    </p>
  ) : (
    <p className="box" role="status">
      Đang tải…
    </p>
  );
}
