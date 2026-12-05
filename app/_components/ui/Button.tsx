import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

const VARIANT = {
  secondary: "border border-hairline bg-card text-label shadow-control hover:bg-card-hover active:bg-fill",
  primary: "bg-accent-strong text-white shadow-control hover:brightness-110 active:brightness-95",
  ghost: "text-label-2 hover:bg-fill hover:text-label",
} as const;
const SIZE = { sm: "h-7 gap-1.5 rounded-[6px] px-2.5 text-body", md: "h-8 gap-1.5 rounded-[8px] px-3 text-body" } as const;

export type ButtonVariant = keyof typeof VARIANT;

export const buttonClass = (variant: ButtonVariant = "secondary", size: keyof typeof SIZE = "sm") =>
  `inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition duration-150 ease-out disabled:pointer-events-none disabled:opacity-50 ${SIZE[size]} ${VARIANT[variant]}`;

export function Button({ variant = "secondary", size = "sm", className = "", ...p }: ComponentProps<"button"> & { variant?: ButtonVariant; size?: keyof typeof SIZE }) {
  return <button type="button" {...p} className={`${buttonClass(variant, size)} ${className}`} />;
}

/** A link styled as a button. Internal paths use next/link; exports (.md, .json) are plain downloads. */
export function ButtonLink({ href, variant = "secondary", size = "sm", children, plain = false, className = "" }: { href: string; variant?: ButtonVariant; size?: keyof typeof SIZE; children: ReactNode; plain?: boolean; className?: string }) {
  const cls = `${buttonClass(variant, size)} ${className}`;
  return plain ? <a href={href} className={cls}>{children}</a> : <Link href={href} className={cls}>{children}</Link>;
}

/** Icon props: lucide at 16px, 1.5 stroke, everywhere. */
export const ICON = { size: 16, strokeWidth: 1.5, "aria-hidden": true } as const;
