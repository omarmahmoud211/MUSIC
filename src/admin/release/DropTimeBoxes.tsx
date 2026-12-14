// The day box and the time box for a moment on Cairo's clock. Used where a
// deluxe track gets its drop time and where a dated extra gets its opening
// time (`name` tells their boxes apart).

const inputClass =
  'rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none [color-scheme:dark]'

export interface DropFields {
  date: string
  time: string
}

export default function DropTimeBoxes({ fields, onChange, name = 'deluxe' }: { fields: DropFields; onChange: (fields: DropFields) => void; name?: string }) {
  return (
    <div className="flex flex-wrap gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
        Day
        <input type="date" name={`${name}-date`} value={fields.date} onChange={(event) => onChange({ ...fields, date: event.target.value })} className={inputClass} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
        Time (Cairo)
        <input type="time" name={`${name}-time`} value={fields.time} onChange={(event) => onChange({ ...fields, time: event.target.value })} className={inputClass} />
      </label>
    </div>
  )
}
