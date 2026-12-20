import { Dimensions, PixelRatio } from 'react-native';

/**
 * Co giãn cỡ chữ theo BỀ RỘNG màn hình (đơn vị dp, không phải pixel).
 *
 * Vì sao cần: cùng một cỡ chữ dp trông rất khác nhau giữa các máy — Realme 5i rộng ~411dp còn vivo
 * V2425A chỉ 360dp (màn phân giải cao hơn nhưng density lớn hơn), nên chữ và nút vốn vừa vặn ở máy
 * này lại chật/xuống dòng ở máy kia. `rf()` lấy 411dp làm mốc thiết kế rồi nhân theo tỉ lệ, chặn
 * trong khoảng 0.86–1.08 để máy rất hẹp không nhỏ tới mức khó đọc và máy tablet không phóng quá to.
 *
 * Dùng cho fontSize (và những khoảng cách gắn liền với chữ). KHÔNG dùng cho bề dày viền, bán kính
 * bo góc hay kích thước icon cố định.
 */
const DESIGN_WIDTH = 411; // máy tham chiếu lúc thiết kế giao diện
const MIN_SCALE = 0.86;
const MAX_SCALE = 1.08;

const { width, height } = Dimensions.get('window');
const shortSide = Math.min(width, height);

export const fontScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, shortSide / DESIGN_WIDTH));

/** Cỡ chữ đã co theo màn hình, làm tròn về bội số pixel để chữ không bị mờ. */
export function rf(size: number): number {
  return PixelRatio.roundToNearestPixel(size * fontScale);
}

/** Màn hẹp (dưới 380dp) — dùng để rút gọn nhãn nút, giảm số cột… */
export const isNarrowScreen = shortSide < 380;
