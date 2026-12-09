/**
 * Region, province and municipality choices for the facility form.
 * DUMMY DATA for now: a short list so the cascading dropdowns can be tried. It is not the full official list.
 * TODO(places): replace with the official PSGC list (and its codes) once the team agrees on it with the backend.
 * Barangay is not here on purpose: there are about 42,000, so it stays a typed field.
 */
export interface Province { name: string; municipalities: string[] }
export interface Region { name: string; provinces: Province[] }

export const REGIONS: Region[] = [
  {
    name: 'NCR',
    provinces: [{ name: 'Metro Manila', municipalities: ['Caloocan', 'Las Piñas', 'Makati', 'Manila', 'Marikina', 'Parañaque', 'Pasig', 'Quezon City', 'Taguig', 'Valenzuela'] }],
  },
  {
    name: 'Region III',
    provinces: [
      { name: 'Bataan', municipalities: ['Balanga', 'Mariveles', 'Orani'] },
      { name: 'Bulacan', municipalities: ['Malolos', 'Meycauayan', 'San Jose del Monte'] },
      { name: 'Nueva Ecija', municipalities: ['Cabanatuan', 'Gapan', 'San Jose'] },
      { name: 'Pampanga', municipalities: ['Angeles City', 'Mabalacat', 'San Fernando'] },
    ],
  },
  {
    name: 'Region IV-A',
    provinces: [
      { name: 'Batangas', municipalities: ['Batangas City', 'Lipa City', 'Tanauan City'] },
      { name: 'Cavite', municipalities: ['Bacoor', 'Dasmariñas', 'Imus'] },
      { name: 'Laguna', municipalities: ['Calamba', 'San Pablo', 'Santa Rosa'] },
      { name: 'Rizal', municipalities: ['Antipolo', 'Cainta', 'Taytay'] },
    ],
  },
];

const opt = (v: string) => ({ value: v, label: v });
/** Keeps a saved value selectable even when it is not in the short list, so editing never blanks it. */
const withCurrent = (list: string[], current: string) => (current !== '' && !list.includes(current) ? [current, ...list] : list);

export const regionOptions = (current: string) => withCurrent(REGIONS.map((r) => r.name), current).map(opt);
export const provinceOptions = (region: string, current: string) =>
  withCurrent(REGIONS.find((r) => r.name === region)?.provinces.map((p) => p.name) ?? [], current).map(opt);
export const municipalityOptions = (region: string, province: string, current: string) =>
  withCurrent(REGIONS.find((r) => r.name === region)?.provinces.find((p) => p.name === province)?.municipalities ?? [], current).map(opt);

const plain = (x: string) => x.toLowerCase().replace(/^city of\s+/, '').replace(/\s+city$/, '').replace(/[.\s]+/g, ' ').trim();
/** The server may send a facility with no province. Fills it from the municipality (dummy list), so the cascading dropdowns still work. */
export const inferProvince = (region: string, city: string): string => {
  const regions = region === '' ? REGIONS : REGIONS.filter((r) => r.name === region);
  if (city !== '') for (const r of regions) for (const p of r.provinces) if (p.municipalities.some((m) => plain(m) === plain(city))) return p.name;
  return region === 'NCR' ? 'Metro Manila' : '';
};
