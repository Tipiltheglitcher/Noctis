import type { NavTab, StudentProfile } from '@shared/types';

/** Onglets ouverts par l'établissement, dans l'ordre du menu. */
export function visibleTabs(profile: StudentProfile): NavTab[] {
  const { timetable, homework, grades, attendance, news, discussions, menus } = profile.availableTabs;
  const tabs: Array<[NavTab, boolean]> = [
    ['dashboard', true],
    ['timetable', timetable],
    ['homework', homework],
    ['grades', grades],
    ['attendance', attendance],
    ['messages', news || discussions],
    ['menus', menus],
    ['settings', true],
  ];
  return tabs.filter(([, visible]) => visible).map(([tab]) => tab);
}
