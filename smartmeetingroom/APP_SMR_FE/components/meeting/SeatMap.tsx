import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type {
  SeatingAssignment,
  SeatingFixture,
  SeatingLayout,
  SeatingLayoutSeat,
} from '@/types';
import { rf } from '@/utils/responsive';

/**
 * Sơ đồ chỗ ngồi trực quan kiểu chọn ghế đặt vé xem phim.
 *
 * Dùng chung layout JSON với web (SMR_FE/src/types/seatingChart.ts): bàn + ghế đặt theo toạ độ %
 * trong khung thiết kế. Khung LUÔN vừa bề ngang màn hình (không cuộn ngang); chỉ CAO thêm khi ghế
 * xếp dọc quá dày để chúng không đè nhau — cuộn dọc theo trang như bình thường.
 *
 * Trạng thái ghế:
 *  - Trống: viền xám, bấm để đăng ký (hoặc Thư ký gán người).
 *  - Của bạn: xanh lá, bấm để bỏ/đổi.
 *  - Người khác đã đặt: xám khoá — người thường KHÔNG bấm được; Thư ký bấm để bỏ gán.
 */

interface SeatMapProps {
  layout: SeatingLayout;
  assignments: SeatingAssignment[];
  currentUserId?: number | null;
  /** Thư ký: bấm được mọi ghế (gán/bỏ gán bất kỳ ai). */
  canManage?: boolean;
  onPressEmptySeat: (seat: SeatingLayoutSeat) => void;
  onPressMySeat: (assignment: SeatingAssignment) => void;
  /** Chỉ gọi khi canManage (bỏ gán người khác). */
  onPressTakenSeat?: (assignment: SeatingAssignment) => void;
  disabled?: boolean;
}

const ASPECT = 11 / 16; // cao/rộng tối thiểu — khớp khung vẽ bên web
const SEAT_W = 44;
const SEAT_H = 30;
const SEAT_GAP = 6; // khoảng hở tối thiểu giữa 2 ghế xếp dọc
const DEFAULT_TABLE = { x: 28, y: 22, width: 44, height: 56 };

export function SeatMap({
  layout,
  assignments,
  currentUserId,
  canManage,
  onPressEmptySeat,
  onPressMySeat,
  onPressTakenSeat,
  disabled,
}: SeatMapProps) {
  const [containerWidth, setContainerWidth] = useState(0);

  const seats = useMemo(() => (Array.isArray(layout.seats) ? layout.seats : []), [layout.seats]);
  const fixtures = Array.isArray(layout.fixtures) ? layout.fixtures : [];
  const table = {
    x: typeof layout.tableX === 'number' ? layout.tableX : DEFAULT_TABLE.x,
    y: typeof layout.tableY === 'number' ? layout.tableY : DEFAULT_TABLE.y,
    width:
      typeof layout.tableWidth === 'number'
        ? layout.tableWidth
        : DEFAULT_TABLE.width,
    height:
      typeof layout.tableHeight === 'number'
        ? layout.tableHeight
        : DEFAULT_TABLE.height,
  };
  const shape = layout.tableShape ?? 'rectangle';

  // Chiều cao khung tối thiểu để ghế xếp dọc sát nhau nhất (cùng 1 cột x) vẫn cách nhau ≥ SEAT_GAP.
  const requiredHeight = useMemo(() => {
    let minDy = Infinity;
    for (let i = 0; i < seats.length; i++) {
      for (let j = i + 1; j < seats.length; j++) {
        if (Math.abs(seats[i].x - seats[j].x) < 6) {
          const dy = Math.abs(seats[i].y - seats[j].y);
          if (dy > 0.5 && dy < minDy) minDy = dy;
        }
      }
    }
    if (!Number.isFinite(minDy)) return 0;
    // dy(%) * H / 100 >= SEAT_H + SEAT_GAP  =>  H >= (SEAT_H + SEAT_GAP) * 100 / dy
    return ((SEAT_H + SEAT_GAP) * 100) / minDy;
  }, [seats]);

  const canvasWidth = containerWidth;
  const canvasHeight = Math.max(containerWidth * ASPECT, requiredHeight, 220);

  const assignmentByLabel = useMemo(
    () => new Map(assignments.map((a) => [a.vi_tri, a])),
    [assignments],
  );

  const renderSeat = (seat: SeatingLayoutSeat) => {
    const assignment = assignmentByLabel.get(seat.label);
    const isMine = !!assignment && assignment.user_id === currentUserId;
    const lockedByOther = !!assignment && !isMine && !canManage;

    let onPress: (() => void) | undefined;
    if (!assignment) onPress = () => onPressEmptySeat(seat);
    else if (isMine) onPress = () => onPressMySeat(assignment);
    else if (canManage && onPressTakenSeat)
      onPress = () => onPressTakenSeat(assignment);

    const left = (seat.x / 100) * canvasWidth - SEAT_W / 2;
    const top = (seat.y / 100) * canvasHeight - SEAT_H / 2;

    return (
      <TouchableOpacity
        key={seat.id}
        activeOpacity={0.7}
        disabled={disabled || !onPress}
        onPress={onPress}
        style={[
          styles.seat,
          { left, top },
          isMine && styles.seatMine,
          assignment &&
            !isMine &&
            (lockedByOther ? styles.seatLocked : styles.seatTaken),
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.seatLabel,
            isMine && { color: '#15803D' },
            lockedByOther && { color: '#94A3B8' },
            assignment && !isMine && !lockedByOther && { color: '#1D4ED8' },
          ]}
        >
          {seat.label}
        </Text>
        <Text
          numberOfLines={1}
          style={[
            styles.seatSub,
            isMine && { color: '#16A34A' },
            lockedByOther && { color: '#94A3B8' },
            assignment && !isMine && !lockedByOther && { color: '#2563EB' },
          ]}
        >
          {isMine
            ? 'Bạn'
            : assignment
              ? shortName(assignment.user?.ho_va_ten)
              : 'Trống'}
        </Text>
        {lockedByOther && (
          <Ionicons
            name="lock-closed"
            size={9}
            color="#94A3B8"
            style={styles.lockIcon}
          />
        )}
      </TouchableOpacity>
    );
  };

  const renderFixture = (f: SeatingFixture) => {
    const isScreen = f.type === 'screen';
    return (
      <View
        key={f.id}
        style={[
          styles.fixture,
          isScreen ? styles.fixtureScreen : styles.fixtureDoor,
          {
            left: `${f.x}%`,
            top: `${f.y}%`,
            width: `${f.width}%`,
            height: `${f.height}%`,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={[styles.fixtureText, isScreen ? { color: '#FFFFFF' } : { color: '#B45309' }]}
        >
          {f.label || (isScreen ? 'MÀN HÌNH' : 'CỬA')}
        </Text>
      </View>
    );
  };

  return (
    <View onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}>
      <View style={styles.legendRow}>
        <Legend box={styles.legendMine} label="Ghế của bạn" />
        <Legend box={styles.legendEmpty} label="Trống" />
        <Legend
          box={canManage ? styles.legendTaken : styles.legendLocked}
          label={canManage ? 'Đã gán' : 'Đã có người'}
        />
      </View>

      {containerWidth > 0 && (
        <View
          style={[styles.canvas, { width: canvasWidth, height: canvasHeight }]}
        >
          <View
            style={[
              styles.table,
              {
                left: `${table.x}%`,
                top: `${table.y}%`,
                width: `${table.width}%`,
                height: `${table.height}%`,
                borderRadius: shape === 'circle' ? 9999 : 14,
              },
            ]}
          >
            <Text style={styles.tableText}>BÀN HỌP</Text>
            {shape === 'u-shape' && <View style={styles.uNotch} />}
          </View>
          {fixtures.map(renderFixture)}
          {seats.map(renderSeat)}
        </View>
      )}
    </View>
  );
}

function shortName(fullName?: string | null) {
  if (!fullName) return 'Đã đặt';
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(-2).join(' ') : parts[0];
}

function Legend({ box, label }: { box: object; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendBox, box]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendBox: { width: 13, height: 13, borderRadius: 3, borderWidth: 1 },
  legendMine: { backgroundColor: '#F0FDF4', borderColor: '#4ADE80' },
  legendEmpty: { backgroundColor: '#FFFFFF', borderColor: '#CBD5E1' },
  legendTaken: { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
  legendLocked: { backgroundColor: '#F1F5F9', borderColor: '#CBD5E1' },
  legendText: { fontSize: rf(11), color: '#64748B' },
  canvas: {
    position: 'relative',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
  },
  table: {
    position: 'absolute',
    backgroundColor: '#E2E8F0',
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fixture: {
    position: 'absolute',
    minHeight: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  fixtureScreen: { backgroundColor: '#1F2937', borderColor: '#374151', borderRadius: 4 },
  fixtureDoor: { backgroundColor: '#FFFBEB', borderColor: '#FCD34D', borderRadius: 6 },
  fixtureText: { fontSize: rf(9), fontWeight: '700', letterSpacing: 1 },
  tableText: {
    fontSize: rf(11),
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1,
  },
  uNotch: {
    position: 'absolute',
    top: -2,
    left: '32%',
    width: '36%',
    height: '55%',
    backgroundColor: '#F8FAFC',
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: '#CBD5E1',
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  seat: {
    position: 'absolute',
    width: SEAT_W,
    height: SEAT_H,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  seatMine: {
    backgroundColor: '#F0FDF4',
    borderColor: '#4ADE80',
    borderWidth: 2,
  },
  seatTaken: { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
  seatLocked: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
    opacity: 0.8,
  },
  seatLabel: { fontSize: rf(10), fontWeight: '700', color: '#0F172A' },
  seatSub: { fontSize: rf(8), color: '#94A3B8', marginTop: 0 },
  lockIcon: { position: 'absolute', top: 2, right: 3 },
});
