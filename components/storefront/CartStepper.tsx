import { Minus, Plus, Trash2 } from "lucide-react";
export function CartStepper({
  name,
  quantity,
  minus,
  plus,
  remove,
  limit,
  minimum,
}: {
  name: string;
  quantity: number;
  minus: () => void;
  plus: () => void;
  remove?: () => void;
  limit?: boolean;
  minimum?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        aria-label={"Уменьшить количество · " + name}
        disabled={minimum}
        onClick={minus}
        className="w-8 h-8 rounded-full bg-[#F1F3F6] flex items-center justify-center text-tiyin-ink tiyin-press"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <span className="w-5 text-center text-xs font-extrabold tiyin-price">
        {quantity}
      </span>
      <button
        type="button"
        aria-label={"Добавить ещё · " + name}
        disabled={limit}
        onClick={plus}
        className="w-8 h-8 rounded-full bg-tiyin-blue text-white flex items-center justify-center shadow-sm tiyin-press"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
      {remove && (
        <button
          type="button"
          aria-label={"Удалить · " + name}
          onClick={remove}
          className="p-1.5 text-slate-400 hover:text-red-600"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
