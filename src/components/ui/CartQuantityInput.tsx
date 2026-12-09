import { useEffect, useState } from 'react';
import { formatQuantity, parseQuantityInput } from '../../utils/quantity';

interface CartQuantityInputProps {
  quantity: number;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  onCommit: (quantity: number) => void;
}

/**
 * Compact quantity field for the cart: shows the exact quantity (1, 1.5, 0.125) and lets the
 * person type a decimal one (dot or comma). Invalid or ambiguous text is reverted, never guessed.
 */
export function CartQuantityInput({
  quantity,
  ariaLabel,
  disabled,
  className,
  onCommit,
}: CartQuantityInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    setDraft(null);
  }, [quantity]);

  function commit() {
    if (draft === null) return;
    const parsed = parseQuantityInput(draft);
    if (parsed.ok && parsed.value > 0 && parsed.value !== quantity) {
      onCommit(parsed.value);
    }
    setDraft(null);
  }

  const invalid = draft !== null && (() => {
    const r = parseQuantityInput(draft);
    return !r.ok || r.value <= 0;
  })();

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      disabled={disabled}
      value={draft ?? formatQuantity(quantity)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        }
      }}
      className={
        className ??
        `w-[52px] bg-transparent px-1 text-center text-[14px] font-semibold tabular-nums text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-[6px] ${
          invalid ? 'text-danger-text' : ''
        }`
      }
    />
  );
}
