import type { FormRule } from "antd";
import type { Dayjs } from "dayjs";

/** Rule cho ô "Thời gian kết thúc": phải sau giờ bắt đầu (BE cũng chặn — services/meeting.py). */
export const endAfterStartRule: FormRule = ({ getFieldValue }) => ({
  validator(_, value?: Dayjs) {
    const start: Dayjs | undefined = getFieldValue("thoi_gian_bat_dau");
    if (value && start && !value.isAfter(start)) {
      return Promise.reject(new Error("Thời gian kết thúc phải sau thời gian bắt đầu."));
    }
    return Promise.resolve();
  },
});
