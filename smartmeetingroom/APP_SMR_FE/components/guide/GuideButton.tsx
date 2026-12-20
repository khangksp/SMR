import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { triggerHaptic } from '@/utils/haptics';

import { guideTarget, startGuide } from './guideCore';

/** Nút "?" ở đầu màn hình: mở lại hướng dẫn của màn đó bất cứ lúc nào. */
export function GuideButton({ guide, size = 38 }: { guide: string; size?: number }) {
  return (
    <View ref={guideTarget(`${guide}.help`)} collapsable={false}>
      <TouchableOpacity
        style={[st.btn, { width: size, height: size, borderRadius: size / 2 }]}
        onPress={() => {
          triggerHaptic('light');
          startGuide(guide, true);
        }}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
        accessibilityRole="button"
        accessibilityLabel="Xem hướng dẫn sử dụng"
      >
        <Ionicons name="help-circle-outline" size={size > 34 ? 21 : 19} color="#334155" />
      </TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  btn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
