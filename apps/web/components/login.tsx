import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
  LoaderCircle,
  ShieldCheck,
  Headset,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand, Dialog } from "@/components/common";
import { signIn, feedback, type Profile } from "@/lib/api";

export function Login({ onSuccess }: { onSuccess: (data: Profile) => void }) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [help, setHelp] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      onSuccess(
        await signIn({
          loginName: String(data.get("login")).trim().toLowerCase(),
          password: String(data.get("password")),
        }),
      );
    } catch (e) {
      setError(feedback(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="welcome">
      <header>
        <Brand />
        <span className="online">
          <i />
          Trực tuyến
        </span>
      </header>
      <div className="login-wrap">
        <form className="login-panel glass reveal" onSubmit={submit}>
          <div className="headset" aria-hidden="true">
            <Headset size={38} strokeWidth={2.1} />
          </div>
          <h1>Chào mừng trở lại</h1>
          <p className="login-lead">
            Đăng nhập vào không gian làm việc cá nhân
          </p>
          <label htmlFor="login">Tên đăng nhập</label>
          <div className="field">
            <UserRound />
            <input
              id="login"
              required
              autoComplete="username"
              maxLength={32}
              autoCapitalize="none"
              spellCheck={false}
              name="login"
              placeholder="Nhập tên đăng nhập"
            />
          </div>
          <label htmlFor="password">Mật khẩu</label>
          <div className="field">
            <LockKeyhole />
            <input
              type={passwordVisible ? "text" : "password"}
              required
              autoComplete="current-password"
              id="password"
              name="password"
              maxLength={128}
              placeholder="Nhập mật khẩu"
            />
            <button
              className="icon-button"
              type="button"
              aria-label={passwordVisible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              onClick={() => setPasswordVisible(!passwordVisible)}
            >
              {passwordVisible ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <Button className="submit" type="submit" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="animate-spin" />
                Đang đăng nhập
              </>
            ) : (
              <>
                Đăng nhập
                <ArrowRight size={20} />
              </>
            )}
          </Button>
          <button className="help" type="button" onClick={() => setHelp(true)}>
            Cần trợ giúp đăng nhập?
          </button>
        </form>
      </div>
      <footer>
        <ShieldCheck size={17} />
        Không gian riêng · Kiểm tra chế độ dữ liệu sau đăng nhập
      </footer>
      {help && (
        <Dialog title="Trợ giúp đăng nhập" close={() => setHelp(false)}>
          <p>
            Chỉ chủ tài khoản có thể truy cập. Dùng tên đăng nhập và mật khẩu đã
            tạo trên máy của bạn.
          </p>
          <p>
            Nếu đây là lần đầu sử dụng, hãy tạo tài khoản bằng lệnh trong mục 3
            của README. Ứng dụng không có mật khẩu mặc định.
          </p>
          <Button className="w-full" onClick={() => setHelp(false)}>
            Đã hiểu
          </Button>
        </Dialog>
      )}
    </main>
  );
}
