export default function RepeatNC({ checked, onChange, disabled = false }) {
  return (
    <label className="inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap cursor-pointer">
      <input type="checkbox" style={{ width: 15, height: 15, accentColor: 'var(--brand)' }}
        checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      Repeat NC: {checked ? 'Yes' : 'No'}
    </label>
  );
}
