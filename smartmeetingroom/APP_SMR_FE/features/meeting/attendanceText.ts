export function arrivalText(status?: string | null, minutes?: number | null) {
  if (status === 'TRE') return `Trễ ${minutes} phút`;
  if (status === 'SOM') return `Sớm ${minutes} phút`;
  return status === 'DUNG_GIO' ? 'Đúng giờ' : '';
}

export function clockText(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
