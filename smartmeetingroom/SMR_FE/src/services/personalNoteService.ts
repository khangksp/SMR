import { request } from "@/api/client";
import type { InkPage, PersonalNote } from "@/types";

export const personalNoteService = {
  list(meetingId: number, documentId?: number) {
    return request<PersonalNote[]>({
      method: "GET",
      url: `/meetings/${meetingId}/notes`,
      params: documentId != null ? { document_id: documentId } : undefined,
    });
  },

  create(
    meetingId: number,
    noiDung: string,
    documentId?: number,
    pin?: { pageNumber: number; posX: number; posY: number; width?: number; height?: number },
  ) {
    return request<PersonalNote>({
      method: "POST",
      url: `/meetings/${meetingId}/notes`,
      data: {
        noi_dung: noiDung,
        document_id: documentId,
        ...(pin && {
          page_number: pin.pageNumber,
          pos_x: pin.posX,
          pos_y: pin.posY,
          width: pin.width,
          height: pin.height,
        }),
      },
    });
  },

  update(meetingId: number, noteId: number, noiDung: string) {
    return request<PersonalNote>({
      method: "PUT",
      url: `/meetings/${meetingId}/notes/${noteId}`,
      data: { noi_dung: noiDung },
    });
  },

  remove(meetingId: number, noteId: number) {
    return request<null>({ method: "DELETE", url: `/meetings/${meetingId}/notes/${noteId}` });
  },

  /** Nét bút / tô sáng của chính mình trên tài liệu (vẽ trên app) — phiên bản hiện tại. */
  ink(meetingId: number, documentId: number) {
    return request<InkPage[]>({ method: "GET", url: `/meetings/${meetingId}/documents/${documentId}/ink` });
  },
};
