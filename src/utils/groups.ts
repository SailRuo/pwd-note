import { VaultEntry } from '../types';

/**
 * 分组（Group）：纯自定义分组 —— 没有任何预置分类，也不自动归类。
 *
 * 分组只适用于 API Key 类型的凭据（其它类型没有分组、不可归组），组名由用户自由填写；
 * 与可多挂的 tags 互补 —— 分组负责「归类整理」，标签负责「横向标记」。
 *
 * 没有填写 group 的条目统一归入「未分组」这一个兜底分组，可照常筛选。
 */

/** 未填写分组时的兜底分组名 */
export const UNGROUPED_GROUP = '未分组';

/** 实际生效的分组（仅 API Key 有意义）：手动填写的组名（去首尾空格），为空则为「未分组」；非 API Key 一律「未分组」 */
export function effectiveGroup(entry: VaultEntry): string {
  if (entry.entry_type !== 'apikey') return UNGROUPED_GROUP;
  const g = entry.group?.trim();
  return g ? g : UNGROUPED_GROUP;
}

const GROUP_COLORS = [
  '#8b5cf6', '#ec4899', '#38bdf8', '#f59e0b', '#6366f1',
  '#10b981', '#14b8a6', '#f97316', '#84cc16', '#06b6d4',
];

/** 分组颜色按名称哈希生成（同一组名颜色稳定）；「未分组」固定灰色 */
export function getGroupColor(name: string): string {
  if (name === UNGROUPED_GROUP) return '#94a3b8';
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}

/** 分组排序：按名称字母序（中文按拼音），「未分组」永远最后 */
export function sortGroupNames(names: string[]): string[] {
  return [...names].sort((a, b) => {
    if (a === UNGROUPED_GROUP) return 1;
    if (b === UNGROUPED_GROUP) return -1;
    return a.localeCompare(b, 'zh-Hans-CN');
  });
}

export interface GroupSection {
  group: string;
  entries: VaultEntry[];
}

/**
 * 按最近复制时间倒序（稳定排序）：最近复制过的排最前；
 * 从未复制过（last_copied_at 为空）排在后面，并保持原有相对顺序。
 */
export function sortByRecentCopy(entries: VaultEntry[]): VaultEntry[] {
  return [...entries].sort(
    (a, b) => (b.last_copied_at ?? 0) - (a.last_copied_at ?? 0)
  );
}

/**
 * 按生效分组分段展示：
 * - 组内按最近复制时间倒序（最近复制的排第一）；
 * - 分组之间先按组内最新复制时间倒序（含有最近复制条目的分组置顶），
 *   都没有复制记录时按 sortGroupNames 的名称顺序。
 */
export function groupByEffectiveGroup(entries: VaultEntry[]): GroupSection[] {
  const map = new Map<string, VaultEntry[]>();
  for (const entry of entries) {
    const g = effectiveGroup(entry);
    const list = map.get(g) ?? [];
    list.push(entry);
    map.set(g, list);
  }
  const sections = sortGroupNames([...map.keys()]).map((g) => ({
    group: g,
    entries: sortByRecentCopy(map.get(g) ?? []),
  }));
  const newest = (s: GroupSection) =>
    s.entries.reduce((m, e) => Math.max(m, e.last_copied_at ?? 0), 0);
  // Array.sort 是稳定排序：复制时间相同的组保持名称顺序
  return sections.sort((a, b) => newest(b) - newest(a));
}
