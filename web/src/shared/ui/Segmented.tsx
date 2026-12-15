// A row of mutually exclusive options (radio group). `full` stretches it to the container width.
export function Segmented<T extends string>({ value, options, onChange, label, full }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; full?: boolean;
}) {
  return (
    <div className={`segmented${full ? ' full' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
