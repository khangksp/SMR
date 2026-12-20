import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircleFilled, CloseOutlined, LockOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { App, Button, Card, Input, Modal, Tooltip, Typography } from "antd";
import { useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { opinionPollService } from "@/services/opinionPollService";
import type { OpinionPollDetail, PollResults } from "@/types";

const { Text } = Typography;
const BRAND = "#AD171C";
const AVATAR_BG = ["#2563EB", "#059669", "#D97706", "#7C3AED", "#DB2777", "#0891B2", "#65A30D", "#DC2626"];

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  const first = parts.length > 1 ? parts[0] : "";
  return ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "?";
}

function avatarColor(key: number) {
  return AVATAR_BG[Math.abs(key) % AVATAR_BG.length];
}

/** Ảnh đại diện chữ cái (hệ thống chưa lưu ảnh người dùng). */
export function NameAvatar({ id, name, size = 26 }: { id: number; name: string; size?: number }) {
  return (
    <span
      title={name}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: avatarColor(id),
        color: "#fff",
        fontSize: size * 0.4,
        fontWeight: 700,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        border: "2px solid #fff",
        flex: "none",
      }}
    >
      {initials(name)}
    </span>
  );
}

function AvatarStack({ people, onClick }: { people: { user_id: number; ho_va_ten: string }[]; onClick: () => void }) {
  if (!people.length) return null;
  const shown = people.slice(0, 2);
  const more = people.length - shown.length;
  return (
    <span
      role="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{ display: "inline-flex", alignItems: "center", cursor: "pointer", flex: "none" }}
    >
      {shown.map((p, i) => (
        <span key={p.user_id} style={{ marginLeft: i ? -8 : 0 }}>
          <NameAvatar id={p.user_id} name={p.ho_va_ten} />
        </span>
      ))}
      {more > 0 && (
        <span
          style={{
            marginLeft: -8,
            width: 26,
            height: 26,
            borderRadius: "50%",
            background: "#64748B",
            color: "#fff",
            fontSize: 11,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            border: "2px solid #fff",
          }}
        >
          +{more}
        </span>
      )}
    </span>
  );
}

/** Danh sách ai chọn đáp án nào (kiểu "Vote details" của Zalo). Chỉ có ở phiếu KHÔNG mật. */
function VotersModal({
  open,
  focus,
  options,
  people,
  onClose,
}: {
  open: boolean;
  focus: string | null;
  options: string[];
  people: Record<string, { user_id: number; ho_va_ten: string }[]>;
  onClose: () => void;
}) {
  const list = focus ? [focus] : options;
  return (
    <Modal open={open} onCancel={onClose} footer={null} title={focus ? "Người đã chọn" : "Chi tiết bình chọn"} width={560}>
      <div style={{ maxHeight: "65vh", overflowY: "auto", paddingRight: 4 }}>
        {list.map((opt) => {
          const ps = people[opt] ?? [];
          return (
            <div key={opt} style={{ marginBottom: 16 }}>
              <Text strong style={{ display: "block", marginBottom: 8 }}>
                {opt} ({ps.length})
              </Text>
              {ps.length === 0 ? (
                <Text type="secondary">Chưa ai chọn.</Text>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
                  {ps.map((p) => (
                    <span key={p.user_id} style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <NameAvatar id={p.user_id} name={p.ho_va_ten} size={32} />
                      <Text ellipsis style={{ minWidth: 0 }}>
                        {p.ho_va_ten}
                      </Text>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/**
 * Bình chọn kiểu Zalo: CHẠM đáp án là gửi luôn, chạm lại là bỏ chọn (bỏ hết = rút phiếu); phiếu cho phép
 * thì thêm được lựa chọn mới. Sau khi bầu (hoặc với người không bầu / phiếu đã đóng) mới hiện thanh %, để
 * người chưa bầu không bầu theo số đông. Phiếu thường: thấy ai đã chọn; phiếu mật: không ai thấy.
 *
 * Bấm liên tục nhiều đáp án vẫn nhạy: giao diện đổi ngay (lạc quan), các lần gửi xếp hàng, chỉ gửi trạng
 * thái cuối cùng.
 */
export function PollBoard({ poll, results }: { poll: OpinionPollDetail; results: PollResults | undefined }) {
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const serverMine = useMemo(
    () => (poll.phieu_cua_toi?.trang_thai === "DA_GUI" ? poll.phieu_cua_toi.lua_chon : []),
    [poll.phieu_cua_toi],
  );
  const [picked, setPicked] = useState<string[]>(serverMine);
  const [newOption, setNewOption] = useState("");
  const [adding, setAdding] = useState(false);
  const [voters, setVoters] = useState<{ open: boolean; focus: string | null }>({ open: false, focus: null });

  // hàng đợi gửi: chỉ gửi trạng thái mới nhất, một yêu cầu một lúc
  const desired = useRef<string[] | null>(null);
  const inflight = useRef(false);

  useEffect(() => {
    if (!inflight.current && desired.current === null) setPicked(serverMine);
  }, [serverMine]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["opinion-poll", poll.id] });
    queryClient.invalidateQueries({ queryKey: ["opinion-poll-results", poll.id] });
    queryClient.invalidateQueries({ queryKey: ["opinion-polls"] });
  };

  const flush = async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      while (desired.current !== null) {
        const choice = desired.current;
        desired.current = null;
        try {
          await opinionPollService.vote(poll.id, { lua_chon: choice });
        } catch (err) {
          desired.current = null;
          messageApi.error(err instanceof ApiClientError ? err.message : "Không gửi được, thử lại nhé.");
          setPicked(serverMine);
          break;
        }
      }
    } finally {
      inflight.current = false;
      refresh();
    }
  };

  const canVote = poll.duoc_bau && poll.dang_mo;
  const tap = (opt: string) => {
    if (!canVote) return;
    const on = picked.includes(opt);
    const next = poll.cho_chon_nhieu ? (on ? picked.filter((x) => x !== opt) : [...picked, opt]) : on ? [] : [opt];
    setPicked(next);
    desired.current = next;
    void flush();
  };

  const addOption = async () => {
    const text = newOption.trim();
    if (!text) return;
    setAdding(true);
    try {
      await opinionPollService.addOption(poll.id, text);
      setNewOption("");
      desired.current = null;
      refresh();
    } catch (err) {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không thêm được lựa chọn.");
    } finally {
      setAdding(false);
    }
  };

  const removeOption = async (opt: string) => {
    try {
      await opinionPollService.removeOption(poll.id, opt);
      refresh();
    } catch (err) {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không gỡ được lựa chọn.");
    }
  };

  // Số phiếu hiển thị = của máy chủ, thay phần "phiếu của mình" bằng lựa chọn đang chọn trên màn hình —
  // bấm là thanh % nhảy ngay, không chờ máy chủ.
  const tally = useMemo(() => {
    const t: Record<string, number> = {};
    for (const o of poll.cac_lua_chon) {
      const base = results?.tally[o] ?? 0;
      t[o] = Math.max(0, base - (serverMine.includes(o) ? 1 : 0) + (picked.includes(o) ? 1 : 0));
    }
    return t;
  }, [poll.cac_lua_chon, results, serverMine, picked]);
  const voterCount = Math.max(
    0,
    (results?.tong_da_bau ?? 0) - (serverMine.length ? 1 : 0) + (picked.length ? 1 : 0),
  );
  const totalVotes = Object.values(tally).reduce((a, b) => a + b, 0);
  const voted = picked.length > 0;
  const showBars = !!results && (!poll.duoc_bau || voted || !poll.dang_mo);
  const anonymous = poll.bi_mat;
  const people = results?.nguoi_theo_dap_an ?? {};
  const addedBy = new Map(poll.lua_chon_them.map((x) => [x.lua_chon, x]));
  const isOwner = poll.vai_tro_cua_toi.includes("NGUOI_TAO");

  return (
    <Card
      title="Bình chọn"
      style={{ marginBottom: 16 }}
      extra={
        showBars ? (
          <Text type="secondary">
            {voterCount}/{results?.tong_duoc_hoi ?? 0} người đã trả lời
          </Text>
        ) : null
      }
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 10, fontSize: 13 }}>
        {!poll.dang_mo
          ? poll.trang_thai === "DA_DONG"
            ? "Nội dung này đã đóng — không nhận thêm ý kiến."
            : "Đã quá hạn chót — không nhận thêm ý kiến."
          : canVote
            ? `${poll.cho_chon_nhieu ? "Chọn được nhiều đáp án" : "Chọn một đáp án"} — bấm là gửi ngay, bấm lại để bỏ chọn.`
            : "Bạn không bình chọn ở nội dung này."}
      </Text>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {poll.cac_lua_chon.map((opt) => {
          const on = picked.includes(opt);
          const n = tally[opt] ?? 0;
          const pct = voterCount ? Math.round((n / voterCount) * 100) : 0;
          const add = addedBy.get(opt);
          const othersChose = (people[opt] ?? []).some((p) => p.user_id !== add?.user_id);
          // phiếu mật không biết ai chọn gì → cứ hiện nút, máy chủ từ chối nếu đã có người khác chọn
          const canRemove =
            !!add && poll.dang_mo && (add.user_id === user?.id || isOwner) && (anonymous || !othersChose);
          return (
            <div key={opt} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 20, lineHeight: 1, color: on ? BRAND : "#CBD5E1", flex: "none" }}>
                {on ? (
                  <CheckCircleFilled />
                ) : (
                  <span
                    style={{
                      display: "inline-block",
                      width: 18,
                      height: 18,
                      borderRadius: poll.cho_chon_nhieu ? 4 : "50%",
                      border: "2px solid #CBD5E1",
                      margin: 1,
                    }}
                  />
                )}
              </span>
              <div
                role={canVote ? "button" : undefined}
                tabIndex={canVote ? 0 : undefined}
                onClick={() => tap(opt)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && tap(opt)}
                style={{
                  position: "relative",
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  borderRadius: 8,
                  border: `1px solid ${on ? BRAND : "#E2E8F0"}`,
                  background: "#F8FAFC",
                  cursor: canVote ? "pointer" : "default",
                  padding: "9px 12px",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  transition: "border-color .15s",
                }}
              >
                {showBars && (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: `${pct}%`,
                      background: on ? "#FBE3E4" : "#E2E8F0",
                      transition: "width .25s ease",
                    }}
                  />
                )}
                <span style={{ position: "relative", flex: 1, minWidth: 0 }}>
                  <Text strong={on} style={{ color: on ? "#7F1D1D" : undefined, wordBreak: "break-word" }}>
                    {opt}
                  </Text>
                  {add && (
                    <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                      {add.ho_va_ten ? `Thêm bởi ${add.ho_va_ten}` : "Lựa chọn được thêm"}
                    </Text>
                  )}
                </span>
                {showBars && !anonymous && (
                  <span style={{ position: "relative" }}>
                    <AvatarStack people={people[opt] ?? []} onClick={() => setVoters({ open: true, focus: opt })} />
                  </span>
                )}
                {canRemove && (
                  <Tooltip title="Gỡ lựa chọn này">
                    <Button
                      size="small"
                      type="text"
                      icon={<CloseOutlined />}
                      style={{ position: "relative" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeOption(opt);
                      }}
                    />
                  </Tooltip>
                )}
              </div>
              <span
                style={{
                  width: 34,
                  textAlign: "right",
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  color: on ? BRAND : "#334155",
                  flex: "none",
                }}
              >
                {showBars ? n : ""}
              </span>
            </div>
          );
        })}
      </div>

      {canVote && poll.cho_y_kien_khac && (
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <Input
            value={newOption}
            onChange={(e) => setNewOption(e.target.value)}
            onPressEnter={() => void addOption()}
            maxLength={200}
            placeholder="Thêm lựa chọn khác…"
          />
          <Button icon={<PlusOutlined />} loading={adding} disabled={!newOption.trim()} onClick={() => void addOption()}>
            Thêm
          </Button>
        </div>
      )}

      {showBars && (
        <div style={{ marginTop: 12 }}>
          {anonymous ? (
            <Text type="secondary" style={{ fontSize: 13 }}>
              <LockOutlined /> Biểu quyết mật: không ai xem được ai đã chọn đáp án nào.
            </Text>
          ) : (
            <Button type="link" style={{ padding: 0 }} onClick={() => setVoters({ open: true, focus: null })}>
              {voterCount} người đã bình chọn, {totalVotes} lượt chọn <RightOutlined />
            </Button>
          )}
        </div>
      )}

      {!anonymous && (
        <VotersModal
          open={voters.open}
          focus={voters.focus}
          options={poll.cac_lua_chon}
          people={people}
          onClose={() => setVoters({ open: false, focus: null })}
        />
      )}
    </Card>
  );
}
