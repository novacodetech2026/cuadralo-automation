import { useTranslation } from 'react-i18next';
import { useCuadralo } from '../../store/CuadraloContext';
import type { Sale } from '../../types/cuadralo';
import { formatCountLabel, formatCurrency, formatTimeShort } from '../../utils/format';

interface SaleRowProps {
  sale: Sale;
  onSelect?: (sale: Sale) => void;
}

export function SaleRow({ sale, onSelect }: SaleRowProps) {
  const { t } = useTranslation();
  const { currentBusiness } = useCuadralo();
  const timeText = formatTimeShort(sale.createdAt, currentBusiness?.timezone);
  const methodLabel = t(`pos.methods.${sale.paymentMethod}`, {
    defaultValue: sale.paymentMethod,
  });

  return (
    <div
      onClick={onSelect ? () => onSelect(sale) : undefined}
      className={`flex items-center justify-between gap-4 px-4 py-3.5 bg-white ${
        onSelect ? 'hover:bg-[#F7F8FA] cursor-pointer transition-colors duration-150' : ''
      }`}
    >
      <div className="min-w-0">
        <p className="text-[15px] font-medium text-[#17191C]">
          {formatCountLabel(
            sale.itemCount,
            t('common.productSingular'),
            t('common.productPlural')
          )}
        </p>
        <div className="mt-0.5 flex items-center gap-2 text-[13px] text-[#667085]">
          <span>{methodLabel}</span>
          {timeText && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{timeText}</span>
            </>
          )}
        </div>
      </div>

      <p className="shrink-0 text-[15px] font-semibold text-[#17191C] tabular-nums">
        {formatCurrency(sale.total)}
      </p>
    </div>
  );
}
