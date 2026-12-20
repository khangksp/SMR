import React, { createContext, useContext } from 'react';

import type { MeetingDetailState } from './useMeetingDetail';

const MeetingDetailContext = createContext<MeetingDetailState | null>(null);

export function MeetingDetailProvider({
  value,
  children,
}: {
  value: MeetingDetailState;
  children: React.ReactNode;
}) {
  return <MeetingDetailContext.Provider value={value}>{children}</MeetingDetailContext.Provider>;
}

/** Dùng trong tabs/modals của màn hình chi tiết cuộc họp. */
export function useMeetingDetailContext(): MeetingDetailState {
  const ctx = useContext(MeetingDetailContext);
  if (!ctx) throw new Error('useMeetingDetailContext phải nằm trong MeetingDetailProvider');
  return ctx;
}
