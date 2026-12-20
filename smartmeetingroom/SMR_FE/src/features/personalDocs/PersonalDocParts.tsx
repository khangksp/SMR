import { useEffect, useState } from "react";
import {
  FileExcelOutlined,
  FileImageOutlined,
  FileOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FileWordOutlined,
} from "@ant-design/icons";
import { Modal, Spin, Typography } from "antd";

import { IMAGE_EXTS, personalDocService, type PersonalDoc } from "@/services/personalDocService";

const { Text } = Typography;

export function FileTypeIcon({ ext, size = 18 }: { ext: string; size?: number }) {
  const style = { fontSize: size };
  if (ext === "pdf") return <FilePdfOutlined style={{ ...style, color: "#d4380d" }} />;
  if (ext === "doc" || ext === "docx" || ext === "odt") return <FileWordOutlined style={{ ...style, color: "#1d4ed8" }} />;
  if (ext === "xls" || ext === "xlsx") return <FileExcelOutlined style={{ ...style, color: "#15803d" }} />;
  if (ext === "ppt" || ext === "pptx") return <FilePptOutlined style={{ ...style, color: "#c2410c" }} />;
  if (IMAGE_EXTS.has(ext)) return <FileImageOutlined style={{ ...style, color: "#7c3aed" }} />;
  if (ext === "txt") return <FileTextOutlined style={{ ...style, color: "#6b7280" }} />;
  return <FileOutlined style={style} />;
}

/** Xem nhanh một tài liệu trong kho: PDF (Word được máy chủ chuyển sang PDF) trong khung, ảnh hiện thẳng. */
export function PersonalDocPreview({ doc, onClose }: { doc: PersonalDoc | null; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) return;
    let alive = true;
    let made: string | null = null;
    setUrl(null);
    setError(null);
    personalDocService
      .previewUrl(doc.id)
      .then((u) => {
        made = u;
        if (alive) setUrl(u);
        else window.URL.revokeObjectURL(u);
      })
      .catch(() => alive && setError("Không mở được tài liệu để xem — hãy tải về."));
    return () => {
      alive = false;
      if (made) window.URL.revokeObjectURL(made);
    };
  }, [doc]);

  const isImage = doc ? IMAGE_EXTS.has(doc.dinh_dang) : false;
  return (
    <Modal
      open={!!doc}
      onCancel={onClose}
      footer={null}
      width={960}
      title={doc?.tieu_de}
      destroyOnHidden
      styles={{ body: { padding: 0 } }}
      style={{ top: 24 }}
    >
      <div style={{ height: "min(78vh, 900px)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {error ? (
          <Text type="secondary">{error}</Text>
        ) : !url ? (
          <Spin tip="Đang mở tài liệu…">
            <div style={{ width: 200, height: 80 }} />
          </Spin>
        ) : isImage ? (
          <img src={url} alt={doc?.tieu_de} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
        ) : (
          <iframe title={doc?.tieu_de} src={url} style={{ width: "100%", height: "100%", border: 0 }} />
        )}
      </div>
    </Modal>
  );
}
