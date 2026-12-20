// public/logo.webp có viền trong suốt rất rộng quanh nội dung thật (ảnh gốc 2124x1036, nội dung
// logo chỉ nằm trong vùng ~1872x564) — nếu hiển thị nguyên file bằng chiều cao cố định thì phần
// logo thấy được sẽ rất nhỏ. Cắt bằng CSS (crop qua overflow: hidden + dịch ảnh) thay vì sửa file
// gốc, để logo hiển thị đúng kích thước mong muốn mà không đụng vào asset gốc.
const NATURAL_WIDTH = 2124;
const NATURAL_HEIGHT = 1036;
const CONTENT_LEFT = 141;
const CONTENT_TOP = 187;
const CONTENT_WIDTH = 1872;
const CONTENT_HEIGHT = 564;

interface BrandMarkProps {
  /** Chiều cao hiển thị của phần logo thấy được (đã cắt bỏ viền trong suốt). */
  size?: number;
}

export function BrandMark({ size = 34 }: BrandMarkProps) {
  const scale = size / CONTENT_HEIGHT;

  return (
    <div
      style={{
        width: CONTENT_WIDTH * scale,
        height: size,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      <img
        src="/logo.webp"
        alt="Trường Đại học Bình Dương"
        style={{
          display: "block",
          maxWidth: "none",
          width: NATURAL_WIDTH * scale,
          height: NATURAL_HEIGHT * scale,
          marginLeft: -CONTENT_LEFT * scale,
          marginTop: -CONTENT_TOP * scale,
        }}
      />
    </div>
  );
}
