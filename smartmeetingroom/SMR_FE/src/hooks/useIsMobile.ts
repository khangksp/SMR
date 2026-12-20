import { Grid } from "antd";

/** Màn hẹp kiểu điện thoại (dưới breakpoint md = 768px của antd). Lần vẽ đầu chưa đo xong thì coi là máy tính. */
export function useIsMobile() {
  const screens = Grid.useBreakpoint();
  return screens.md === false;
}
