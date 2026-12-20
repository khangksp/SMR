import React, { useState } from 'react';
import { getDocumentStatusBadge } from '@/utils/document';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';

import {
  documentFeedbackFileEndpoint,
  documentFileEndpoint,
  documentVersionFileEndpoint,
} from '@/services/documentService';
import { displayFilename } from '@/utils/files';
import { PersonalDocPickerModal } from '@/components/document/PersonalDocPickerModal';
import { attachPersonalDocToMeeting, saveMeetingDocToPersonal } from '@/services/personalDocService';

import { documentWindow } from '@/utils/documentDeadline';
import { rf } from '@/utils/responsive';
import type { DocumentReviewLog } from '@/types';

import { DocumentDeadlineBox, useNowTick } from '../DocumentDeadlineBox';
import { useFileActions } from '../hooks/useFileActions';
import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

const REVIEW_ACTION: Record<DocumentReviewLog['hanh_dong'], { label: string; color: string }> = {
  GUI_DUYET: { label: 'gửi Chủ trì duyệt', color: '#2563EB' },
  TRA_VE: { label: 'trả về soạn lại', color: '#DC2626' },
  DUYET_THAM_VAN: { label: 'duyệt, chuyển tham vấn', color: '#059669' },
  DUYET_CHOT: { label: 'duyệt và chốt', color: '#059669' },
  GOP_Y: { label: 'gửi góp ý', color: '#D97706' },
  HOAN_THIEN: { label: 'nộp bản hoàn thiện', color: '#2563EB' },
  DUYET_CUOI: { label: 'duyệt lần cuối, chốt', color: '#059669' },
};

/** "Trao đổi khi duyệt" — 3 bước gần nhất, giống web. Công khai cho mọi người trong cuộc họp. */
function ReviewThread({ logs }: { logs: DocumentReviewLog[] }) {
  if (!logs.length) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={{ marginTop: 8, backgroundColor: '#F8FAFC', borderRadius: 8, padding: 10, gap: 8 }}>
      <Text style={{ fontSize: rf(12), fontWeight: '700', color: '#0F172A' }}>
        Trao đổi khi duyệt ({logs.length})
      </Text>
      {logs.slice(-3).map((log) => {
        const a = REVIEW_ACTION[log.hanh_dong];
        const d = new Date(log.created_at);
        return (
          <View key={log.id} style={{ borderLeftWidth: 3, borderLeftColor: a?.color ?? '#94A3B8', paddingLeft: 8 }}>
            <Text style={{ fontSize: rf(12), color: '#334155' }}>
              <Text style={{ fontWeight: '700' }}>{log.nguoi_thuc_hien ?? 'Ai đó'}</Text> {a?.label ?? log.hanh_dong}
              <Text style={{ color: '#94A3B8' }}>{`  ${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`}</Text>
            </Text>
            {log.noi_dung ? (
              <Text style={{ fontSize: rf(12), color: '#0F172A', marginTop: 2 }}>{log.noi_dung}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** Tab DOCUMENTS — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function DocumentsTab() {
  const ctx = useMeetingDetailContext();
  const {
    documents,
    setModalType,
    setSelectedDoc,
    setModalInputText,
    setPreviewDoc,
    triggerHaptic,
    isChair,
    isSecretary,
    isConsultant,
    handleSubmitDoc,
    handleChairReview,
    handleFinalApprove,
    handleForceFinalize,
    handleUploadDocuments,
    isActionLoading,
    meetingId,
    meeting,
    loadMeetingData,
  } = ctx;
  const { openFile, busyEndpoint } = useFileActions();
  // Kho tài liệu cá nhân: Thư ký đưa tài liệu trong kho vào cuộc họp; ai xem được tài liệu thì lưu về kho được.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [savingDocId, setSavingDocId] = useState<number | null>(null);

  const saveToMyDocs = async (docId: number) => {
    if (savingDocId) return;
    setSavingDocId(docId);
    try {
      await saveMeetingDocToPersonal(meetingId, docId);
      triggerHaptic('success');
      Alert.alert('Đã lưu', 'Tài liệu đã được lưu vào "Tài liệu của tôi" (Hồ sơ → Tài liệu của tôi).');
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Không lưu được', e?.message || 'Vui lòng thử lại.');
    } finally {
      setSavingDocId(null);
    }
  };

  const attachFromMyDocs = async (picked: { id: number; tieu_de: string }[]) => {
    let done = 0;
    try {
      for (const d of picked) {
        await attachPersonalDocToMeeting(meetingId, d.id, d.tieu_de);
        done += 1;
      }
      triggerHaptic('success');
      setPickerOpen(false);
      Alert.alert('Thành công', done === 1 ? 'Đã đưa tài liệu vào cuộc họp.' : `Đã đưa ${done} tài liệu vào cuộc họp.`);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Chưa đưa xong', done > 0 ? `Đã đưa ${done}/${picked.length}. ${e?.message ?? ''}` : e?.message || 'Vui lòng thử lại.');
    } finally {
      if (done > 0) loadMeetingData(false);
    }
  };
  // Quá hạn nộp: không tải tài liệu mới. Quá hạn duyệt: ẩn mọi bước duyệt (BE cũng chặn).
  const now = useNowTick();
  const { submitOpen, reviewOpen } = documentWindow(meeting, now);

  const FileButton = ({ endpoint, name, label }: { endpoint: string; name: string; label?: string }) => (
    <TouchableOpacity
      style={styles.fileOpenBtn}
      onPress={() => openFile(endpoint, name)}
      disabled={busyEndpoint === endpoint}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      {busyEndpoint === endpoint ? (
        <ActivityIndicator size="small" color="#AD171C" />
      ) : (
        <Ionicons name="open-outline" size={13} color="#AD171C" />
      )}
      <Text style={styles.fileOpenBtnText}>{label ?? 'Mở'}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.tabSection}>
      {meeting && <DocumentDeadlineBox meeting={meeting} isChair={isChair} />}
      {isSecretary && (
        <View style={styles.tabToolbar}>
          <TouchableOpacity
            style={[styles.btnTabPrimary, !submitOpen && { opacity: 0.45 }]}
            onPress={handleUploadDocuments}
            disabled={isActionLoading || !submitOpen}
            activeOpacity={0.8}
          >
            <Ionicons name="cloud-upload-outline" size={16} color="#FFFFFF" />
            <Text style={styles.btnTabPrimaryText}>{submitOpen ? 'Tải tài liệu lên' : 'Đã hết hạn nộp'}</Text>
          </TouchableOpacity>
          {submitOpen && (
            <TouchableOpacity
              style={styles.btnTabGhost}
              onPress={() => {
                triggerHaptic('light');
                setPickerOpen(true);
              }}
              disabled={isActionLoading}
              activeOpacity={0.8}
            >
              <Ionicons name="folder-open-outline" size={16} color="#AD171C" />
              <Text style={styles.btnTabGhostText}>Từ kho của tôi</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {isSecretary && (
        <PersonalDocPickerModal visible={pickerOpen} onClose={() => setPickerOpen(false)} onPick={attachFromMyDocs} />
      )}
      {documents.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="folder-open-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có tài liệu nào trong cuộc họp này.</Text>
        </View>
      ) : (
        documents.map((doc) => {
          const docBadge = getDocumentStatusBadge(doc.trang_thai);
          const hasFeedbacks = doc.feedbacks && doc.feedbacks.length > 0;
          const hasDocActions =
            reviewOpen &&
            ((isSecretary && (doc.trang_thai === 'DANG_SOAN' || doc.trang_thai === 'DA_NHAN_GOP_Y')) ||
            (isChair &&
              (doc.trang_thai === 'CHO_CHU_TRI_DUYET' ||
                doc.trang_thai === 'CHO_DUYET_CUOI' ||
                ['DANG_THAM_VAN', 'DA_NHAN_GOP_Y'].includes(doc.trang_thai))) ||
            (isConsultant && doc.trang_thai === 'DANG_THAM_VAN'));

          return (
            <View key={doc.id} style={styles.docCard}>
              <TouchableOpacity
                style={styles.docHeader}
                onPress={() => {
                  triggerHaptic('light');
                  setPreviewDoc(doc);
                }}
                activeOpacity={0.7}
              >
                <View style={styles.docTitleRow}>
                  <Ionicons name="document-attach-outline" size={20} color="#AD171C" />
                  <Text style={styles.docTitle} numberOfLines={2}>
                    {doc.tieu_de}
                  </Text>
                  <View style={styles.btnQuickView}>
                    <Ionicons name="eye-outline" size={13} color="#AD171C" />
                    <Text style={styles.btnQuickViewText}>Xem</Text>
                  </View>
                </View>

                <View style={styles.docMetaRow}>
                  <View
                    style={[
                      styles.docBadge,
                      { backgroundColor: docBadge.bgColor, borderColor: docBadge.borderColor },
                    ]}
                  >
                    <Ionicons
                      name={docBadge.iconName as any}
                      size={12}
                      color={docBadge.color}
                      style={{ marginRight: 3 }}
                    />
                    <Text style={[styles.docBadgeText, { color: docBadge.color }]}>{docBadge.label}</Text>
                  </View>
                  <View style={styles.versionBadge}>
                    <Text style={styles.versionBadgeText}>Phiên bản {doc.version}</Text>
                  </View>
                </View>
              </TouchableOpacity>

              {/* File hiện tại + các phiên bản cũ — mở bằng app ngoài (PDF/DOCX/XLSX...) */}
              <View style={styles.fileRow}>
                <Ionicons name="document-outline" size={14} color="#64748B" />
                <Text style={styles.fileRowText} numberOfLines={1}>
                  {displayFilename(doc.file_path)}
                </Text>
                <FileButton
                  endpoint={documentFileEndpoint(meetingId, doc.id)}
                  name={displayFilename(doc.file_path)}
                />
                <TouchableOpacity
                  style={styles.fileOpenBtn}
                  onPress={() => saveToMyDocs(doc.id)}
                  disabled={savingDocId === doc.id}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityLabel="Lưu vào Tài liệu của tôi"
                >
                  {savingDocId === doc.id ? (
                    <ActivityIndicator size="small" color="#AD171C" />
                  ) : (
                    <Ionicons name="bookmark-outline" size={13} color="#AD171C" />
                  )}
                  <Text style={styles.fileOpenBtnText}>Lưu</Text>
                </TouchableOpacity>
              </View>
              {doc.previous_versions && doc.previous_versions.length > 0
                ? doc.previous_versions.map((v) => (
                    <View key={v.id} style={styles.fileRow}>
                      <Ionicons name="time-outline" size={14} color="#94A3B8" />
                      <Text style={[styles.fileRowText, { color: '#94A3B8' }]} numberOfLines={1}>
                        Phiên bản {v.version} · {displayFilename(v.file_path)}
                      </Text>
                      <FileButton
                        endpoint={documentVersionFileEndpoint(meetingId, doc.id, v.id)}
                        name={displayFilename(v.file_path)}
                      />
                    </View>
                  ))
                : null}

              {/* Lý do trả về chỉ còn ý nghĩa khi tài liệu đang chờ Thư ký sửa; sau đó xem trong lịch sử. */}
              {doc.trang_thai === 'DANG_SOAN' && doc.chair_comment ? (
                <View style={styles.chairCommentBox}>
                  <Ionicons name="alert-circle" size={16} color="#DC2626" />
                  <Text style={styles.chairCommentText}>
                    <Text style={{ fontWeight: '700' }}>Chủ trì trả về: </Text>
                    {doc.chair_comment}
                  </Text>
                </View>
              ) : null}
              <ReviewThread logs={doc.lich_su_duyet ?? []} />

              {hasFeedbacks && (
                <View style={styles.feedbackSection}>
                  <Text style={styles.feedbackSectionTitle}>
                    Ý kiến góp ý tham vấn ({doc.feedbacks.length}):
                  </Text>
                  {doc.feedbacks.map((fb) => (
                    <View key={fb.id} style={styles.feedbackItem}>
                      <Ionicons name="chatbubble-ellipses-outline" size={14} color="#7C3AED" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.feedbackAuthor}>
                          {fb.don_vi_tham_van?.ho_va_ten || 'Đơn vị tham vấn'}
                        </Text>
                        <Text style={styles.feedbackContent}>{fb.noi_dung}</Text>
                        {fb.file_path ? (
                          <View style={styles.fileRow}>
                            <Ionicons name="attach-outline" size={13} color="#7C3AED" />
                            <Text style={styles.fileRowText} numberOfLines={1}>
                              {displayFilename(fb.file_path)}
                            </Text>
                            <FileButton
                              endpoint={documentFeedbackFileEndpoint(meetingId, doc.id, fb.id)}
                              name={displayFilename(fb.file_path)}
                            />
                          </View>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {hasDocActions && (
                <View style={styles.docActionContainer}>
                  {isSecretary && doc.trang_thai === 'DANG_SOAN' && (
                    <TouchableOpacity
                      style={[styles.btnDocAction, { backgroundColor: '#AD171C' }]}
                      disabled={isActionLoading}
                      onPress={() => handleSubmitDoc(doc)}
                    >
                      <Ionicons name="send-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.btnDocActionText}>Gửi Chủ trì duyệt</Text>
                    </TouchableOpacity>
                  )}

                  {isSecretary && doc.trang_thai === 'DA_NHAN_GOP_Y' && (
                    <TouchableOpacity
                      style={[styles.btnDocAction, { backgroundColor: '#D97706' }]}
                      disabled={isActionLoading}
                      onPress={() => {
                        setSelectedDoc(doc);
                        setModalInputText(doc.tieu_de);
                        setModalType('REVISE');
                      }}
                    >
                      <Ionicons name="refresh-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.btnDocActionText}>Hoàn thiện & nộp bản mới</Text>
                    </TouchableOpacity>
                  )}

                  {isChair && doc.trang_thai === 'CHO_CHU_TRI_DUYET' && (
                    <View style={styles.chairActionGrid}>
                      <TouchableOpacity
                        style={[styles.btnDocAction, { backgroundColor: '#059669', flex: 1 }]}
                        disabled={isActionLoading}
                        onPress={() => handleChairReview(doc, true, false)}
                      >
                        <Ionicons name="checkmark-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.btnDocActionText}>Duyệt tham vấn</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.btnDocAction, { backgroundColor: '#7C3AED', flex: 1 }]}
                        disabled={isActionLoading}
                        onPress={() => handleChairReview(doc, true, true)}
                      >
                        <Ionicons name="checkmark-done-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.btnDocActionText}>Chốt luôn</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.btnDocAction, { backgroundColor: '#DC2626' }]}
                        disabled={isActionLoading}
                        onPress={() => handleChairReview(doc, false, false)}
                      >
                        <Ionicons name="close-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.btnDocActionText}>Trả về</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {isChair && doc.trang_thai === 'CHO_DUYET_CUOI' && (
                    <TouchableOpacity
                      style={[styles.btnDocAction, { backgroundColor: '#059669' }]}
                      disabled={isActionLoading}
                      onPress={() => handleFinalApprove(doc)}
                    >
                      <Ionicons name="checkmark-done-circle-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.btnDocActionText}>Phê duyệt chốt tài liệu</Text>
                    </TouchableOpacity>
                  )}

                  {isChair && ['DANG_THAM_VAN', 'DA_NHAN_GOP_Y'].includes(doc.trang_thai) && (
                    <TouchableOpacity
                      style={[styles.btnDocAction, { backgroundColor: '#475569' }]}
                      disabled={isActionLoading}
                      onPress={() => handleForceFinalize(doc)}
                    >
                      <Ionicons name="flash-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.btnDocActionText}>Chốt nhanh (Bỏ qua tham vấn)</Text>
                    </TouchableOpacity>
                  )}

                  {isConsultant && doc.trang_thai === 'DANG_THAM_VAN' && (
                    <TouchableOpacity
                      style={[styles.btnDocAction, { backgroundColor: '#7C3AED' }]}
                      disabled={isActionLoading}
                      onPress={() => {
                        setSelectedDoc(doc);
                        setModalInputText('');
                        setModalType('FEEDBACK');
                      }}
                    >
                      <Ionicons name="chatbubble-outline" size={14} color="#FFFFFF" />
                      <Text style={styles.btnDocActionText}>Gửi ý kiến góp ý</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}
