export default function Logo({ className = "" }: { className?: string }) {
  return (
    <span
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-[#111318] text-fg ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" fill="none" className="h-[17px] w-[17px]">
        <rect x="3" y="3.25" width="14" height="4" rx="1.4" fill="#A3E635" />
        <rect
          x="3"
          y="8.5"
          width="10"
          height="3.5"
          rx="1.4"
          fill="currentColor"
          opacity="0.82"
        />
        <rect
          x="3"
          y="13.25"
          width="6"
          height="3.25"
          rx="1.4"
          fill="currentColor"
          opacity="0.32"
        />
      </svg>
    </span>
  );
}
