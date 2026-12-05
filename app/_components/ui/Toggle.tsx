"use client";

/** macOS-style switch (role="switch"). The label is the row's text, passed as aria-label. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[34px] shrink-0 items-center rounded-full transition-colors duration-150 ease-out ${checked ? "bg-accent" : "bg-switch-off"}`}
    >
      <span className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow-control transition-transform duration-150 ease-out ${checked ? "translate-x-[16px]" : "translate-x-[2px]"}`} />
    </button>
  );
}
