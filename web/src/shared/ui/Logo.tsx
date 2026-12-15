// The "D." mark. The brand keeps its own indigo and gold, whatever accent color is chosen.
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="logo" style={{ width: size, height: size, fontSize: size * 0.57, borderRadius: size * 0.3 }} aria-hidden="true">
      D<span className="logo-dot">.</span>
    </span>
  );
}
