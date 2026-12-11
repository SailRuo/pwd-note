import { useState, useEffect, useMemo, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { VaultEntry } from './types';
import { CategoryFilter, Sidebar } from './components/Sidebar';
import { EntryCard, EntryLayout } from './components/EntryCard';
import { EntryModal } from './components/EntryModal';
import { AuthModal } from './components/AuthModal';
import { ConfirmModal } from './components/ConfirmModal';
import { PromptModal } from './components/PromptModal';
import { Toast } from './components/Toast';
import {
  UNGROUPED_GROUP,
  effectiveGroup,
  getGroupColor,
  groupByEffectiveGroup,
  sortByRecentCopy,
  sortGroupNames,
} from './utils/groups';
import {
  Plus,
  Search,
  ShieldCheck,
  List,
  LayoutGrid,
  ChevronDown,
  FolderOpen,
} from 'lucide-react';

export default function App() {
  const [isInitialized, setIsInitialized] = useState<boolean>(true);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [masterPassword, setMasterPassword] = useState<string>('');
  const [entries, setEntries] = useState<VaultEntry[]>([]);

  // 主题：dark / light
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('pwd_theme') as 'dark' | 'light') || 'light';
  });

  // 同步切换 HTML root 属性
  useEffect(() => {
    localStorage.setItem('pwd_theme', theme);
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // 过滤与搜索
  const [currentCategory, setCurrentCategory] = useState<CategoryFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // 自定义分组列表（含还没归入任何条目的空分组，存本地；与主题/视图偏好同级）
  const [customGroups, setCustomGroups] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('pwd_custom_groups') || '[]');
      if (!Array.isArray(parsed)) return [];
      return Array.from(
        new Set(
          parsed.filter(
            (x): x is string =>
              typeof x === 'string' && x.trim() !== '' && x.trim() !== UNGROUPED_GROUP
          )
        )
      ).map((x) => x.trim());
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem('pwd_custom_groups', JSON.stringify(customGroups));
  }, [customGroups]);

  // 视图模式：列表 / 卡片网格（持久化到 localStorage）
  const [viewMode, setViewMode] = useState<EntryLayout>(() =>
    localStorage.getItem('pwd_view_mode') === 'grid' ? 'grid' : 'list'
  );
  useEffect(() => {
    localStorage.setItem('pwd_view_mode', viewMode);
  }, [viewMode]);

  // 分组分段折叠状态
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const toggleGroupCollapsed = (name: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  // 长按拖拽归组状态：拖拽中条目 id、悬停投放分组、浮层标题
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const [ghostTitle, setGhostTitle] = useState<string | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostPosRef = useRef({ x: 0, y: 0 });

  // 弹窗状态
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<VaultEntry | null>(null);
  const [entryToDelete, setEntryToDelete] = useState<VaultEntry | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<string | null>(null);

  // 通用输入弹窗（替代 WKWebView 不支持的原生 prompt()）
  const [promptDialog, setPromptDialog] = useState<{
    title: string;
    label?: string;
    placeholder?: string;
    confirmLabel?: string;
    onSubmit: (value: string) => void;
  } | null>(null);

  // Toast 消息
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // 检查是否已初始化
  useEffect(() => {
    async function checkInit() {
      try {
        const initialized = await invoke<boolean>('is_vault_initialized');
        setIsInitialized(initialized);
      } catch (err) {
        console.error('检查初始化失败:', err);
      }
    }
    checkInit();
  }, []);

  // 初始化保险箱
  const handleInit = async (password: string): Promise<boolean> => {
    try {
      await invoke('init_vault', { password });
      setMasterPassword(password);
      setIsInitialized(true);
      setIsUnlocked(true);
      setEntries([]);
      showToast('保险箱已创建并启用 AES-256 加密');
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 解锁保险箱
  const handleUnlock = async (password: string): Promise<boolean> => {
    try {
      const data = await invoke<VaultEntry[]>('unlock_vault', { password });
      setMasterPassword(password);
      setEntries(data || []);
      setIsUnlocked(true);
      showToast('保险箱已解锁（已启用 Touch ID 指纹秒开）');
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // Touch ID 指纹解锁
  const handleTouchIdUnlock = async (): Promise<boolean> => {
    try {
      const res = await invoke<{ master_password: string; entries: VaultEntry[] }>(
        'unlock_with_touch_id'
      );
      setMasterPassword(res.master_password);
      setEntries(res.entries || []);
      setIsUnlocked(true);
      showToast('Touch ID 验证通过，已解锁');
      return true;
    } catch (err) {
      console.error('Touch ID 解锁失败:', err);
      return false;
    }
  };

  // 保存数据到后端
  const persistEntries = async (newEntries: VaultEntry[]) => {
    try {
      await invoke('save_entries', {
        password: masterPassword,
        entries: newEntries,
      });
      setEntries(newEntries);
    } catch (err) {
      console.error('保存失败:', err);
      showToast('保存到加密文件失败！');
    }
  };

  // 保存 / 更新条目
  const handleSaveEntry = async (entry: VaultEntry) => {
    // 在弹窗里填写的新组名登记到自定义分组列表（之后侧栏/补全都能看到）
    const g = entry.group?.trim();
    if (g && g !== UNGROUPED_GROUP && !customGroups.includes(g)) {
      setCustomGroups([...customGroups, g]);
    }
    let updated: VaultEntry[];
    const exists = entries.some((e) => e.id === entry.id);
    if (exists) {
      updated = entries.map((e) => (e.id === entry.id ? entry : e));
      showToast(`已更新：${entry.title}`);
    } else {
      updated = [entry, ...entries];
      showToast(`已新增：${entry.title}`);
    }
    await persistEntries(updated);
    setModalOpen(false);
    setEditingEntry(null);
  };

  // 删除确认
  const handleConfirmDelete = async () => {
    if (!entryToDelete) return;
    const id = entryToDelete.id;
    const title = entryToDelete.title;
    const updated = entries.filter((e) => e.id !== id);
    await persistEntries(updated);
    setEntryToDelete(null);
    showToast(`凭据「${title}」已删除`);
  };

  // 切换收藏
  const handleToggleFavorite = async (id: string) => {
    const updated = entries.map((e) =>
      e.id === id ? { ...e, favorite: !e.favorite } : e
    );
    await persistEntries(updated);
  };

  // 记录最近复制时间（随保险箱加密持久化，列表据此把最近复制的排到最前）
  const handleCopied = async (id: string) => {
    const now = Date.now();
    const target = entries.find((e) => e.id === id);
    if (!target || (target.last_copied_at && now - target.last_copied_at < 1000)) return;
    const updated = entries.map((e) =>
      e.id === id ? { ...e, last_copied_at: now } : e
    );
    await persistEntries(updated);
  };

  // 新建分组（侧栏 + 按钮）：先建空分组，之后编辑条目时即可归入
  const handleCreateGroup = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === UNGROUPED_GROUP) return;
    if (
      customGroups.includes(trimmed) ||
      entries.some((e) => effectiveGroup(e) === trimmed)
    ) {
      showToast(`分组「${trimmed}」已存在`);
      setSelectedGroup(trimmed);
      return;
    }
    setCustomGroups([...customGroups, trimmed]);
    setSelectedGroup(trimmed);
    showToast(`已新建分组「${trimmed}」，编辑凭据时可归入该组`);
  };

  // 请求删除分组（弹确认框；确认后组内凭据移回未分组）
  const handleDeleteGroup = (name: string) => {
    setGroupToDelete(name);
  };

  const handleConfirmDeleteGroup = async () => {
    if (!groupToDelete) return;
    const name = groupToDelete;
    const affected = entries.filter((e) => effectiveGroup(e) === name);
    if (affected.length > 0) {
      const updated = entries.map((e) =>
        effectiveGroup(e) === name ? { ...e, group: undefined } : e
      );
      await persistEntries(updated);
    }
    setCustomGroups(customGroups.filter((g) => g !== name));
    if (selectedGroup === name) setSelectedGroup(null);
    setGroupToDelete(null);
    showToast(
      affected.length > 0
        ? `已删除分组「${name}」，${affected.length} 条凭据已移回未分组`
        : `已删除空分组「${name}」`
    );
  };

  // 拖拽归组：把条目移入指定分组（groupName=null 表示移出分组）
  const handleAssignGroup = async (id: string, groupName: string | null) => {
    const target = entries.find((e) => e.id === id);
    if (!target) return;
    // 分组只作用于 API Key
    if (target.entry_type !== 'apikey') return;
    const newGroup = groupName?.trim() ? groupName.trim() : undefined;
    const current = target.group?.trim() ? target.group.trim() : undefined;
    if (current === newGroup) return;
    const updated = entries.map((e) =>
      e.id === id ? { ...e, group: newGroup } : e
    );
    await persistEntries(updated);
    if (newGroup && !customGroups.includes(newGroup)) {
      setCustomGroups([...customGroups, newGroup]);
    }
    showToast(
      newGroup
        ? `已将「${target.title}」移入「${newGroup}」`
        : `已将「${target.title}」移出分组`
    );
  };

  // 指针拖拽归组（不依赖 WKWebView 中不可靠的 HTML5 拖放）：
  // 按住移动一小段、或停顿 200ms 任一先满足即进入拖拽，浮层跟随光标；拖到分组上实时高亮，松手归组。
  const handleEntryPointerDown = (e: React.PointerEvent, entry: VaultEntry) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 分组只作用于 API Key：其它类型不可拖拽归组
    if (entry.entry_type !== 'apikey') return;
    // 输入框/链接不触发拖拽；按钮区域可起拖，拖拽结束后会吞掉随后的点击防误触
    if ((e.target as HTMLElement).closest('a, input, textarea, select')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let entered = false;
    let timer = 0;
    let lastX = startX;
    let lastY = startY;

    function hitTestGroup(x: number, y: number): string | null {
      const el = document.elementFromPoint(x, y);
      const t = el?.closest?.('[data-drop-group]') as HTMLElement | null;
      return t?.dataset.dropGroup ?? null;
    }

    function moveGhost(x: number, y: number) {
      ghostPosRef.current = { x, y };
      if (ghostRef.current) {
        ghostRef.current.style.transform = `translate(${x + 14}px, ${y + 16}px)`;
      }
    }

    function updateTarget(x: number, y: number) {
      const name = hitTestGroup(x, y);
      setDragOverGroup((prev) => (prev === name ? prev : name));
    }

    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }

    function endDrag(dropX: number | null, dropY: number | null) {
      cleanup();
      document.body.style.cursor = '';
      // 吞掉拖拽结束后的那次 click，避免从按钮区域起拖松手时误触发按钮
      const swallow = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener('click', swallow, true);
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 350);
      setDraggingId(null);
      setDragOverGroup(null);
      setGhostTitle(null);
      if (dropX !== null && dropY !== null) {
        const name = hitTestGroup(dropX, dropY);
        if (name) {
          void handleAssignGroup(entry.id, name === UNGROUPED_GROUP ? null : name);
        }
      }
    }

    function enterDrag(x: number, y: number) {
      if (entered) return;
      entered = true;
      window.clearTimeout(timer);
      window.getSelection()?.removeAllRanges();
      document.body.style.cursor = 'grabbing';
      setDraggingId(entry.id);
      setGhostTitle(entry.title);
      ghostPosRef.current = { x, y };
      requestAnimationFrame(() => moveGhost(x, y));
      updateTarget(x, y);
    }

    function onMove(ev: PointerEvent) {
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!entered) {
        // 按住移动一小段即进入拖拽（停顿长按与移动拖拽二选一，先到者生效）
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
          enterDrag(ev.clientX, ev.clientY);
        }
        return;
      }
      moveGhost(ev.clientX, ev.clientY);
      updateTarget(ev.clientX, ev.clientY);
    }

    function onUp(ev: PointerEvent) {
      if (entered) endDrag(ev.clientX, ev.clientY);
      else cleanup();
    }

    function onCancel() {
      if (entered) endDrag(null, null);
      else cleanup();
    }

    timer = window.setTimeout(() => enterDrag(lastX, lastY), 200);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // 锁定保险箱
  const handleLock = () => {
    setIsUnlocked(false);
    setMasterPassword('');
    setEntries([]);
    showToast('已锁定');
  };

  // 新建分组（侧栏 + 按钮触发，弹窗收集名称）
  const handleCreateGroupRequest = () => {
    setPromptDialog({
      title: '新建分组',
      label: '分组名称',
      placeholder: '输入分组名称',
      confirmLabel: '创建',
      onSubmit: (name) => {
        handleCreateGroup(name);
        setPromptDialog(null);
      },
    });
  };

  // 导出备份
  const handleExportBackup = () => {
    setPromptDialog({
      title: '导出加密备份',
      label: '备份文件路径',
      placeholder: '/Users/xxx/backup.enc',
      confirmLabel: '导出',
      onSubmit: async (targetPath) => {
        setPromptDialog(null);
        try {
          await invoke('export_vault_backup', {
            password: masterPassword,
            targetPath,
          });
          showToast('备份导出成功！');
        } catch (err) {
          showToast(`导出失败：${err}`);
        }
      },
    });
  };

  // 导入备份
  const handleImportBackup = () => {
    setPromptDialog({
      title: '导入备份数据',
      label: '备份文件路径',
      placeholder: '/Users/xxx/backup.enc',
      confirmLabel: '导入',
      onSubmit: async (importPath) => {
        setPromptDialog(null);
        try {
          const imported = await invoke<VaultEntry[]>('import_vault_backup', {
            password: masterPassword,
            importPath,
          });
          setEntries(imported);
          showToast('备份恢复成功！');
        } catch (err) {
          showToast(`导入失败：${err}`);
        }
      },
    });
  };

  // 计算所有的 tags
  const allTags = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => e.tags?.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [entries]);

  // 计算计数
  const counts = useMemo(() => {
    return {
      all: entries.length,
      favorite: entries.filter((e) => e.favorite).length,
      apikey: entries.filter((e) => e.entry_type === 'apikey').length,
      login: entries.filter((e) => e.entry_type === 'login').length,
      server: entries.filter((e) => e.entry_type === 'server').length,
      note: entries.filter((e) => e.entry_type === 'note').length,
      totp: entries.filter((e) => e.entry_type === 'totp').length,
    };
  }, [entries]);

  // 计算当前默认新增类型与按钮文案
  const defaultNewType = useMemo(() => {
    if (
      currentCategory === 'login' ||
      currentCategory === 'apikey' ||
      currentCategory === 'server' ||
      currentCategory === 'note' ||
      currentCategory === 'totp'
    ) {
      return currentCategory;
    }
    return 'apikey';
  }, [currentCategory]);

  // 当前是否处于具体分类（从该分类新增时类型已定，弹窗内不再允许切换）
  const isConcreteCategory =
    currentCategory === 'login' ||
    currentCategory === 'apikey' ||
    currentCategory === 'server' ||
    currentCategory === 'note' ||
    currentCategory === 'totp';

  const newButtonLabel = useMemo(() => {
    switch (currentCategory) {
      case 'apikey':
        return '新增 API Key';
      case 'login':
        return '新增账号密码';
      case 'server':
        return '新增服务器';
      case 'note':
        return '新增安全备忘';
      case 'totp':
        return '新增验证器';
      default:
        return '新增凭据';
    }
  }, [currentCategory]);

  // 基础过滤（类型 + 标签 + 搜索，搜索含分组名）；分组筛选单独在下面叠加
  const baseFiltered = useMemo(() => {
    return entries.filter((entry) => {
      if (currentCategory === 'favorite' && !entry.favorite) return false;
      if (
        currentCategory !== 'all' &&
        currentCategory !== 'favorite' &&
        entry.entry_type !== currentCategory
      )
        return false;

      if (selectedTag && !entry.tags?.includes(selectedTag)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = entry.title.toLowerCase().includes(q);
        const inUsername = entry.username?.toLowerCase().includes(q);
        const inTags = entry.tags?.some((t) => t.toLowerCase().includes(q));
        const inNotes = entry.notes?.toLowerCase().includes(q);
        const inHost = entry.host?.toLowerCase().includes(q);
        const inTotp =
          entry.totp_issuer?.toLowerCase().includes(q) ||
          entry.totp_account?.toLowerCase().includes(q);
        const inGroup =
          entry.entry_type === 'apikey' &&
          (effectiveGroup(entry).toLowerCase().includes(q) ||
            entry.group?.toLowerCase().includes(q));
        return inTitle || inUsername || inTags || inNotes || inHost || inGroup || inTotp;
      }

      return true;
    });
  }, [entries, currentCategory, selectedTag, searchQuery]);

  // 分组统计：仅 API Key 有分组，按当前搜索范围统计其分组数量（供筛选条与侧栏分组列表使用）
  const groupStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of baseFiltered) {
      if (e.entry_type !== 'apikey') continue;
      const g = effectiveGroup(e);
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return sortGroupNames([...counts.keys()]).map((name) => ({
      name,
      count: counts.get(name) ?? 0,
    }));
  }, [baseFiltered]);

  // 侧栏分组列表 = 当前范围统计的分组 + 自定义空分组（count=0）
  const sidebarGroups = useMemo(() => {
    const map = new Map(groupStats.map((g) => [g.name, g.count]));
    for (const name of customGroups) {
      if (!map.has(name)) map.set(name, 0);
    }
    return sortGroupNames([...map.keys()]).map((name) => ({
      name,
      count: map.get(name) ?? 0,
    }));
  }, [groupStats, customGroups]);

  // 全部条目的分组名（供编辑弹窗补全建议）
  const allGroupNames = useMemo(
    () =>
      sortGroupNames([
        ...new Set(
          entries
            .filter((e) => e.entry_type === 'apikey')
            .map((e) => effectiveGroup(e))
        ),
      ]),
    [entries]
  );

  // 叠加分组筛选后的最终列表（最近复制过的排在最前）
  const filteredEntries = useMemo(() => {
    const list = selectedGroup
      ? baseFiltered.filter((e) => effectiveGroup(e) === selectedGroup)
      : baseFiltered;
    return sortByRecentCopy(list);
  }, [baseFiltered, selectedGroup]);

  // 按分组分段（未选定分组筛选时展示分段标题，选定分组后直接平铺）
  const groupedEntries = useMemo(
    () => groupByEffectiveGroup(filteredEntries),
    [filteredEntries]
  );

  const hasActiveFilter =
    currentCategory !== 'all' ||
    selectedTag !== null ||
    selectedGroup !== null ||
    searchQuery.trim() !== '';

  const clearAllFilters = () => {
    setCurrentCategory('all');
    setSelectedTag(null);
    setSelectedGroup(null);
    setSearchQuery('');
  };

  // 当前条目列表的渲染（列表横条 / 卡片网格）
  const renderEntries = (list: VaultEntry[]) => {
    const cards = list.map((entry) => (
      <EntryCard
        key={entry.id}
        entry={entry}
        layout={viewMode}
        onEdit={() => {
          setEditingEntry(entry);
          setModalOpen(true);
        }}
        onDelete={() => setEntryToDelete(entry)}
        onToggleFavorite={() => handleToggleFavorite(entry.id)}
        onCopied={handleCopied}
        onEntryPointerDown={handleEntryPointerDown}
        dragging={draggingId === entry.id}
        onSelectGroup={(g) => {
          // 分组筛选只在 API Keys 分类内生效；从其它视图点分组标签时跳过去
          setCurrentCategory('apikey');
          setSelectedGroup(g);
        }}
        onSelectTag={(t) => setSelectedTag(selectedTag === t ? null : t)}
        showToast={showToast}
      />
    ));
    return viewMode === 'grid' ? (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {cards}
      </div>
    ) : (
      <div className="space-y-2.5">{cards}</div>
    );
  };

  const isDark = theme === 'dark';

  return (
    <div
      className={`relative flex h-screen w-screen overflow-hidden transition-colors duration-300 ${
        isDark
          ? 'bg-gradient-to-br from-[#131522] via-[#0e101a] to-[#0a0b12] text-white'
          : 'bg-gradient-to-br from-[#f8fafc] via-[#eef2f9] to-[#e2e8f0] text-slate-800'
      }`}
    >
      {/* 锁屏与初始化 Modal */}
      {!isUnlocked && (
        <AuthModal
          isInitialized={isInitialized}
          onUnlock={handleUnlock}
          onInit={handleInit}
          onTouchIdUnlock={handleTouchIdUnlock}
        />
      )}

      {/* 1. 左侧紧凑侧边栏 */}
      <div className="relative z-10 flex h-full shrink-0">
        <Sidebar
          currentCategory={currentCategory}
          onSelectCategory={setCurrentCategory}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
          allTags={allTags}
          selectedGroup={selectedGroup}
          onSelectGroup={setSelectedGroup}
          groups={sidebarGroups}
          onCreateGroupRequest={handleCreateGroupRequest}
          onDeleteGroup={handleDeleteGroup}
          dropTargetGroup={dragOverGroup}
          counts={counts}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLock={handleLock}
          onExport={handleExportBackup}
          onImport={handleImportBackup}
        />
      </div>

      {/* 2. 右侧全宽直观卡片流 */}
      <div
        className={`relative z-10 flex-1 flex flex-col h-full overflow-hidden transition-colors ${
          isDark ? 'bg-black/10' : 'bg-white/30'
        }`}
      >
        {/* 顶部搜索与操作栏 */}
        <div
          className={`p-4 border-b flex items-center justify-between gap-4 ${
            isDark ? 'border-white/10' : 'border-slate-200/80'
          }`}
        >
          <div className="relative flex-1 max-w-md">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="快速搜索密钥、平台、标签..."
              className={`w-full pl-9 pr-4 py-2 glass-input rounded-xl text-xs focus:outline-none transition-all ${
                isDark ? 'placeholder-white/40' : 'placeholder-slate-400'
              }`}
            />
            <Search
              className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${
                isDark ? 'text-white/40' : 'text-slate-400'
              }`}
            />
          </div>

          <div className="flex items-center space-x-3 shrink-0">
            <span
              className={`text-xs font-mono ${
                isDark ? 'text-white/40' : 'text-slate-500'
              }`}
            >
              共 {filteredEntries.length} 项
            </span>

            {/* 视图切换：列表 / 卡片 */}
            <div
              className={`flex p-0.5 rounded-xl border ${
                isDark
                  ? 'border-white/10 bg-black/30'
                  : 'border-slate-200/80 bg-slate-100/80'
              }`}
              title="切换列表 / 卡片视图"
            >
              <button
                onClick={() => setViewMode('list')}
                title="列表视图"
                className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all ${
                  viewMode === 'list'
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                    : isDark
                    ? 'text-white/50 hover:text-white'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>列表</span>
              </button>
              <button
                onClick={() => setViewMode('grid')}
                title="卡片视图"
                className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all ${
                  viewMode === 'grid'
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                    : isDark
                    ? 'text-white/50 hover:text-white'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>卡片</span>
              </button>
            </div>

            <button
              onClick={() => {
                setEditingEntry(null);
                setModalOpen(true);
              }}
              className="flex items-center space-x-1.5 py-2 px-3.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/30 transition-all active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" />
              <span>{newButtonLabel}</span>
            </button>
          </div>
        </div>

        {/* 分组筛选条（按当前类型/搜索范围计数，与左侧栏分组同步） */}
        {currentCategory === 'apikey' && groupStats.length > 0 && (
          <div
            className={`px-4 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 ${
              isDark ? 'border-white/10' : 'border-slate-200/80'
            }`}
          >
            <span
              className={`flex items-center space-x-1 text-[10px] font-semibold tracking-wider uppercase shrink-0 pr-1 ${
                isDark ? 'text-white/40' : 'text-slate-400'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>分组</span>
            </span>
            <button
              onClick={() => setSelectedGroup(null)}
              className={`flex items-center space-x-1.5 text-[11px] px-2.5 py-1 rounded-lg border transition-all shrink-0 ${
                selectedGroup === null
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white border-transparent shadow-sm font-semibold'
                  : isDark
                  ? 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10 hover:text-white'
                  : 'bg-white/60 text-slate-600 border-slate-300/60 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              <span>全部</span>
              <span className="text-[10px] opacity-70">{baseFiltered.length}</span>
            </button>
            {groupStats.map((g) => {
              const active = selectedGroup === g.name;
              const color = getGroupColor(g.name);
              return (
                <button
                  key={g.name}
                  title={`把条目拖到这里归入「${g.name}」`}
                  onClick={() => setSelectedGroup(active ? null : g.name)}
                  data-drop-group={g.name}
                  className={`flex items-center space-x-1.5 text-[11px] px-2.5 py-1 rounded-lg border transition-all shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white border-transparent shadow-sm font-semibold'
                      : isDark
                      ? 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10 hover:text-white'
                      : 'bg-white/60 text-slate-600 border-slate-300/60 hover:bg-slate-200 hover:text-slate-900'
                  } ${dragOverGroup === g.name ? 'ring-2 ring-indigo-300 shadow-lg shadow-indigo-500/40' : ''}`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#fff' : color }}
                  />
                  <span>{g.name}</span>
                  <span className="text-[10px] opacity-70">{g.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 凭据卡片列表流 */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredEntries.length === 0 ? (
            <div
              className={`h-full flex flex-col items-center justify-center p-8 text-center ${
                isDark ? 'text-white/40' : 'text-slate-400'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl glass-card flex items-center justify-center mb-3">
                <ShieldCheck className="w-6 h-6 opacity-60" />
              </div>
              <p className="text-xs">当前没有找到相关凭据</p>
              <button
                onClick={() => {
                  setEditingEntry(null);
                  setModalOpen(true);
                }}
                className="mt-3 text-xs text-indigo-500 hover:text-indigo-600 font-semibold"
              >
                + 点击{newButtonLabel}
              </button>
              {hasActiveFilter && (
                <button
                  onClick={clearAllFilters}
                  className={`mt-2 text-xs font-medium px-3 py-1.5 rounded-lg border transition-all ${
                    isDark
                      ? 'border-white/15 text-white/60 hover:text-white hover:bg-white/10'
                      : 'border-slate-300 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60'
                  }`}
                >
                  清除全部筛选
                </button>
              )}
            </div>
          ) : selectedGroup || currentCategory !== 'apikey' ? (
            /* 已选定单个分组：直接平铺 */
            renderEntries(filteredEntries)
          ) : (
            /* 未筛选分组：按分组分段（可折叠）展示 */
            <div className="space-y-5">
              {groupedEntries.map((section) => {
                const collapsed = collapsedGroups.has(section.group);
                return (
                  <div key={section.group}>
                    <button
                      onClick={() => toggleGroupCollapsed(section.group)}
                      data-drop-group={section.group}
                      className={`flex items-center space-x-2 mb-2.5 group/sectionheader rounded-lg transition-shadow ${
                        dragOverGroup === section.group
                          ? 'ring-2 ring-indigo-400/80 bg-indigo-500/10 px-1.5 -ml-1.5'
                          : ''
                      }`}
                      title={
                        collapsed ? '展开分组（也可拖入条目归组）' : '折叠分组（也可拖入条目归组）'
                      }
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          collapsed ? '-rotate-90' : ''
                        } ${isDark ? 'text-white/40' : 'text-slate-400'}`}
                      />
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: getGroupColor(section.group) }}
                      />
                      <span
                        className={`text-xs font-semibold ${
                          isDark ? 'text-white/80' : 'text-slate-700'
                        }`}
                      >
                        {section.group}
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                          isDark
                            ? 'bg-white/10 text-white/50'
                            : 'bg-slate-200/80 text-slate-500'
                        }`}
                      >
                        {section.entries.length}
                      </span>
                    </button>
                    {!collapsed && renderEntries(section.entries)}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 新增/编辑 Modal */}
      {modalOpen && (
        <EntryModal
          initialData={editingEntry}
          defaultType={defaultNewType}
          lockType={editingEntry !== null || isConcreteCategory}
          existingGroups={Array.from(new Set([...customGroups, ...allGroupNames]))}
          onSave={handleSaveEntry}
          onClose={() => {
            setModalOpen(false);
            setEditingEntry(null);
          }}
        />
      )}

      {/* 删除二次确认 Modal */}
      {entryToDelete && (
        <ConfirmModal
          title={`删除「${entryToDelete.title}」？`}
          message="此操作将从加密保险箱中永久抹除该凭据，无法找回。"
          onConfirm={handleConfirmDelete}
          onCancel={() => setEntryToDelete(null)}
        />
      )}

      {/* 删除分组二次确认 */}
      {groupToDelete && (
        <ConfirmModal
          title={`删除分组「${groupToDelete}」？`}
          message={
            entries.some((e) => effectiveGroup(e) === groupToDelete)
              ? '该分组内的凭据将移回「未分组」，不会被删除。此操作无法撤销。'
              : '这是一个空分组，删除后无法恢复。'
          }
          onConfirm={handleConfirmDeleteGroup}
          onCancel={() => setGroupToDelete(null)}
        />
      )}

      {/* 长按拖拽浮层（跟随光标，pointer-events-none 不挡命中检测） */}
      {ghostTitle && (
        <div
          ref={ghostRef}
          className="fixed left-0 top-0 z-[100] pointer-events-none"
          style={{
            transform: `translate(${ghostPosRef.current.x + 14}px, ${ghostPosRef.current.y + 16}px)`,
          }}
        >
          <div className="rotate-2 glass-panel rounded-xl px-3 py-2 shadow-2xl flex items-center space-x-2 max-w-[220px]">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: getGroupColor(dragOverGroup ?? UNGROUPED_GROUP),
              }}
            />
            <span className="text-xs font-semibold truncate dark:text-white text-slate-800">
              {ghostTitle}
            </span>
          </div>
        </div>
      )}

      {/* 通用输入弹窗（新建分组 / 导出 / 导入路径） */}
      {promptDialog && (
        <PromptModal
          title={promptDialog.title}
          label={promptDialog.label}
          placeholder={promptDialog.placeholder}
          confirmLabel={promptDialog.confirmLabel}
          onSubmit={promptDialog.onSubmit}
          onClose={() => setPromptDialog(null)}
        />
      )}

      {/* 消息 Toast */}
      <Toast message={toastMessage} />
    </div>
  );
}
