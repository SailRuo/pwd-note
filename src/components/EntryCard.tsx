import React, { useState, useEffect } from 'react';
import { VaultEntry } from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { effectiveGroup, getGroupColor } from '../utils/groups';
import { generateTotp } from '../utils/totp';
import {
  Copy,
  Check,
  Edit3,
  Trash2,
  Star,
  Key,
  Globe,
  Server,
  FileText,
  Timer,
} from 'lucide-react';

export type EntryLayout = 'list' | 'grid';

interface EntryCardProps {
  entry: VaultEntry;
  layout?: EntryLayout;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onSelectGroup?: (group: string) => void;
  onSelectTag?: (tag: string) => void;
  /** 复制成功回调（供 App 记录 last_copied_at 并置顶） */
  onCopied?: (id: string) => void;
  /** 长按拖拽起点回调（供 App 实现指针拖拽归组；按钮等交互元素不上报） */
  onEntryPointerDown?: (e: React.PointerEvent, entry: VaultEntry) => void;
  /** 该条目正在被拖拽时置灰 */
  dragging?: boolean;
  showToast: (msg: string) => void;
}

/** 最近复制时间的相对表述，如「刚刚复制」「3分钟前复制」 */
function formatCopiedAgo(ts: number): string {
  const minutes = Math.floor((Date.now() - ts) / 60000);
  if (minutes < 1) return '刚刚复制';
  if (minutes < 60) return `${minutes}分钟前复制`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前复制`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前复制`;
  return `${Math.floor(days / 30)}个月前复制`;
}

export const EntryCard: React.FC<EntryCardProps> = ({
  entry,
  layout = 'list',
  onEdit,
  onDelete,
  onToggleFavorite,
  onSelectGroup,
  onSelectTag,
  onCopied,
  onEntryPointerDown,
  dragging,
  showToast,
}) => {
  const [copied, setCopied] = useState(false);

  // 验证器：每 500ms 刷新一次动态码与倒计时
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (entry.entry_type !== 'totp') return;
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [entry.entry_type]);
  const totpResult =
    entry.entry_type === 'totp' && entry.totp_secret
      ? generateTotp(entry.totp_secret, nowMs)
      : null;

  const getMainSecret = () => {
    if (entry.entry_type === 'apikey') return entry.api_key || '';
    if (entry.entry_type === 'totp') return totpResult?.code || '';
    if (entry.entry_type === 'login' || entry.entry_type === 'server') return entry.password || '';
    return entry.notes || '';
  };

  const secretText = getMainSecret();
  const group = effectiveGroup(entry);
  const groupColor = getGroupColor(group);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!secretText) return;
    const ok = await copyToClipboard(secretText);
    if (ok) {
      setCopied(true);
      onCopied?.(entry.id);
      showToast(`已复制 ${entry.title} 的凭据`);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const getIcon = () => {
    switch (entry.entry_type) {
      case 'apikey':
        return <Key className="w-4 h-4 text-amber-500" />;
      case 'login':
        return <Globe className="w-4 h-4 text-indigo-500" />;
      case 'server':
        return <Server className="w-4 h-4 text-emerald-500" />;
      case 'totp':
        return <Timer className="w-4 h-4 text-fuchsia-500" />;
      default:
        return <FileText className="w-4 h-4 text-sky-500" />;
    }
  };

  // 副标题：验证器发行者/账号 > 账号 > 主机 > 网址 > 接口地址
  const totpLabel = [entry.totp_issuer, entry.totp_account].filter(Boolean).join(' · ');
  const subtitle =
    totpLabel ||
    entry.username ||
    (entry.host ? `${entry.host}${entry.port ? `:${entry.port}` : ''}` : '') ||
    entry.url ||
    entry.base_url ||
    '';

  const iconBox = (
    <div
      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
      style={{
        backgroundColor: `${groupColor}1a`,
        borderColor: `${groupColor}38`,
      }}
      title={`${group} · 按住条目拖到分组上可换组`}
    >
      {getIcon()}
    </div>
  );

  // 长按拖拽入口：指针按住条目时通知 App（App 内部做长按判定与浮层跟随）
  const dragProps = {
    onPointerDown: (e: React.PointerEvent) => {
      // 分组只作用于 API Key：其它类型不可拖拽归组
      if (entry.entry_type === 'apikey') onEntryPointerDown?.(e, entry);
    },
  };

  const starButton = (
    <button
      onClick={onToggleFavorite}
      title={entry.favorite ? '取消星标' : '加为星标'}
      className={`rounded shrink-0 transition-colors ${
        layout === 'grid' ? 'p-0.5' : 'p-0.5'
      } ${
        entry.favorite
          ? 'text-amber-400'
          : 'dark:text-white/20 text-slate-300 hover:text-amber-400 ' +
            (layout === 'grid' ? '' : 'opacity-0 group-hover:opacity-100')
      }`}
    >
      <Star className="w-3.5 h-3.5 fill-current" />
    </button>
  );

  const groupChip = entry.entry_type === 'apikey' ? (
    <button
      onClick={() => onSelectGroup?.(group)}
      title={`按「${group}」分组筛选`}
      className="inline-flex items-center space-x-1 text-[10px] px-1.5 py-0.2 rounded font-medium border transition-opacity hover:opacity-80 shrink-0"
      style={{
        color: groupColor,
        backgroundColor: `${groupColor}14`,
        borderColor: `${groupColor}30`,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: groupColor }}
      />
      <span>{group}</span>
    </button>
  ) : null;

  const tagChips = entry.tags.map((t) => (
    <button
      key={t}
      onClick={() => onSelectTag?.(t)}
      title={`按标签「${t}」筛选`}
      className="text-[10px] px-1.5 py-0.2 rounded dark:bg-indigo-500/20 bg-indigo-50 dark:text-indigo-300 text-indigo-600 font-mono border dark:border-transparent border-indigo-200/50 hover:opacity-80 transition-opacity shrink-0"
    >
      #{t}
    </button>
  ));

  const copiedAgo =
    entry.last_copied_at != null ? (
      <span className="text-[10px] dark:text-white/35 text-slate-400 shrink-0">
        {formatCopiedAgo(entry.last_copied_at)}
      </span>
    ) : null;

  // 验证器动态码展示块（列表模式居中、卡片模式整行）
  const totpCodeBlock = (wide: boolean) =>
    entry.entry_type === 'totp' ? (
      totpResult ? (
        <div
          className={`flex flex-col items-center gap-1.5 ${
            wide ? 'w-full' : 'shrink-0 w-[150px]'
          }`}
        >
          <div className="font-mono text-xl font-bold tracking-[0.25em] dark:text-fuchsia-200 text-fuchsia-700 select-text">
            {totpResult.code.slice(0, 3)} {totpResult.code.slice(3)}
          </div>
          <div className="w-full h-1 rounded-full dark:bg-white/10 bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-500 ease-linear"
              style={{ width: `${totpResult.progress * 100}%` }}
            />
          </div>
          <span className="text-[10px] dark:text-white/35 text-slate-400">
            {totpResult.secondsLeft} 秒后刷新
          </span>
        </div>
      ) : (
        <span className="text-xs text-rose-400 shrink-0">TOTP 密钥无效</span>
      )
    ) : null;

  const copyButton = (className: string) => (
    <button
      onClick={handleCopy}
      disabled={!secretText}
      className={`${className} flex items-center justify-center space-x-1 py-1.5 rounded-xl text-xs font-semibold shadow-sm transition-all active:scale-95 ${
        copied
          ? 'bg-emerald-500 text-white shadow-emerald-500/30'
          : 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-indigo-600/30'
      }`}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? '已复制！' : '复制'}</span>
    </button>
  );

  const editButton = (
    <button
      onClick={onEdit}
      title="编辑"
      className="p-1.5 rounded-lg dark:text-white/40 text-slate-400 hover:dark:text-white hover:text-slate-800 hover:bg-black/5 dark:hover:bg-white/10 opacity-0 group-hover:opacity-100 transition-all"
    >
      <Edit3 className="w-3.5 h-3.5" />
    </button>
  );

  const deleteButton = (
    <button
      onClick={onDelete}
      title="删除"
      className="p-1.5 rounded-lg text-rose-500/70 hover:text-rose-600 hover:bg-rose-500/10 opacity-0 group-hover:opacity-100 transition-all"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );

  /* ---------- 卡片布局（网格） ---------- */
  if (layout === 'grid') {
    return (
      <div {...dragProps} className={`group glass-card glass-card-hover rounded-2xl p-4 flex flex-col gap-3 h-full transition-all ${entry.entry_type === 'apikey' ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging ? 'opacity-40' : ''}`}>
        {/* 头部：图标 + 标题/副标题 + 星标 */}
        <div className="flex items-start space-x-3 min-w-0">
          {iconBox}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate dark:text-white text-slate-800" title={entry.title}>
              {entry.title}
            </div>
            {subtitle && (
              <div className="text-[11px] dark:text-white/50 text-slate-400 truncate mt-0.5" title={subtitle}>
                {subtitle}
              </div>
            )}
          </div>
          {starButton}
        </div>

        {/* 验证器动态码 */}
        {totpCodeBlock(true)}

        {/* 分组 + 标签 */}
        <div className="flex flex-wrap items-center gap-1.5 min-h-[18px]">
          {groupChip}
          {tagChips}
          {copiedAgo}
        </div>

        {/* 底部：复制占满 + 编辑/删除 */}
        <div className="flex items-center space-x-1.5 mt-auto pt-0.5">
          {copyButton('flex-1 w-full')}
          {editButton}
          {deleteButton}
        </div>
      </div>
    );
  }

  /* ---------- 列表布局（横条，默认） ---------- */
  return (
    <div {...dragProps} className={`group glass-card glass-card-hover rounded-2xl p-4 flex items-center justify-between gap-4 transition-all ${entry.entry_type === 'apikey' ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging ? 'opacity-40' : ''}`}>
      {/* 1. 左侧：图标 + 标题 + 账号/分组/标签（占满剩余宽度，不再展示密钥框） */}
      <div className="flex items-center space-x-3 flex-1 min-w-0">
        {iconBox}
        <div className="min-w-0 flex-1">
          <div className="flex items-center space-x-1.5">
            <span
              title={entry.title}
              className="text-sm font-semibold truncate dark:text-white text-slate-800"
            >
              {entry.title}
            </span>
            {starButton}
          </div>
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1 mt-1">
            {subtitle && (
              <span className="text-[11px] dark:text-white/50 text-slate-400 truncate max-w-[240px]">
                {subtitle}
              </span>
            )}
            {groupChip}
            {tagChips}
            {copiedAgo}
          </div>
        </div>
      </div>

      {/* 验证器动态码（列表模式居中显示） */}
      {totpCodeBlock(false)}

      {/* 2. 右侧：直接一键复制 + 操作按钮 */}
      <div className="flex items-center space-x-2 shrink-0">
        {copyButton('w-20')}
        {editButton}
        {deleteButton}
      </div>
    </div>
  );
};
