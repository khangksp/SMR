import React from 'react';
import { DocumentViewerModal } from '@/components/document/DocumentViewerModal';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from './MeetingContext';
import { styles } from './styles';

/** Toàn bộ modal của màn hình chi tiết cuộc họp — tách từ app/meeting/[id].tsx. */
export function MeetingModals() {
  const ctx = useMeetingDetailContext();
  const {
    modalFile,
    setModalFile,
    handlePickModalFile,
    meetingId,
    documents,
    participants,
    seatingChart,
    isActionLoading,
    isAssignSeatModalVisible,
    setIsAssignSeatModalVisible,
    selectedSeatUserId,
    setSelectedSeatUserId,
    seatLocationInput,
    setSeatLocationInput,
    modalType,
    setModalType,
    selectedDoc,
    modalInputText,
    setModalInputText,
    previewDoc,
    setPreviewDoc,
    isEditMinutesModalVisible,
    setIsEditMinutesModalVisible,
    editNoiDungChinh,
    setEditNoiDungChinh,
    editYKienThaoLuan,
    setEditYKienThaoLuan,
    editKetLuanChuTri,
    setEditKetLuanChuTri,
    isAddNoteModalVisible,
    setIsAddNoteModalVisible,
    newNoteContent,
    setNewNoteContent,
    newNotePageNumber,
    setNewNotePageNumber,
    selectedNoteDocId,
    setSelectedNoteDocId,
    isAddOpinionModalVisible,
    setIsAddOpinionModalVisible,
    newOpinionContent,
    setNewOpinionContent,
    selectedOpinionDocId,
    setSelectedOpinionDocId,
    isAddSupportModalVisible,
    setIsAddSupportModalVisible,
    newSupportContent,
    setNewSupportContent,
    newSupportLocation,
    setNewSupportLocation,
    isResolveSupportModalVisible,
    setIsResolveSupportModalVisible,
    selectedSupportRequest,
    resolveNote,
    setResolveNote,
    newVoteTitle,
    setNewVoteTitle,
    newVoteOptions,
    setNewVoteOptions,
    newVoteDuration,
    setNewVoteDuration,
    handleCreateVoteSubmit,
    handleModalSubmit,
    handleSaveMinutesContent,
    handleAddGeneralNote,
    handleAddOpinion,
    handleAddSupportRequest,
    handleConfirmResolveSupport,
    handleAssignSeat,
    seatLayout,
  } = ctx;

  return (
    <>
      {/* Modal Tạo phiên biểu quyết mới */}
      <Modal
        visible={modalType === 'CREATE_VOTE'}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setModalType(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Mở phiên biểu quyết mới</Text>
              <TouchableOpacity onPress={() => setModalType(null)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalFieldLabel}>Tiêu đề biểu quyết (*)</Text>
            <TextInput
              style={styles.modalSingleInput}
              placeholder="VD: Thông qua kế hoạch tài chính Quý 4..."
              placeholderTextColor="#94A3B8"
              value={newVoteTitle}
              onChangeText={setNewVoteTitle}
            />

            <Text style={styles.modalFieldLabel}>Thời lượng biểu quyết (giây)</Text>
            <TextInput
              style={styles.modalSingleInput}
              placeholder="60"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              value={newVoteDuration}
              onChangeText={setNewVoteDuration}
            />

            <Text style={styles.modalFieldLabel}>Các phương án lựa chọn:</Text>
            <ScrollView style={{ maxHeight: 150, marginBottom: 12 }}>
              {newVoteOptions.map((opt, idx) => (
                <View key={idx} style={styles.optionInputRow}>
                  <TextInput
                    style={styles.optionInput}
                    value={opt}
                    onChangeText={(text) => {
                      const updated = [...newVoteOptions];
                      updated[idx] = text;
                      setNewVoteOptions(updated);
                    }}
                    placeholder={`Phương án ${idx + 1}`}
                    placeholderTextColor="#94A3B8"
                  />
                  {newVoteOptions.length > 2 && (
                    <TouchableOpacity
                      style={styles.btnRemoveOption}
                      onPress={() => {
                        setNewVoteOptions(newVoteOptions.filter((_, i) => i !== idx));
                      }}
                    >
                      <Ionicons name="trash-outline" size={16} color="#DC2626" />
                    </TouchableOpacity>
                  )}
                </View>
              ))}

              <TouchableOpacity
                style={styles.btnAddOption}
                onPress={() => setNewVoteOptions([...newVoteOptions, ''])}
              >
                <Ionicons name="add" size={16} color="#AD171C" />
                <Text style={styles.btnAddOptionText}>Thêm phương án</Text>
              </TouchableOpacity>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.btnModalCancel} onPress={() => setModalType(null)}>
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleCreateVoteSubmit}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Bắt đầu biểu quyết</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Nhập ý kiến góp ý / Từ chối / Hoàn thiện tài liệu */}
      <Modal
        visible={modalType !== null && modalType !== 'CREATE_VOTE'}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setModalType(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {modalType === 'FEEDBACK' && 'Góp ý tài liệu tham vấn'}
                {modalType === 'SUBMIT_DOC' && 'Gửi Chủ trì duyệt'}
                {modalType === 'REJECT_REVIEW' && 'Lý do trả về'}
                {modalType === 'REVISE' && 'Hoàn thiện bản tài liệu mới'}
              </Text>
              <TouchableOpacity onPress={() => setModalType(null)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDocName} numberOfLines={2}>
              Tài liệu: {selectedDoc?.tieu_de}
            </Text>

            {modalType === 'SUBMIT_DOC' && selectedDoc?.chair_comment ? (
              <View style={[styles.chairCommentBox, { marginBottom: 10 }]}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={styles.chairCommentText}>
                  <Text style={{ fontWeight: '700' }}>Lý do Chủ trì trả về lần trước: </Text>
                  {selectedDoc.chair_comment}
                </Text>
              </View>
            ) : null}

            <TextInput
              style={styles.modalTextInput}
              placeholder={
                modalType === 'FEEDBACK'
                  ? 'Nhập nội dung đóng góp ý kiến cho tài liệu này...'
                  : modalType === 'SUBMIT_DOC'
                    ? selectedDoc?.chair_comment
                      ? 'Đã sửa gì theo yêu cầu? VD: Đã bổ sung số liệu quý 3 (tuỳ chọn)'
                      : 'Lời nhắn cho Chủ trì (tuỳ chọn)'
                    : modalType === 'REJECT_REVIEW'
                    ? 'Nhập lý do hoặc nội dung cần Thư ký bổ sung, chỉnh sửa...'
                    : 'Nhập tiêu đề hoặc ghi chú bản hoàn thiện...'
              }
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={modalInputText}
              onChangeText={setModalInputText}
            />

            {(modalType === 'FEEDBACK' || modalType === 'REVISE') && (
              <TouchableOpacity
                style={styles.attachRow}
                onPress={handlePickModalFile}
                activeOpacity={0.7}
                disabled={isActionLoading}
              >
                <Ionicons name={modalFile ? 'document-attach' : 'attach-outline'} size={18} color="#AD171C" />
                <Text style={styles.attachText} numberOfLines={1}>
                  {modalFile
                    ? modalFile.name
                    : modalType === 'REVISE'
                      ? 'Đính kèm bản chỉnh sửa mới (tuỳ chọn)'
                      : 'Đính kèm file góp ý (tuỳ chọn)'}
                </Text>
                {modalFile ? (
                  <TouchableOpacity
                    onPress={() => setModalFile(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            )}

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.btnModalCancel} onPress={() => setModalType(null)}>
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleModalSubmit}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Xác nhận gửi</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Chỉnh sửa nội dung Biên bản cuộc họp */}
      <Modal
        visible={isEditMinutesModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsEditMinutesModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Biên bản cuộc họp</Text>
                <Text style={styles.modalSubtitle}>Thư ký hoàn thiện nội dung 3 phần</Text>
              </View>
              <TouchableOpacity onPress={() => setIsEditMinutesModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalFieldLabel}>1. Diễn biến & Nội dung chính</Text>
              <TextInput
                style={styles.modalMultilineInput}
                placeholder="Nhập tóm tắt diễn biến, các nội dung đã trình bày..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={4}
                value={editNoiDungChinh}
                onChangeText={setEditNoiDungChinh}
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>2. Ý kiến thảo luận & Góp ý</Text>
              <TextInput
                style={styles.modalMultilineInput}
                placeholder="Ghi nhận các ý kiến thảo luận, đóng góp của các đại biểu..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={4}
                value={editYKienThaoLuan}
                onChangeText={setEditYKienThaoLuan}
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>
                3. Kết luận của Chủ trì cuộc họp
              </Text>
              <TextInput
                style={styles.modalMultilineInput}
                placeholder="Kết luận, chỉ đạo và phân công nhiệm vụ của Chủ trì..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={4}
                value={editKetLuanChuTri}
                onChangeText={setEditKetLuanChuTri}
              />
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsEditMinutesModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleSaveMinutesContent}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Lưu nội dung</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Thêm Ghi Chú Cá Nhân trong Tab Ghi chú */}
      <Modal
        visible={isAddNoteModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddNoteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Tạo ghi chú mới</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="lock-closed" size={11} color="#64748B" />
                  <Text style={styles.modalSubtitle}>Riêng tư — Chỉ bạn mới nhìn thấy ghi chú này</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setIsAddNoteModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Chọn gắn với tài liệu nào (tùy chọn) */}
            {documents.length > 0 && (
              <View style={{ marginBottom: 12 }}>
                <Text style={styles.modalFieldLabel}>Gắn với tài liệu (tùy chọn):</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                  <TouchableOpacity
                    style={[styles.docSelectChip, selectedNoteDocId === null && styles.docSelectChipActive]}
                    onPress={() => setSelectedNoteDocId(null)}
                  >
                    <Text
                      style={[
                        styles.docSelectChipText,
                        selectedNoteDocId === null && styles.docSelectChipTextActive,
                      ]}
                    >
                      Ghi chú chung
                    </Text>
                  </TouchableOpacity>

                  {documents.map((d) => (
                    <TouchableOpacity
                      key={d.id}
                      style={[styles.docSelectChip, selectedNoteDocId === d.id && styles.docSelectChipActive]}
                      onPress={() => setSelectedNoteDocId(d.id)}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={12}
                        color={selectedNoteDocId === d.id ? '#AD171C' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.docSelectChipText,
                          selectedNoteDocId === d.id && styles.docSelectChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {d.tieu_de}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {selectedNoteDocId !== null && (
              <View style={{ marginBottom: 12 }}>
                <Text style={styles.modalFieldLabel}>Số trang:</Text>
                <TextInput
                  style={styles.modalSingleInput}
                  keyboardType="numeric"
                  value={newNotePageNumber}
                  onChangeText={setNewNotePageNumber}
                  placeholder="1"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            )}

            <Text style={styles.modalFieldLabel}>Nội dung ghi chú (*)</Text>
            <TextInput
              style={styles.modalMultilineInput}
              placeholder="Nhập nội dung ghi nhớ cá nhân của bạn..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={newNoteContent}
              onChangeText={setNewNoteContent}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.btnModalCancel} onPress={() => setIsAddNoteModalVisible(false)}>
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleAddGeneralNote}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Lưu ghi chú</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Gửi Ý Kiến Thảo Luận */}
      <Modal
        visible={isAddOpinionModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddOpinionModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Gửi ý kiến thảo luận</Text>
                <Text style={styles.modalSubtitle}>Đóng góp ý kiến công khai cho cuộc họp</Text>
              </View>
              <TouchableOpacity onPress={() => setIsAddOpinionModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {documents.length > 0 && (
              <View style={{ marginBottom: 12 }}>
                <Text style={styles.modalFieldLabel}>Gắn với tài liệu (tùy chọn):</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                  <TouchableOpacity
                    style={[
                      styles.docSelectChip,
                      selectedOpinionDocId === null && styles.docSelectChipActive,
                    ]}
                    onPress={() => setSelectedOpinionDocId(null)}
                  >
                    <Text
                      style={[
                        styles.docSelectChipText,
                        selectedOpinionDocId === null && styles.docSelectChipTextActive,
                      ]}
                    >
                      Ý kiến chung
                    </Text>
                  </TouchableOpacity>

                  {documents.map((d) => (
                    <TouchableOpacity
                      key={d.id}
                      style={[
                        styles.docSelectChip,
                        selectedOpinionDocId === d.id && styles.docSelectChipActive,
                      ]}
                      onPress={() => setSelectedOpinionDocId(d.id)}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={12}
                        color={selectedOpinionDocId === d.id ? '#AD171C' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.docSelectChipText,
                          selectedOpinionDocId === d.id && styles.docSelectChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {d.tieu_de}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            <Text style={styles.modalFieldLabel}>Nội dung ý kiến (*)</Text>
            <TextInput
              style={styles.modalMultilineInput}
              placeholder="Nhập nội dung ý kiến đóng góp của bạn..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={newOpinionContent}
              onChangeText={setNewOpinionContent}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsAddOpinionModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnModalSubmit, { backgroundColor: '#AD171C' }]}
                onPress={handleAddOpinion}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Gửi ý kiến</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Gửi Yêu Cầu Hỗ Trợ Phòng Họp */}
      <Modal
        visible={isAddSupportModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddSupportModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Yêu cầu hỗ trợ phòng họp</Text>
                <Text style={styles.modalSubtitle}>Gửi yêu cầu tới Ban điều phối kỹ thuật</Text>
              </View>
              <TouchableOpacity onPress={() => setIsAddSupportModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalFieldLabel}>Vị trí ngồi / Khu vực (tùy chọn):</Text>
            <TextInput
              style={styles.modalSingleInput}
              placeholder="VD: Bàn số 3, Ghế A-12, Khu vực giữa..."
              placeholderTextColor="#94A3B8"
              value={newSupportLocation}
              onChangeText={setNewSupportLocation}
            />

            <Text style={styles.modalFieldLabel}>Nội dung cần hỗ trợ (*)</Text>
            <TextInput
              style={styles.modalMultilineInput}
              placeholder="Mô tả sự cố hoặc yêu cầu (Micro, màn hình, máy chiếu, tài liệu, nước uống...)"
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              value={newSupportContent}
              onChangeText={setNewSupportContent}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsAddSupportModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnModalSubmit, { backgroundColor: '#EA580C' }]}
                onPress={handleAddSupportRequest}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Gửi yêu cầu</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Xác Nhận Xử Lý Yêu Cầu Hỗ Trợ */}
      <Modal
        visible={isResolveSupportModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsResolveSupportModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Xác nhận đã xử lý</Text>
                <Text style={styles.modalSubtitle}>Đánh dấu hoàn tất yêu cầu hỗ trợ kỹ thuật</Text>
              </View>
              <TouchableOpacity onPress={() => setIsResolveSupportModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {selectedSupportRequest && (
              <View style={[styles.supportResolvedBox, { marginVertical: 8 }]}>
                <Text style={styles.supportUserName}>
                  Yêu cầu từ: {selectedSupportRequest.user?.ho_va_ten || 'Đại biểu'}
                </Text>
                <Text style={styles.supportContentText}>{selectedSupportRequest.noi_dung}</Text>
              </View>
            )}

            <Text style={styles.modalFieldLabel}>Ghi chú giải quyết (tùy chọn):</Text>
            <TextInput
              style={styles.modalMultilineInput}
              placeholder="VD: Đã đổi micro mới, Đã cắm lại cáp HDMI..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
              value={resolveNote}
              onChangeText={setResolveNote}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsResolveSupportModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnModalSubmit, { backgroundColor: '#059669' }]}
                onPress={handleConfirmResolveSupport}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Hoàn tất xử lý</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Phân Chỗ Ngồi Cho Đại Biểu */}
      <Modal
        visible={isAssignSeatModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAssignSeatModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Phân bổ vị trí chỗ ngồi</Text>
                <Text style={styles.modalSubtitle}>Chỉ định vị trí ngồi cho đại biểu tham dự</Text>
              </View>
              <TouchableOpacity onPress={() => setIsAssignSeatModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalFieldLabel}>1. Chọn đại biểu (*)</Text>
            <ScrollView style={{ maxHeight: 160 }} showsVerticalScrollIndicator={false}>
              {participants.map((p) => {
                const isSelected = selectedSeatUserId === p.user_id;
                const isAlreadyAssigned = seatingChart?.assignments?.some((a) => a.user_id === p.user_id);
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.delegateItem, isSelected && styles.delegateItemActive]}
                    onPress={() => setSelectedSeatUserId(p.user_id)}
                  >
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={isSelected ? '#AD171C' : '#94A3B8'}
                    />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text
                        style={[styles.delegateName, isSelected && { color: '#AD171C', fontWeight: '700' }]}
                      >
                        {p.user?.ho_va_ten || 'Đại biểu'} {isAlreadyAssigned ? '(Đã có chỗ)' : ''}
                      </Text>
                      {p.user?.don_vi?.ten_don_vi ? (
                        <Text style={styles.delegateUnit}>{p.user.don_vi?.ten_don_vi}</Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>2. Chọn ghế (*)</Text>
            {seatLayout ? (
              <ScrollView style={{ maxHeight: 120 }} showsVerticalScrollIndicator={false}>
                <View style={styles.seatChipWrap}>
                  {seatLayout.seats.map((seat) => {
                    const taken = seatingChart?.assignments?.find((a) => a.vi_tri === seat.label);
                    const takenByOther = !!taken && taken.user_id !== selectedSeatUserId;
                    const active = seatLocationInput === seat.label;
                    return (
                      <TouchableOpacity
                        key={seat.id}
                        disabled={takenByOther}
                        onPress={() => setSeatLocationInput(seat.label)}
                        style={[
                          styles.seatChip,
                          active && styles.seatChipActive,
                          takenByOther && styles.seatChipDisabled,
                        ]}
                      >
                        <Text
                          style={[
                            styles.seatChipText,
                            active && { color: '#FFFFFF' },
                            takenByOther && { color: '#94A3B8' },
                          ]}
                        >
                          {seat.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            ) : (
              <TextInput
                style={styles.modalSingleInput}
                placeholder="VD: Bàn 1-Ghế A01, Ghế VIP 02, Hàng 1..."
                placeholderTextColor="#94A3B8"
                value={seatLocationInput}
                onChangeText={setSeatLocationInput}
              />
            )}

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsAssignSeatModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnModalSubmit, { backgroundColor: '#AD171C' }]}
                onPress={handleAssignSeat}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Xác nhận phân chỗ</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Xem Tài Liệu (PDF / Image Viewer Popup) */}
      <DocumentViewerModal
        visible={previewDoc !== null}
        onClose={() => setPreviewDoc(null)}
        meetingId={meetingId}
        document={previewDoc}
      />
    </>
  );
}
