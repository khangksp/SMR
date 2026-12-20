import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Image,
  ScrollView,
  TextInput,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Document, InkPage, InkStroke, PersonalNote } from '@/types';
import { API_BASE_URL } from '@/utils/config';
import { getAuthToken } from '@/utils/apiClient';
import { getDocumentStatusBadge } from '@/utils/document';
import { formatMeetingDateTime } from '@/utils/date';
import { getPersonalNotes, createPersonalNote, deletePersonalNote, getDocumentInk, saveDocumentInk } from '@/services/noteService';
import { setReading } from '@/services/documentService';
import { PdfAnnotator } from '@/components/document/PdfAnnotator';
import { rf } from '@/utils/responsive';
import { triggerHaptic } from '@/utils/haptics';

/** Văn bản máy chủ chuyển được sang PDF để xem ngay trong app (giống kẹp tài liệu trên web). */
const WORD_EXTS = ['doc', 'docx', 'odt', 'rtf'];

interface DocumentViewerModalProps {
  visible: boolean;
  onClose: () => void;
  meetingId: number;
  document: Document | null;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  visible,
  onClose,
  meetingId,
  document,
}) => {
  const insets = useSafeAreaInsets();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'pdf' | 'image' | 'text' | 'other'>('pdf');
  const [fileName, setFileName] = useState<string>('');
  const [fileSizeStr, setFileSizeStr] = useState<string>('');

  // Ghi chú cá nhân (Personal Notes)
  const [personalNotes, setPersonalNotes] = useState<PersonalNote[]>([]);
  const [isNotesModalVisible, setIsNotesModalVisible] = useState(false);
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNotePage, setNewNotePage] = useState('1');
  const [isSavingNote, setIsSavingNote] = useState(false);
  // Nét vẽ tay / tô sáng (PdfAnnotator): nạp 1 lần khi mở tài liệu, sau đó chỉ lưu thay đổi theo trang
  const [inkPages, setInkPages] = useState<InkPage[]>([]);
  const inkTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const inkPending = useRef<Record<number, InkStroke[]>>({});
  // Ghim ghi chú chữ: chạm vào trang (công cụ Ghi chú) → hộp nhập nội dung
  const [placing, setPlacing] = useState<{ page: number; x: number; y: number } | null>(null);
  const [placeText, setPlaceText] = useState('');


  // Đang đọc tài liệu → báo máy chủ (nhân vật 3D của mình cầm tập giấy lên đọc, lật theo trang); đóng là đặt xuống.
  // Báo lại mỗi 40 s cho máy chủ biết vẫn còn đọc (quá 90 s không báo thì coi như đã đặt xuống).
  const [readingPage, setReadingPage] = useState(1);
  useEffect(() => {
    if (!visible || !document || !meetingId) return;
    const report = () =>
      setReading(meetingId, { reading: true, document_id: document.id, mode: 'doc', trang: readingPage }).catch(() => undefined);
    const first = setTimeout(report, 250);
    const beat = setInterval(report, 40_000);
    return () => {
      clearTimeout(first);
      clearInterval(beat);
    };
  }, [visible, document, meetingId, readingPage]);
  useEffect(() => {
    if (!visible || !document || !meetingId) return;
    setReadingPage(1);
    return () => {
      setReading(meetingId, { reading: false }).catch(() => undefined);
    };
  }, [visible, document, meetingId]);

  const loadNotes = useCallback(async (docId: number) => {
    try {
      const notes = await getPersonalNotes(meetingId, docId);
      setPersonalNotes(notes);
    } catch (e) {
      console.warn('[DocViewer] Lỗi tải ghi chú cá nhân:', e);
    }
  }, [meetingId]);

  useEffect(() => {
    if (!visible || !document || !meetingId) {
      setFileBase64(null);
      setError(null);
      setPersonalNotes([]);
      setInkPages([]);
      setIsNotesModalVisible(false);
      return;
    }

    let isMounted = true;

    const loadDocumentData = async () => {
      setIsLoading(true);
      setError(null);

      // Xác định định dạng tệp từ file_path
      const path = document.file_path || '';
      const extractedName = path.split('/').pop() || document.tieu_de || 'Tài liệu';
      setFileName(extractedName);

      const ext = path.split('.').pop()?.toLowerCase() || '';
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) {
        setFileType('image');
      } else if (['txt', 'log', 'json'].includes(ext)) {
        setFileType('text');
      } else if (['pdf', ...WORD_EXTS].includes(ext) || !ext) {
        // Word / ODT / RTF: máy chủ chuyển sẵn sang PDF (…/preview) → xem, vẽ, ghim ghi chú như PDF
        setFileType('pdf');
      } else {
        setFileType('other');
      }

      try {
        const token = await getAuthToken();
        const fileUrl = `${API_BASE_URL}/meetings/${meetingId}/documents/${document.id}/${WORD_EXTS.includes(ext) ? 'preview' : 'file'}`;

        console.log('[DocViewer] 📥 Đang tải tệp & ghi chú cá nhân:', fileUrl);

        // Tải song song tệp tài liệu và danh sách ghi chú riêng tư của chính user
        const [fileResponse] = await Promise.all([
          fetch(fileUrl, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),
          loadNotes(document.id),
          getDocumentInk(meetingId, document.id)
            .then((pages) => isMounted && setInkPages(pages))
            .catch(() => isMounted && setInkPages([])),
        ]);

        if (!fileResponse.ok) {
          throw new Error(`Máy chủ phản hồi mã lỗi ${fileResponse.status}`);
        }

        const blob = await fileResponse.blob();
        console.log('[DocViewer] ✅ Nhận blob tệp:', blob.size, 'bytes, type:', blob.type);

        // Định dạng kích thước tệp
        if (blob.size < 1024) {
          setFileSizeStr(`${blob.size} B`);
        } else if (blob.size < 1024 * 1024) {
          setFileSizeStr(`${(blob.size / 1024).toFixed(1)} KB`);
        } else {
          setFileSizeStr(`${(blob.size / (1024 * 1024)).toFixed(1)} MB`);
        }

        // Đọc blob thành Data URL (Base64)
        const reader = new FileReader();
        reader.onloadend = () => {
          if (isMounted) {
            const resultStr = reader.result as string;
            setFileBase64(resultStr);
            setIsLoading(false);
          }
        };
        reader.onerror = () => {
          if (isMounted) {
            triggerHaptic('error');
            setError('Lỗi khi giải mã tệp tài liệu.');
            setIsLoading(false);
          }
        };
        reader.readAsDataURL(blob);

      } catch (err: any) {
        console.error('[DocViewer] ❌ Lỗi tải tài liệu:', err);
        if (isMounted) {
          triggerHaptic('error');
          setError(err.message || 'Không thể kết nối đến máy chủ để tải tệp.');
          setIsLoading(false);
        }
      }
    };

    loadDocumentData();

    return () => {
      isMounted = false;
    };
  }, [visible, document, meetingId, loadNotes]);

  // Thêm ghi chú cá nhân mới
  const handleAddNote = async () => {
    if (!document || !newNoteContent.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập nội dung ghi chú.');
      return;
    }

    const pageNum = parseInt(newNotePage, 10);
    setIsSavingNote(true);
    try {
      await createPersonalNote(meetingId, {
        document_id: document.id,
        noi_dung: newNoteContent.trim(),
        page_number: isNaN(pageNum) || pageNum < 1 ? 1 : pageNum,
      });
      triggerHaptic('success');
      setNewNoteContent('');
      await loadNotes(document.id);
      Alert.alert('Thành công', 'Đã lưu ghi chú cá nhân của bạn.');
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể lưu ghi chú.');
    } finally {
      setIsSavingNote(false);
    }
  };

  // Xóa ghi chú cá nhân
  const handleDeleteNote = (noteId: number) => {
    triggerHaptic('medium');
    Alert.alert(
      'Xác nhận xóa',
      'Bạn có chắc chắn muốn xóa ghi chú riêng này không?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            try {
              await deletePersonalNote(meetingId, noteId);
              triggerHaptic('success');
              if (document) {
                await loadNotes(document.id);
              }
            } catch (e: any) {
              triggerHaptic('error');
              Alert.alert('Lỗi', e.message || 'Không thể xóa ghi chú.');
            }
          },
        },
      ]
    );
  };

  // Lưu nét của 1 trang sau khi người dùng ngừng vẽ 0,6 giây (vẽ liên tục không gọi máy chủ liên tục)
  const saveInkNow = useCallback(
    (page: number) => {
      const strokes = inkPending.current[page];
      if (!document || !strokes) return;
      delete inkPending.current[page];
      saveDocumentInk(meetingId, document.id, page, strokes).catch((e: any) => {
        console.warn('[DocViewer] Lỗi lưu nét vẽ:', e?.message);
        Alert.alert('Chưa lưu được nét vẽ', 'Kiểm tra kết nối mạng rồi vẽ tiếp, nét mới sẽ được lưu lại.');
      });
    },
    [document, meetingId],
  );
  const onInkChange = (page: number, strokes: InkStroke[]) => {
    inkPending.current[page] = strokes;
    clearTimeout(inkTimers.current[page]);
    inkTimers.current[page] = setTimeout(() => saveInkNow(page), 600);
  };
  // Đóng tài liệu: lưu ngay các trang còn đang chờ
  useEffect(() => {
    if (visible) return;
    Object.keys(inkPending.current).forEach((p) => {
      clearTimeout(inkTimers.current[Number(p)]);
      saveInkNow(Number(p));
    });
  }, [visible, saveInkNow]);

  const savePlacedNote = async () => {
    if (!document || !placing || !placeText.trim()) return;
    setIsSavingNote(true);
    try {
      await createPersonalNote(meetingId, {
        document_id: document.id,
        noi_dung: placeText.trim(),
        page_number: placing.page,
        pos_x: Math.round(placing.x * 10000) / 10000,
        pos_y: Math.round(placing.y * 10000) / 10000,
      });
      triggerHaptic('success');
      setPlacing(null);
      setPlaceText('');
      await loadNotes(document.id);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể lưu ghi chú.');
    } finally {
      setIsSavingNote(false);
    }
  };

  if (!document) return null;

  const badgeInfo = getDocumentStatusBadge(document.trang_thai);
  const topPadding = Math.max(insets.top, Platform.OS === 'android' ? 12 : 0) + 4;
  const bottomPadding = Math.max(insets.bottom, 12);

  // Tách chuỗi Base64 thuần để cấp cho PDF.js
  const cleanBase64 = fileBase64 && fileBase64.includes(',') 
    ? fileBase64.split(',')[1] 
    : fileBase64 || '';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <View style={[styles.container, { paddingTop: topPadding, paddingBottom: bottomPadding }]}>
        {/* Header Modal */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.btnClose}
            onPress={() => {
              triggerHaptic('light');
              onClose();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={22} color="#0F172A" />
          </TouchableOpacity>

          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {document.tieu_de}
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              Phiên bản {document.version} • {badgeInfo.label}
            </Text>
          </View>

          <View style={[styles.fileTypeBadge, { backgroundColor: fileType === 'pdf' ? '#FEF2F2' : '#EFF6FF' }]}>
            <Text style={[styles.fileTypeBadgeText, { color: fileType === 'pdf' ? '#DC2626' : '#2563EB' }]}>
              {fileType.toUpperCase()}
            </Text>
          </View>
        </View>

        {/* Thanh thông tin tài liệu tóm tắt & Nút Ghi chú cá nhân */}
        <View style={styles.infoStrip}>
          <View style={styles.infoRow}>
            <Ionicons name="time-outline" size={14} color="#64748B" />
            <Text style={styles.infoText}>
              {document.created_at ? formatMeetingDateTime(document.created_at) : 'Vừa cập nhật'}
            </Text>
            {fileSizeStr ? (
              <Text style={styles.infoSubtext}>• {fileSizeStr}</Text>
            ) : null}
          </View>

          <TouchableOpacity
            style={[styles.btnNoteToggle, personalNotes.length > 0 && styles.btnNoteToggleActive]}
            onPress={() => {
              triggerHaptic('light');
              setIsNotesModalVisible(true);
            }}
            activeOpacity={0.8}
          >
            <Ionicons
              name="bookmark"
              size={13}
              color={personalNotes.length > 0 ? '#B45309' : '#475569'}
            />
            <Text
              style={[
                styles.btnNoteToggleText,
                personalNotes.length > 0 && styles.btnNoteToggleTextActive,
              ]}
            >
              Ghi chú riêng ({personalNotes.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Khu vực hiển thị tài liệu (Viewer) */}
        <View style={styles.viewerContainer}>
          {isLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#0F172A" />
              <Text style={styles.loadingText}>Đang tải tệp tài liệu...</Text>
              <Text style={styles.loadingSubtext}>Đang đồng bộ dữ liệu & ghi chú riêng từ máy chủ</Text>
            </View>
          ) : error ? (
            <View style={styles.centerBox}>
              <Ionicons name="alert-circle-outline" size={52} color="#EF4444" />
              <Text style={styles.errorTitle}>Không thể xem tài liệu</Text>
              <Text style={styles.errorDesc}>{error}</Text>
              <TouchableOpacity
                style={styles.btnRetry}
                onPress={() => {
                  triggerHaptic('light');
                  setFileBase64(null);
                  setError(null);
                  setIsLoading(true);
                }}
              >
                <Ionicons name="refresh" size={16} color="#FFFFFF" />
                <Text style={styles.btnRetryText}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          ) : fileBase64 ? (
            fileType === 'image' ? (
              <View style={styles.imageViewerWrapper}>
                <Image
                  source={{ uri: fileBase64 }}
                  style={styles.imagePreview}
                  resizeMode="contain"
                />
              </View>
            ) : fileType === 'pdf' ? (
              <PdfAnnotator
                base64={cleanBase64}
                notes={personalNotes}
                initialInk={inkPages}
                onInkChange={onInkChange}
                onPlaceNote={(page, x, y) => {
                  setPlaceText('');
                  setPlacing({ page, x, y });
                }}
                onDeleteNote={handleDeleteNote}
                onPageChange={setReadingPage}
              />
            ) : (
              <ScrollView contentContainerStyle={styles.fallbackDocBox}>
                <Ionicons name="document-attach" size={56} color="#AD171C" />
                <Text style={styles.fallbackTitle}>{document.tieu_de}</Text>
                <Text style={styles.fallbackDesc}>
                  Định dạng tệp này được lưu trữ bảo mật trên máy chủ SMR.
                </Text>
              </ScrollView>
            )
          ) : null}
        </View>

        {/* Hộp nhập ghi chú ghim đúng chỗ vừa chạm trên trang */}
        <Modal visible={!!placing} animationType="fade" transparent onRequestClose={() => setPlacing(null)}>
          <View style={styles.placeOverlay}>
            <View style={styles.placeBox}>
              <View style={styles.noteTitleRow}>
                <Ionicons name="pin" size={15} color="#D97706" />
                <Text style={styles.noteModalTitle}>Ghi chú tại trang {placing?.page}</Text>
              </View>
              <Text style={styles.noteModalSubtitle}>Chỉ bạn nhìn thấy ghi chú này</Text>
              <TextInput
                style={styles.placeInput}
                placeholder="Nhập ghi chú…"
                placeholderTextColor="#94A3B8"
                value={placeText}
                onChangeText={setPlaceText}
                multiline
                autoFocus
              />
              <View style={styles.placeActions}>
                <TouchableOpacity onPress={() => setPlacing(null)} style={styles.placeCancel}>
                  <Text style={styles.placeCancelText}>Huỷ</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={savePlacedNote}
                  disabled={isSavingNote || !placeText.trim()}
                  style={[styles.placeSave, (isSavingNote || !placeText.trim()) && styles.btnAddNoteDisabled]}
                >
                  {isSavingNote ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.btnAddNoteText}>Ghim ghi chú</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Modal Quản lý Ghi Chú Cá Nhân (Chỉ người dùng đang đăng nhập thấy) */}
        <Modal
          visible={isNotesModalVisible}
          animationType="fade"
          transparent
          onRequestClose={() => setIsNotesModalVisible(false)}
        >
          <View style={styles.noteModalOverlay}>
            <View style={styles.noteModalContent}>
              <View style={styles.noteModalHeader}>
                <View>
                  <View style={styles.noteTitleRow}>
                    <Ionicons name="lock-closed" size={15} color="#D97706" />
                    <Text style={styles.noteModalTitle}>Ghi chú cá nhân của bạn</Text>
                  </View>
                  <Text style={styles.noteModalSubtitle}>
                    Riêng tư 100% — Chỉ bạn mới nhìn thấy các ghi chú này
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setIsNotesModalVisible(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={22} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* Danh sách ghi chú */}
              <ScrollView style={styles.noteListScroll} showsVerticalScrollIndicator={false}>
                {personalNotes.length === 0 ? (
                  <View style={styles.emptyNoteBox}>
                    <Ionicons name="bookmark-outline" size={36} color="#CBD5E1" />
                    <Text style={styles.emptyNoteText}>Chưa có ghi chú nào cho tài liệu này.</Text>
                    <Text style={styles.emptyNoteSubtext}>
                      Chọn công cụ Ghi chú ở đáy màn hình rồi chạm vào trang để ghim, hoặc nhập bên dưới.
                    </Text>
                  </View>
                ) : (
                  personalNotes.map((note) => (
                    <View key={note.id} style={styles.noteCardItem}>
                      <View style={styles.noteCardTop}>
                        <View style={styles.notePageBadge}>
                          <Text style={styles.notePageBadgeText}>
                            Trang {note.page_number || 1}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleDeleteNote(note.id)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="trash-outline" size={16} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.noteCardText}>{note.noi_dung}</Text>
                      {note.created_at ? (
                        <Text style={styles.noteCardTime}>
                          {formatMeetingDateTime(note.created_at)}
                        </Text>
                      ) : null}
                    </View>
                  ))
                )}
              </ScrollView>

              {/* Form thêm ghi chú mới */}
              <View style={styles.addNoteForm}>
                <View style={styles.addNoteInputRow}>
                  <View style={styles.pageInputBox}>
                    <Text style={styles.pageInputLabel}>Trang</Text>
                    <TextInput
                      style={styles.pageInput}
                      keyboardType="numeric"
                      value={newNotePage}
                      onChangeText={setNewNotePage}
                      placeholder="1"
                    />
                  </View>
                  <TextInput
                    style={styles.noteTextInput}
                    placeholder="Nhập ghi chú cá nhân..."
                    placeholderTextColor="#94A3B8"
                    value={newNoteContent}
                    onChangeText={setNewNoteContent}
                    multiline
                  />
                </View>
                <TouchableOpacity
                  style={[styles.btnAddNote, isSavingNote && styles.btnAddNoteDisabled]}
                  onPress={handleAddNote}
                  disabled={isSavingNote}
                  activeOpacity={0.8}
                >
                  {isSavingNote ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <>
                      <Ionicons name="add" size={16} color="#FFFFFF" />
                      <Text style={styles.btnAddNoteText}>Lưu ghi chú</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  // Hộp ghim ghi chú: giữa màn hình như popup Công việc
  placeOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  placeBox: { width: '100%', maxWidth: 440, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 6 },
  placeSave: { backgroundColor: '#AD171C', borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10, minWidth: 120, alignItems: 'center' },
  placeInput: {
    minHeight: 90,
    maxHeight: 180,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    fontSize: rf(14),
    color: '#0F172A',
    textAlignVertical: 'top',
    marginTop: 6,
  },
  placeActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 6 },
  placeCancel: { paddingHorizontal: 14, paddingVertical: 10 },
  placeCancelText: { fontSize: rf(14), fontWeight: '600', color: '#64748B' },
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 12,
  },
  btnClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: rf(12),
    color: '#64748B',
    marginTop: 2,
  },
  fileTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  fileTypeBadgeText: {
    fontSize: rf(11),
    fontWeight: '800',
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  infoText: {
    fontSize: rf(11),
    color: '#64748B',
    fontWeight: '500',
  },
  infoSubtext: {
    fontSize: rf(11),
    color: '#94A3B8',
  },
  btnNoteToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  btnNoteToggleActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  btnNoteToggleText: {
    fontSize: rf(11),
    fontWeight: '600',
    color: '#475569',
  },
  btnNoteToggleTextActive: {
    color: '#92400E',
    fontWeight: '700',
  },
  viewerContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    fontSize: rf(14),
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 14,
  },
  loadingSubtext: {
    fontSize: rf(12),
    color: '#64748B',
    marginTop: 4,
  },
  errorTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 12,
  },
  errorDesc: {
    fontSize: rf(13),
    color: '#64748B',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  btnRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    marginTop: 16,
    gap: 6,
  },
  btnRetryText: {
    color: '#FFFFFF',
    fontSize: rf(13),
    fontWeight: '600',
  },
  imageViewerWrapper: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  webview: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  fallbackDocBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
    backgroundColor: '#FFFFFF',
  },
  fallbackTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 14,
    textAlign: 'center',
  },
  fallbackDesc: {
    fontSize: rf(13),
    color: '#64748B',
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 18,
  },
  // Modal Ghi chú cá nhân
  noteModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  noteModalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '80%',
    padding: 16,
    paddingBottom: 24,
  },
  noteModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  noteTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noteModalTitle: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  noteModalSubtitle: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 2,
  },
  noteListScroll: {
    maxHeight: 280,
    marginVertical: 12,
  },
  emptyNoteBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
  },
  emptyNoteText: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#475569',
    marginTop: 8,
  },
  emptyNoteSubtext: {
    fontSize: rf(11),
    color: '#94A3B8',
    marginTop: 2,
    textAlign: 'center',
  },
  noteCardItem: {
    backgroundColor: '#FEF3C7',
    borderLeftWidth: 3,
    borderLeftColor: '#F59E0B',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  noteCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  notePageBadge: {
    backgroundColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  notePageBadgeText: {
    fontSize: rf(10),
    fontWeight: '700',
    color: '#92400E',
  },
  noteCardText: {
    fontSize: rf(13),
    color: '#1E293B',
    lineHeight: 18,
  },
  noteCardTime: {
    fontSize: rf(10),
    color: '#92400E',
    marginTop: 4,
  },
  addNoteForm: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    gap: 8,
  },
  addNoteInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pageInputBox: {
    width: 60,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: 'center',
  },
  pageInputLabel: {
    fontSize: rf(9),
    color: '#64748B',
    fontWeight: '700',
  },
  pageInput: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    padding: 0,
    marginTop: 2,
  },
  noteTextInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: rf(13),
    color: '#0F172A',
    maxHeight: 70,
  },
  btnAddNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  btnAddNoteDisabled: {
    opacity: 0.6,
  },
  btnAddNoteText: {
    color: '#FFFFFF',
    fontSize: rf(13),
    fontWeight: '700',
  },
});
