import { useEffect, useState } from "react";
import { DeleteOutlined, DownloadOutlined, EyeOutlined, InboxOutlined, LockOutlined, UploadOutlined } from "@ant-design/icons";
import { App, Button, Card, Input, Popconfirm, Progress, Table, Tooltip, Typography, Upload } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { FileTypeIcon, PersonalDocPreview } from "@/features/personalDocs/PersonalDocParts";
import {
  ACCEPT_EXTS,
  formatBytes,
  personalDocService,
  PERSONAL_DOCS_KEY,
  PREVIEWABLE,
  type PersonalDoc,
} from "@/services/personalDocService";

const { Title, Text } = Typography;

/** "Tài liệu của tôi": kho riêng của từng người. */
export function PersonalDocsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<PersonalDoc | null>(null);
  const [queue, setQueue] = useState<{ done: number; total: number } | null>(null);

  // gõ xong 300ms mới tìm, đỡ gọi máy chủ mỗi phím
  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const { data, isLoading } = useQuery({
    queryKey: [...PERSONAL_DOCS_KEY, search],
    queryFn: () => personalDocService.list(search || undefined),
  });
  const items = data?.items ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: PERSONAL_DOCS_KEY });
  const onError = (err: unknown) => message.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");

  /** Gửi lần lượt từng file (đỡ dồn nhiều file lớn cùng lúc); lỗi ở file nào thì báo file đó, các file khác vẫn lên. */
  const uploadAll = async (files: File[]) => {
    setQueue({ done: 0, total: files.length });
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      try {
        await personalDocService.upload(files[i]);
        ok++;
      } catch (err) {
        message.error(`${files[i].name}: ${err instanceof ApiClientError ? err.message : "tải lên thất bại."}`);
      }
      setQueue({ done: i + 1, total: files.length });
    }
    setQueue(null);
    if (ok) message.success(ok === 1 ? "Đã thêm vào kho." : `Đã thêm ${ok} tài liệu vào kho.`);
    refresh();
  };

  const uploadProps = {
    multiple: true,
    accept: ACCEPT_EXTS,
    showUploadList: false,
    disabled: !!queue,
    // antd gọi beforeUpload cho từng file; chỉ xử lý một lần với cả danh sách
    beforeUpload: (file: File, list: File[]) => {
      if (file === list[0]) void uploadAll(list);
      return false;
    },
  };

  const rename = useMutation({
    mutationFn: ({ id, ten }: { id: number; ten: string }) => personalDocService.rename(id, ten),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => personalDocService.remove(id),
    onSuccess: () => {
      message.success("Đã xoá khỏi kho.");
      refresh();
    },
    onError,
  });

  const used = data?.da_dung ?? 0;
  const limit = data?.gioi_han ?? 0;
  const percent = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const empty = !isLoading && items.length === 0 && !search;

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 4 }}>
        Tài liệu của tôi
      </Title>
      <Text type="secondary" style={{ display: "block", marginBottom: 14 }}>
        <LockOutlined /> Chỉ mình bạn thấy. Giữ sẵn quy chế, mẫu biểu, báo cáo hay dùng; khi làm Thư ký có thể đưa
        thẳng vào cuộc họp. Tài liệu của cuộc họp cũng lưu về đây được để đọc lại sau.
      </Text>
      <Card size="small" styles={{ body: { padding: 14 } }}>
        {empty ? (
          <Upload.Dragger {...uploadProps}>
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p>Kho đang trống — kéo thả hoặc bấm để thêm tài liệu</p>
            <p className="ant-upload-hint">PDF, Word, Excel, PowerPoint, ảnh… chọn được nhiều file cùng lúc.</p>
          </Upload.Dragger>
        ) : (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <Upload {...uploadProps}>
                <Button type="primary" icon={<UploadOutlined />} loading={!!queue}>
                  {queue ? `Đang tải ${queue.done}/${queue.total}` : "Thêm tài liệu"}
                </Button>
              </Upload>
              <Input.Search
                allowClear
                placeholder="Tìm theo tên"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                style={{ width: 260, maxWidth: "100%" }}
              />
              <div style={{ marginLeft: "auto", minWidth: 180, maxWidth: "100%", flex: "0 1 240px" }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Đã dùng {formatBytes(used)} / {formatBytes(limit)}
                </Text>
                <Progress
                  percent={percent}
                  showInfo={false}
                  size="small"
                  status={percent >= 90 ? "exception" : "normal"}
                  style={{ margin: 0 }}
                />
              </div>
            </div>
            <Table<PersonalDoc>
              rowKey="id"
              size="small"
              loading={isLoading}
              dataSource={items}
              pagination={items.length > 20 ? { pageSize: 20, size: "small", showSizeChanger: false } : false}
              locale={{ emptyText: search ? "Không có tài liệu nào khớp." : "Kho đang trống." }}
              scroll={{ x: "max-content" }}
              columns={[
                {
                  title: "Tài liệu",
                  render: (_, d) => (
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", minWidth: 220, maxWidth: 560 }}>
                      <span style={{ paddingTop: 2 }}>
                        <FileTypeIcon ext={d.dinh_dang} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <Typography.Text
                          strong
                          editable={{
                            tooltip: "Đổi tên",
                            maxLength: 300,
                            onChange: (next) => {
                              const ten = next.trim();
                              if (ten && ten !== d.tieu_de) rename.mutate({ id: d.id, ten });
                            },
                          }}
                          style={{ marginBottom: 0 }}
                        >
                          {d.tieu_de}
                        </Typography.Text>
                        <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                          {d.ten_file} · {formatBytes(d.kich_thuoc)}
                          {d.nguon_meeting_id && (
                            <>
                              {" · từ "}
                              <Link to={ROUTES.MEETING_DETAIL(d.nguon_meeting_id, "documents")}>
                                {d.nguon_meeting_title ?? `cuộc họp #${d.nguon_meeting_id}`}
                              </Link>
                            </>
                          )}
                        </Text>
                      </div>
                    </div>
                  ),
                },
                {
                  title: "Ngày thêm",
                  dataIndex: "created_at",
                  width: 140,
                  responsive: ["md"],
                  render: (v: string) => dayjs(v).format("DD/MM/YYYY HH:mm"),
                },
                {
                  title: "",
                  width: 110,
                  align: "right",
                  render: (_, d) => (
                    <span style={{ whiteSpace: "nowrap" }}>
                      {PREVIEWABLE.has(d.dinh_dang) && (
                        <Tooltip title="Xem">
                          <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => setViewing(d)} aria-label="Xem" />
                        </Tooltip>
                      )}
                      <Tooltip title="Tải về">
                        <Button
                          type="text"
                          size="small"
                          icon={<DownloadOutlined />}
                          aria-label="Tải về"
                          onClick={() => personalDocService.download(d).catch(() => message.error("Tải file thất bại."))}
                        />
                      </Tooltip>
                      <Popconfirm
                        title={`Xoá "${d.tieu_de}" khỏi kho?`}
                        description="Bản đã đưa vào cuộc họp (nếu có) vẫn giữ nguyên."
                        okText="Xoá"
                        okButtonProps={{ danger: true }}
                        cancelText="Đóng"
                        onConfirm={() => remove.mutate(d.id)}
                      >
                        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xoá" />
                      </Popconfirm>
                    </span>
                  ),
                },
              ]}
            />
          </>
        )}
      </Card>
      <PersonalDocPreview doc={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
