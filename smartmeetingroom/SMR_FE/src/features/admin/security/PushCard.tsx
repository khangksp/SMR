import { useCallback, useEffect, useState } from "react";
import { BellOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Popconfirm, Space, Tag, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { adminService, type PushDevice } from "@/services/adminService";

const { Text } = Typography;

const SW_URL = "/sw-push.js";

const supported = () =>
  typeof window !== "undefined" &&
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

function keyBytes(b64url: string) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : null;

/** Quản trị → Bảo mật: bật thông báo đẩy về trình duyệt này (máy tính hoặc điện thoại). Khi hệ thống tự chặn IP, thông
 * báo hiện ngay cả lúc không mở trang. Chỉ quản trị viên bật được; máy chủ kiểm lại quyền mỗi lần gửi. */
export function PushCard() {
  const { message } = App.useApp();
  const ok = supported();
  const { data, refetch } = useQuery({
    queryKey: ["admin", "security", "push"],
    queryFn: () => adminService.pushStatus(),
  });
  const [local, setLocal] = useState<PushSubscription | null>(null);
  const [busy, setBusy] = useState<"on" | "off" | "test" | number | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>(ok ? Notification.permission : "default");

  const reload = useCallback(async () => {
    if (!ok) return;
    setLocal(await currentSubscription().catch(() => null));
    setPermission(Notification.permission);
  }, [ok]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const fail = (err: unknown, fallback: string) =>
    message.error(err instanceof ApiClientError ? err.message : err instanceof Error && err.message ? `${fallback} (${err.message})` : fallback);

  const devices = data?.devices ?? [];
  const thisDevice: PushDevice | undefined = local ? devices.find((d) => local.endpoint.endsWith(d.endpoint_tail)) : undefined;
  const keyOk = !!(local && data && sameKey(local.options.applicationServerKey, keyBytes(data.public_key)));
  const on = !!thisDevice && keyOk;
  const others = devices.filter((d) => d !== thisDevice);

  const enable = async () => {
    if (!data) return;
    setBusy("on");
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        message.warning("Trình duyệt chưa cho phép thông báo. Bấm biểu tượng ổ khoá cạnh địa chỉ trang để cho phép.");
        return;
      }
      await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      const reg = await navigator.serviceWorker.ready;
      const key = keyBytes(data.public_key);
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub = sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      await adminService.pushSubscribe(sub.toJSON());
      setLocal(sub);
      await refetch();
      message.success("Đã bật. Bấm Gửi thử để xem thông báo hiện trên máy này.");
    } catch (err) {
      fail(err, "Không bật được thông báo trên trình duyệt này");
    } finally {
      setBusy(null);
    }
  };

  const disable = async () => {
    setBusy("off");
    try {
      const sub = local ?? (await currentSubscription());
      if (sub) {
        await adminService.pushUnsubscribe({ endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setLocal(null);
      await refetch();
      message.success("Đã tắt thông báo trên máy này.");
    } catch (err) {
      fail(err, "Không tắt được");
    } finally {
      setBusy(null);
    }
  };

  const removeOther = async (d: PushDevice) => {
    setBusy(d.id);
    try {
      await adminService.pushUnsubscribe({ id: d.id });
      await refetch();
    } catch (err) {
      fail(err, "Không gỡ được");
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await adminService.pushTest();
      message.success(`Đã gửi thử tới ${r.ok}/${r.devices} trình duyệt của bạn.`);
      if (r.gone) void refetch();
    } catch (err) {
      fail(err, "Không gửi thử được");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      size="small"
      style={{ margin: "8px 0 12px" }}
      title={
        <Space size={8} wrap>
          <BellOutlined />
          <span>Thông báo đẩy về máy này</span>
          {ok && (on ? <Tag color="green">Đang bật</Tag> : <Tag>Đang tắt</Tag>)}
        </Space>
      }
      extra={
        ok && (
          <Space size={8} wrap>
            {on ? (
              <>
                <Button size="small" type="primary" loading={busy === "test"} onClick={test}>
                  Gửi thử
                </Button>
                <Button size="small" loading={busy === "off"} onClick={disable}>
                  Tắt
                </Button>
              </>
            ) : (
              <Button size="small" type="primary" loading={busy === "on"} disabled={!data || permission === "denied"} onClick={enable}>
                Bật trên máy này
              </Button>
            )}
          </Space>
        )
      }
    >
      <Text type="secondary" style={{ display: "block" }}>
        Hệ thống tự chặn IP nào là báo ngay về máy, kể cả khi bạn không mở trang này. Nhiều IP bị chặn cùng lúc thì gom
        thành một tin{data ? ` mỗi ${Math.round(data.batch_seconds / 60) || 1} phút` : ""}, tối đa{" "}
        {data?.max_per_hour ?? 20} tin mỗi giờ. Chỉ quản trị viên nhận được. Khi có quản trị viên khác cấp quyền, khoá tài
        khoản hay khôi phục dữ liệu, bạn cũng được báo.
      </Text>
      {!ok && (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 8 }}
          message="Trình duyệt này không nhận được thông báo đẩy."
          description="Dùng Edge hoặc Chrome trên máy tính, hay Chrome trên Android. Trên iPhone: thêm trang vào Màn hình chính rồi mở từ biểu tượng đó."
        />
      )}
      {ok && permission === "denied" && (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 8 }}
          message="Trình duyệt đang chặn thông báo của trang này."
          description="Bấm biểu tượng ổ khoá cạnh địa chỉ trang, đổi Thông báo sang Cho phép, rồi tải lại trang."
        />
      )}
      {ok && local && !on && devices.length > 0 && !thisDevice && (
        <Text type="secondary" style={{ display: "block", marginTop: 6 }}>
          Máy này từng bật nhưng máy chủ không còn giữ. Bấm Bật trên máy này để bật lại.
        </Text>
      )}
      {others.length > 0 && (
        <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
          <Text strong style={{ fontSize: 13 }}>
            Máy khác của bạn đang nhận
          </Text>
          {others.map((d) => (
            <span key={d.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <span>{d.ten_thiet_bi || "Trình duyệt"}</span>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {d.last_ok_at ? `nhận lần cuối ${when(d.last_ok_at)}` : `bật lúc ${when(d.created_at)}`}
              </Text>
              <Popconfirm title="Thôi gửi về máy này?" okText="Thôi gửi" cancelText="Giữ" onConfirm={() => removeOther(d)}>
                <Button size="small" type="link" loading={busy === d.id} style={{ padding: 0 }}>
                  Gỡ
                </Button>
              </Popconfirm>
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
