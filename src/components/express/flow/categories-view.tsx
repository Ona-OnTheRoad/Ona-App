import { EXPRESS_GROUPS, type ExpressGroup } from "@/lib/express/groups";
import { cn } from "@/lib/utils";
import type { ExpressTheme } from "./types";

type Props = { theme: ExpressTheme; onPickGroup: (group: ExpressGroup) => void };

export function CategoriesView({ theme, onPickGroup }: Props) {
  const { ink, muted, rowCard } = theme;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pt-2">
      {EXPRESS_GROUPS.map((g) => (
        <button
          key={g.id}
          type="button"
          onClick={() => onPickGroup(g.id)}
          className={cn(
            "w-full rounded-[4px] border-0 px-3 py-3.5 text-left transition-transform active:scale-[0.985]",
            rowCard,
          )}
        >
          <span className={cn("block text-[15px] font-extrabold", ink)}>
            {g.name}
          </span>
          <span className={cn("mt-0.5 block text-[11px] font-medium", muted)}>
            {g.subtitle}
          </span>
        </button>
      ))}
    </div>
  );
}
