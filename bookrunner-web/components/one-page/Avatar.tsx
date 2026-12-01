import { initials } from "@/lib/ui/today";

const TONES = ["teal", "purple", "amber", "ok", "red"] as const;

function toneFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

// A person's initials in a soft colored circle. The color comes from the name, so it never changes.
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span className={`op-person-avatar op-tone-${toneFor(name)}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
