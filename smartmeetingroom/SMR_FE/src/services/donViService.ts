import { request } from "@/api/client";
import type { DonVi } from "@/types";

export const donViService = {
  list() {
    return request<DonVi[]>({ method: "GET", url: "/don-vi" });
  },
};
