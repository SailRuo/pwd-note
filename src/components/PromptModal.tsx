import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface PromptModalProps {
  title: string;
  label?: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

/**
 * 应用内单行输入弹窗，替代浏览器原生 prompt()
 * （macOS WKWebView 下 prompt()/alert() 不可用，调用后无任何反应）。
 */
export const PromptModal: React.FC<PromptModalProps> = ({
  title,
  label,
  placeholder,
  initialValue = '',
  confirmLabel = '确定',
  onSubmit,
  onClose,
}) => {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // ESC 关闭
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onSubmit(value.trim());
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 transition-all"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm glass-panel rounded-3xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b dark:border-white/10 border-slate-200/80">
          <h3 className="text-base font-bold dark:text-white text-slate-800 tracking-wide">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl dark:text-white/60 text-slate-400 hover:dark:text-white hover:text-slate-700 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-4">
          {label && (
            <label className="block text-xs font-medium dark:text-white/70 text-slate-600 mb-1">
              {label}
            </label>
          )}
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className="w-full px-3.5 py-2 glass-input rounded-xl text-xs focus:outline-none"
          />
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t dark:border-white/10 border-slate-200/80 flex items-center justify-end space-x-3 dark:bg-black/10 bg-slate-50/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium dark:text-white/70 text-slate-600 hover:text-slate-900 glass-btn rounded-xl transition-all"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="px-5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
