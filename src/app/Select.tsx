import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { IconCheck, IconChevronDown } from './icons.js';
import { BACK_PRIORITY_MENU, useBackLayer } from './back-navigation.js';

export interface EnumOption<T> {
  value: T;
  label: string;
}

interface EnumSelectProps<T extends string | null> {
  label: string;
  value: T;
  options: ReadonlyArray<EnumOption<T>>;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * 统一的自定义枚举下拉：按钮 + 浮层列表，不用浏览器默认 select。
 * 支持鼠标、Esc / ↑ / ↓ / Enter / Space；放在任何表单或顶栏里外观一致。
 */
export function EnumSelect<T extends string | null>({
  label,
  value,
  options,
  onChange,
  className = '',
}: EnumSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<T>(value);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  useBackLayer(
    open,
    () => {
      setOpen(false);
      triggerRef.current?.focus();
    },
    BACK_PRIORITY_MENU,
  );

  useEffect(() => {
    if (!open) return undefined;
    setActive(value);
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open, value]);

  const currentLabel = options.find((option) => option.value === value)?.label ?? '';

  function choose(next: T): void {
    onChange(next);
    setOpen(false);
    setActive(next);
    triggerRef.current?.focus();
  }

  function moveActive(step: number): void {
    const index = options.findIndex((option) => option.value === active);
    const start = index < 0 ? Math.max(0, options.findIndex((option) => option.value === value)) : index;
    const nextIndex = (start + step + options.length) % options.length;
    const next = options[nextIndex];
    if (next !== undefined) setActive(next.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setActive(value);
        setOpen(true);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div
      className={`enum-select ${open ? 'enum-select--open' : ''} ${className}`.trim()}
      ref={rootRef}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        ref={triggerRef}
        className="enum-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((previous) => !previous)}
      >
        <span className="enum-select__value">{currentLabel}</span>
        <IconChevronDown size={14} className="enum-select__chevron" />
      </button>
      {open && (
        <div className="enum-select__menu" role="listbox" aria-label={label}>
          {options.map((option) => {
            const selected = option.value === value;
            const highlighted = option.value === active;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                key={option.value ?? 'none'}
                className={`enum-select__option${selected ? ' enum-select__option--selected' : ''}${highlighted ? ' enum-select__option--active' : ''}`}
                onMouseEnter={() => setActive(option.value)}
                onClick={() => choose(option.value)}
              >
                <span>{option.label}</span>
                {selected && <IconCheck size={14} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
