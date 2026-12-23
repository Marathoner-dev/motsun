/** 글자 옆에 붙는 보조 아이콘. 뜻은 항상 글자로 함께 쓰므로 화면 낭독기에서는 숨긴다. */
const PATHS = {
  check: "m5 12.5 4.5 4.5L19 7.5",
  left: "m14.5 5.5-6.5 6.5 6.5 6.5",
  right: "m9.5 5.5 6.5 6.5-6.5 6.5",
  down: "m5.5 9 6.5 6.5L18.5 9",
};

export function Icon({ name, className = "size-5" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg
      aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25}
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
