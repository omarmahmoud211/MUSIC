// The day box and the time box for a drop, on Cairo's clock. Used where a
// deluxe track gets its drop time.

const inputClass =
  'rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none [color-scheme:dark]'

export interface DropFields {
  date: string
  time: string
}

export default function DropTimeBoxes({ fields, onChange }: { fields: DropFields; onChange: (fields: DropFields) => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
        Day
        <input type="date" name="deluxe-date" value={fields.date} onChange={(event) => onChange({ ...fields, date: event.target.value })} className={inputClass} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
        Time (Cairo)
        <input type="time" name="deluxe-time" value={fields.time} onChange={(event) => onChange({ ...fields, time: event.target.value })} className={inputClass} />
      </label>
    </div>
  )
}
