import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ICON } from "./Button";

const TONE = {
  neutral: { box: "border-hairline bg-card", icon: "text-label-2" },
  amber: { box: "border-transparent bg-amber-bg", icon: "text-amber" },
  red: { box: "border-transparent bg-red-bg", icon: "text-red" },
  green: { box: "border-transparent bg-green-bg", icon: "text-green" },
} as const;

/** A calm notice: icon, title, body, optional actions. */
export function Banner({ tone = "neutral", icon: Icon, title, children, actions, role }: { tone?: keyof typeof TONE; icon: LucideIcon; title?: ReactNode; children?: ReactNode; actions?: ReactNode; role?: "status" | "alert" }) {
  const t = TONE[tone];
  return (
    <div role={role} className={`flex gap-3 rounded-[16px] border px-4 py-3.5 ${t.box}`}>
      <Icon {...ICON} className={`mt-px shrink-0 ${t.icon}`} />
      <div className="min-w-0 flex-1 text-body text-label">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={`${title ? "mt-0.5 " : ""}text-label [overflow-wrap:anywhere]`}>{children}</div>}
        {actions && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
